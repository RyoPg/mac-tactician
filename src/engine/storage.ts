import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  MetaSnapshot,
  RiotMatchDto,
  ServerRegion,
  SyncConfig,
} from './types';

export function extractPatchVersion(gameVersion?: string | null, setNumber?: number): string {
  if (!gameVersion) return setNumber ? `${setNumber}.1` : 'Unknown';
  // Examples: "Linux Version 17.4.651.8912 (Dec 01 2026/...)" or "Version 19.1..."
  const match = gameVersion.match(/(\d+\.\d+)/);
  if (match) return match[1];
  // Set 19 Unreal Engine builds may return "TFT Unreal Version ?.?.?.?"
  return setNumber ? `${setNumber}.1` : 'Live';
}

const DEFAULT_CONFIG: SyncConfig = {
  riotApiKey: process.env.RIOT_API_KEY || '',
  regions: ['vn2', 'kr'],
  syncIntervalMinutes: 30,
  matchesPerRegionCycle: 45,
  rollingHoursWindow: 72,
  remoteSnapshotUrl:
    process.env.REMOTE_SNAPSHOT_URL ||
    'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data/comps.json',
};

export interface StoredPlayerEntry {
  puuid: string;
  region: ServerRegion;
  tier: string;
  lp: number;
  updatedAt: number;
}

export class MetaStorage {
  private db: DatabaseSync;
  private dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    const dbPath = path.join(this.dataDir, 'metatft.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS matches (
        match_id TEXT PRIMARY KEY,
        region TEXT NOT NULL,
        patch_version TEXT NOT NULL,
        tft_set_number INTEGER NOT NULL,
        queue_id INTEGER NOT NULL,
        game_datetime INTEGER NOT NULL,
        fetched_at INTEGER NOT NULL,
        payload TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_matches_patch_time
        ON matches(tft_set_number, patch_version, game_datetime DESC);

      CREATE TABLE IF NOT EXISTS high_elo_puuids (
        puuid TEXT PRIMARY KEY,
        region TEXT NOT NULL,
        tier TEXT NOT NULL,
        lp INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_puuids_region
        ON high_elo_puuids(region, lp DESC);

      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        data_source TEXT NOT NULL,
        patch_version TEXT NOT NULL,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  public getConfig(): SyncConfig {
    const stmt = this.db.prepare('SELECT value FROM settings WHERE key = ?');
    const row = stmt.get('sync_config') as { value: string } | undefined;
    if (!row) {
      return { ...DEFAULT_CONFIG };
    }
    try {
      const parsed = JSON.parse(row.value) as Partial<SyncConfig>;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        // Allow env variable override if config key is empty
        riotApiKey: parsed.riotApiKey || process.env.RIOT_API_KEY || '',
      };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  public saveConfig(partial: Partial<SyncConfig>): SyncConfig {
    const merged: SyncConfig = {
      ...this.getConfig(),
      ...partial,
    };
    const stmt = this.db.prepare(
      'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    stmt.run('sync_config', JSON.stringify(merged));
    return merged;
  }

  public upsertPlayers(players: StoredPlayerEntry[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO high_elo_puuids(puuid, region, tier, lp, updated_at)
      VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(puuid) DO UPDATE SET
        region = excluded.region,
        tier = excluded.tier,
        lp = excluded.lp,
        updated_at = excluded.updated_at
    `);
    for (const p of players) {
      stmt.run(p.puuid, p.region, p.tier, p.lp, p.updatedAt);
    }
  }

  public getCachedPlayers(region: ServerRegion, maxAgeMs = 4 * 3600 * 1000): StoredPlayerEntry[] {
    const cutoff = Date.now() - maxAgeMs;
    const stmt = this.db.prepare(`
      SELECT puuid, region, tier, lp, updated_at as updatedAt
      FROM high_elo_puuids
      WHERE region = ? AND updated_at >= ?
      ORDER BY lp DESC
    `);
    return stmt.all(region, cutoff) as unknown as StoredPlayerEntry[];
  }

  public filterMissingMatchIds(matchIds: string[]): string[] {
    if (matchIds.length === 0) return [];
    const checkStmt = this.db.prepare('SELECT 1 FROM matches WHERE match_id = ?');
    const missing: string[] = [];
    for (const id of matchIds) {
      const exists = checkStmt.get(id);
      if (!exists) missing.push(id);
    }
    return missing;
  }

  public saveMatch(region: ServerRegion, match: RiotMatchDto): boolean {
    const matchId = match?.metadata?.match_id;
    const info = match?.info;
    if (!matchId || !info || !Array.isArray(info.participants)) return false;

    const setNum = Number(info.tft_set_number || 0);
    const patch = extractPatchVersion(info.game_version, setNum);
    const queueId = Number(info.queue_id || 0);
    const gameDatetime = Number(info.game_datetime || Date.now());

    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO matches(
        match_id, region, patch_version, tft_set_number, queue_id, game_datetime, fetched_at, payload
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      matchId,
      region,
      patch,
      setNum,
      queueId,
      gameDatetime,
      Date.now(),
      JSON.stringify(match)
    );
    return true;
  }

  public getTotalMatchCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM matches').get() as { cnt: number };
    return Number(row?.cnt || 0);
  }

  public getRecentRankedMatches(
    regions: ServerRegion[],
    rollingHours = 72
  ): {
    matches: RiotMatchDto[];
    latestPatch: string;
    latestSetNumber: number;
  } {
    const cutoffMs = Date.now() - rollingHours * 3600 * 1000;
    // Ranked TFT queue_id is 1100 (also accept 1090 normal only if no ranked exist)
    const placeholders = regions.map(() => '?').join(',');
    const regionFilter = regions.length > 0 ? `AND region IN (${placeholders})` : '';

    // Find newest set & numeric patch (e.g. 17.10 > 17.4 > 17.3) among recent ranked matches
    const patchSortExpr = `
      tft_set_number DESC,
      CAST(
        CASE WHEN instr(patch_version, '.') > 0
          THEN substr(patch_version, 1, instr(patch_version, '.') - 1)
          ELSE patch_version
        END AS INTEGER
      ) DESC,
      CAST(
        CASE WHEN instr(patch_version, '.') > 0
          THEN substr(patch_version, instr(patch_version, '.') + 1)
          ELSE '0'
        END AS INTEGER
      ) DESC,
      MAX(game_datetime) DESC
    `;

    const latestMetaStmt = this.db.prepare(`
      SELECT tft_set_number, patch_version, COUNT(*) as cnt
      FROM matches
      WHERE queue_id = 1100 AND game_datetime >= ? ${regionFilter}
      GROUP BY tft_set_number, patch_version
      ORDER BY ${patchSortExpr}
      LIMIT 1
    `);
    let latestMeta = latestMetaStmt.get(cutoffMs, ...regions) as
      | { tft_set_number: number; patch_version: string; cnt: number }
      | undefined;

    // Fallback if matches are slightly older than rollingHours
    if (!latestMeta) {
      const anyMetaStmt = this.db.prepare(`
        SELECT tft_set_number, patch_version, COUNT(*) as cnt
        FROM matches
        WHERE queue_id = 1100 ${regionFilter}
        GROUP BY tft_set_number, patch_version
        ORDER BY ${patchSortExpr}
        LIMIT 1
      `);
      latestMeta = anyMetaStmt.get(...regions) as
        | { tft_set_number: number; patch_version: string; cnt: number }
        | undefined;
    }

    if (!latestMeta) {
      return { matches: [], latestPatch: 'Unknown', latestSetNumber: 0 };
    }

    const rowsStmt = this.db.prepare(`
      SELECT payload
      FROM matches
      WHERE queue_id = 1100
        AND tft_set_number = ?
        AND patch_version = ?
        ${regionFilter}
      ORDER BY game_datetime DESC
      LIMIT 2500
    `);
    const rows = rowsStmt.all(
      latestMeta.tft_set_number,
      latestMeta.patch_version,
      ...regions
    ) as Array<{ payload: string }>;

    const matches: RiotMatchDto[] = [];
    for (const r of rows) {
      try {
        matches.push(JSON.parse(r.payload) as RiotMatchDto);
      } catch {
        // Ignore malformed row
      }
    }

    return {
      matches,
      latestPatch: latestMeta.patch_version,
      latestSetNumber: latestMeta.tft_set_number,
    };
  }

  public pruneOldMatches(keepDays = 10): number {
    const cutoff = Date.now() - keepDays * 24 * 3600 * 1000;
    const res = this.db.prepare('DELETE FROM matches WHERE game_datetime < ?').run(cutoff);
    return Number(res.changes || 0);
  }

  public saveSnapshot(snapshot: MetaSnapshot): void {
    const stmt = this.db.prepare(`
      INSERT INTO snapshots(created_at, data_source, patch_version, payload)
      VALUES(?, ?, ?, ?)
    `);
    stmt.run(
      snapshot.generatedAt,
      snapshot.dataSource,
      snapshot.patchVersion,
      JSON.stringify(snapshot)
    );

    // Keep last 25 snapshots in DB to avoid bloat
    this.db.exec(`
      DELETE FROM snapshots
      WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 25)
    `);

    // Also write atomic comps.json for fast startup & GitHub Actions static hosting
    const outPath = path.join(this.dataDir, 'comps.json');
    const tmpPath = `${outPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    fs.renameSync(tmpPath, outPath);
  }

  public getLatestSnapshot(): MetaSnapshot | null {
    const jsonPath = path.join(this.dataDir, 'comps.json');
    if (fs.existsSync(jsonPath)) {
      try {
        return JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as MetaSnapshot;
      } catch {
        // Fallback to SQLite
      }
    }
    const row = this.db
      .prepare('SELECT payload FROM snapshots ORDER BY id DESC LIMIT 1')
      .get() as { payload: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload) as MetaSnapshot;
    } catch {
      return null;
    }
  }

  public getPreviousLiveSnapshot(): MetaSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT payload FROM snapshots WHERE data_source = 'riot_live' ORDER BY id DESC LIMIT 1 OFFSET 1`
      )
      .get() as { payload: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload) as MetaSnapshot;
    } catch {
      return null;
    }
  }

  public close(): void {
    this.db.close();
  }
}
