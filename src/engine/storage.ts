import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';
import {
  MetaSnapshot,
  RiotMatchDto,
  ServerRegion,
  SyncConfig,
} from './types';

// Set 19 patch cadence anchor: Patch 19.1 launched Dec 2, 2026 (Riot DDragon 16.23.x),
// Patch 19.2 launched Dec 16, 2026 (Riot DDragon 16.24.x), bi-weekly thereafter.
const SET19_PATCH_ANCHOR_UTC_MS = Date.UTC(2026, 11, 2); // 2026-12-02T00:00:00Z
const PATCH_CYCLE_MS = 14 * 24 * 3600 * 1000;

let liveDDragonVersionHint: string | null = null;

export function setLiveDDragonVersion(version: string | null): void {
  liveDDragonVersionHint = version?.trim() || null;
}

export function mapDDragonVersionToSet19Patch(ddragonVersion?: string | null): string | null {
  if (!ddragonVersion) return null;
  const m = ddragonVersion.trim().match(/^(\d+)\.(\d+)/);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major === 16 && minor >= 23) {
    return `19.${minor - 22}`;
  }
  // Year rollover: Riot DDragon rolls 16.24 -> 17.1 (Patch 19.3), 17.2 (19.4), etc.
  if (major === 17 && minor >= 1 && minor <= 10) {
    return `19.${minor + 2}`;
  }
  return null;
}

export function mapDDragonVersionToPatch(
  ddragonVersion?: string | null,
  setNumber?: number
): string | null {
  if (!ddragonVersion) return null;
  const m = ddragonVersion.trim().match(/^(\d+)\.(\d+)/);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);

  if (setNumber === 19) {
    return mapDDragonVersionToSet19Patch(ddragonVersion);
  }
  if (setNumber && setNumber >= 20) {
    // If DDragon major matches the live TFT Set number (e.g. 20.2.1 -> 20.2)
    if (major === setNumber) {
      return `${major}.${minor}`;
    }
    return `${setNumber}.1`;
  }
  return mapDDragonVersionToSet19Patch(ddragonVersion);
}

export function comparePatchVersions(a?: string | null, b?: string | null): number {
  const parse = (v?: string | null): [number, number, string] => {
    const m = (v || '').trim().match(/^(\d+)\.(\d+)([a-z]?)/i);
    if (!m) return [0, 0, ''];
    return [Number(m[1]), Number(m[2]), (m[3] || '').toLowerCase()];
  };
  const [aMaj, aMin, aHot] = parse(a);
  const [bMaj, bMin, bHot] = parse(b);
  if (aMaj !== bMaj) return aMaj - bMaj;
  if (aMin !== bMin) return aMin - bMin;
  return aHot.localeCompare(bHot);
}

export function resolveSet19PatchFromDate(gameDatetimeMs?: number): string {
  const ts =
    typeof gameDatetimeMs === 'number' && Number.isFinite(gameDatetimeMs) && gameDatetimeMs > 0
      ? gameDatetimeMs
      : Date.now();
  const elapsed = ts - SET19_PATCH_ANCHOR_UTC_MS;
  if (elapsed < 0) return '19.1';
  const patchIndex = Math.floor(elapsed / PATCH_CYCLE_MS) + 1;
  return `19.${Math.max(1, patchIndex)}`;
}

function getExplicitPatchOverride(setNumber?: number): string | null {
  const val = process.env.TFT_PATCH_LABEL?.trim();
  if (!val) return null;
  if (setNumber) {
    const m = val.match(/^(\d+)\./);
    if (m && Number(m[1]) !== setNumber) {
      return null;
    }
  }
  return val;
}

export function extractPatchVersion(
  gameVersion?: string | null,
  setNumber?: number,
  gameDatetimeMs?: number
): string {
  const explicitOverride = getExplicitPatchOverride(setNumber);
  const isMissingOrMasked = !gameVersion || !gameVersion.trim() || gameVersion.includes('?.?');

  if (!isMissingOrMasked) {
    const match = gameVersion.match(/(\d+\.\d+[a-z]?)/i);
    if (match) {
      return match[1];
    }
  }

  if (setNumber === 19) {
    if (explicitOverride) return explicitOverride;
    if (typeof gameDatetimeMs === 'number' && Number.isFinite(gameDatetimeMs) && gameDatetimeMs > 0) {
      return resolveSet19PatchFromDate(gameDatetimeMs);
    }
    const fromDDragon = mapDDragonVersionToSet19Patch(liveDDragonVersionHint);
    if (fromDDragon) return fromDDragon;
    return resolveSet19PatchFromDate(Date.now());
  }

  if (explicitOverride && isMissingOrMasked) return explicitOverride;

  if (setNumber && setNumber >= 20) {
    const fromDDragon = mapDDragonVersionToPatch(liveDDragonVersionHint, setNumber);
    if (fromDDragon) return fromDDragon;
    return `${setNumber}.1`;
  }

  return setNumber ? `${setNumber}.1` : 'Unknown';
}

const DEFAULT_CONFIG: SyncConfig = {
  riotApiKey: process.env.RIOT_API_KEY || '',
  regions: ['vn2', 'kr', 'na1', 'euw1'],
  syncIntervalMinutes: 30,
  matchesPerRegionCycle: 80,
  rollingHoursWindow: 48, // 48h window ensures post-hotfix (e.g. 19.1c) purity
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

interface CompactPoolMatch {
  id: string;
  r: ServerRegion;
  s: number;
  t: number;
  p: Array<{
    pl: number;
    lv: number;
    tr: Array<[string, number, number]>; // [name, num_units, style]
    u: Array<[string, number, number, string[]]>; // [character_id, tier, rarity, itemNames]
  }>;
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
    this.importPortableMatchPool();
  }

  private getPoolFilePath(): string {
    return path.join(this.dataDir, 'matches_pool.json.gz');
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
        ON matches(tft_set_number, queue_id, game_datetime DESC);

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

  /**
   * Hydrates SQLite from the portable anonymized compressed pool (data/matches_pool.json.gz)
   * so GitHub Actions & fresh machines immediately start with THOUSANDS of high-elo matches
   * instead of resetting to 0!
   */
  public importPortableMatchPool(): number {
    const poolPath = this.getPoolFilePath();
    if (!fs.existsSync(poolPath)) return 0;

    try {
      const compressed = fs.readFileSync(poolPath);
      const rawJson = zlib.gunzipSync(compressed).toString('utf-8');
      const items = JSON.parse(rawJson) as CompactPoolMatch[];
      if (!Array.isArray(items) || items.length === 0) return 0;

      const checkStmt = this.db.prepare('SELECT 1 FROM matches WHERE match_id = ?');
      const insertStmt = this.db.prepare(`
        INSERT OR IGNORE INTO matches(
          match_id, region, patch_version, tft_set_number, queue_id, game_datetime, fetched_at, payload
        ) VALUES (?, ?, ?, ?, 1100, ?, ?, ?)
      `);

      let imported = 0;
      const now = Date.now();
      this.db.exec('BEGIN');
      try {
        for (const m of items) {
          if (!m?.id || checkStmt.get(m.id)) continue;
          const dto: RiotMatchDto = {
            metadata: { data_version: '6', match_id: m.id, participants: [] },
            info: {
              game_datetime: m.t,
              game_length: 2100,
              game_version: '',
              queue_id: 1100,
              tft_set_number: m.s,
              participants: m.p.map((pt) => ({
                puuid: '',
                placement: pt.pl,
                level: pt.lv,
                last_round: 35,
                gold_left: 0,
                players_eliminated: 0,
                traits: pt.tr.map(([name, num_units, style]) => ({
                  name,
                  num_units,
                  style,
                  tier_current: 1,
                  tier_total: 1,
                })),
                units: pt.u.map(([character_id, tier, rarity, itemNames]) => ({
                  character_id,
                  tier,
                  rarity,
                  itemNames,
                })),
              })),
            },
          };
          const patch = extractPatchVersion('', m.s, m.t);
          insertStmt.run(m.id, m.r, patch, m.s, m.t, now, JSON.stringify(dto));
          imported++;
        }
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
      return imported;
    } catch {
      return 0;
    }
  }

  /**
   * Exports up to 4,500 recent Ranked matches (anonymized: zero PUUIDs, zero keys)
   * into data/matches_pool.json.gz (~1 MB) so multi-thousand-match sample sizes persist across CI runs.
   */
  public exportPortableMatchPool(rollingHours = 54, maxMatches = 4500): number {
    const cutoff = Date.now() - rollingHours * 3600 * 1000;
    const rows = this.db
      .prepare(
        `
        SELECT match_id, region, tft_set_number, game_datetime, payload
        FROM matches
        WHERE queue_id = 1100 AND game_datetime >= ?
        ORDER BY game_datetime DESC
        LIMIT ?
      `
      )
      .all(cutoff, maxMatches) as Array<{
      match_id: string;
      region: ServerRegion;
      tft_set_number: number;
      game_datetime: number;
      payload: string;
    }>;

    if (rows.length === 0) return 0;

    const compact: CompactPoolMatch[] = [];
    for (const r of rows) {
      try {
        const dto = JSON.parse(r.payload) as RiotMatchDto;
        if (!dto?.info?.participants?.length) continue;
        compact.push({
          id: r.match_id,
          r: r.region,
          s: r.tft_set_number,
          t: r.game_datetime,
          p: dto.info.participants.map((pt) => ({
            pl: pt.placement,
            lv: pt.level,
            tr: (pt.traits || [])
              .filter((t) => t.style && t.style >= 1)
              .map((t) => [t.name, t.num_units, t.style]),
            u: (pt.units || []).map((u) => [
              u.character_id,
              u.tier || 1,
              u.rarity || 0,
              u.itemNames || [],
            ]),
          })),
        });
      } catch {}
    }

    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(compact), 'utf-8'), { level: 9 });
    const outPath = this.getPoolFilePath();
    const tmpPath = `${outPath}.tmp`;
    fs.writeFileSync(tmpPath, gz);
    fs.renameSync(tmpPath, outPath);
    return compact.length;
  }

  /** Merges matches from another SQLite database file into this storage */
  public mergeFromAnotherSqlite(otherSqlitePath: string): number {
    if (!fs.existsSync(otherSqlitePath)) return 0;
    const other = new DatabaseSync(otherSqlitePath);
    try {
      const rows = other
        .prepare(
          `SELECT match_id, region, patch_version, tft_set_number, queue_id, game_datetime, fetched_at, payload
           FROM matches WHERE queue_id = 1100`
        )
        .all() as Array<any>;

      const insertStmt = this.db.prepare(`
        INSERT OR IGNORE INTO matches(
          match_id, region, patch_version, tft_set_number, queue_id, game_datetime, fetched_at, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let added = 0;
      this.db.exec('BEGIN');
      try {
        for (const r of rows) {
          let payloadGameVersion = '';
          try {
            const parsed = JSON.parse(r.payload) as RiotMatchDto;
            payloadGameVersion = parsed?.info?.game_version || '';
          } catch {}
          const patch =
            extractPatchVersion(payloadGameVersion, r.tft_set_number, r.game_datetime) ||
            r.patch_version;
          const res = insertStmt.run(
            r.match_id,
            r.region,
            patch,
            r.tft_set_number,
            r.queue_id,
            r.game_datetime,
            r.fetched_at,
            r.payload
          );
          added += Number(res.changes || 0);
        }
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
      return added;
    } finally {
      other.close();
    }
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
    const queueId = Number(info.queue_id || 0);
    const gameDatetime = Number(info.game_datetime || Date.now());
    const patch = extractPatchVersion(info.game_version, setNum, gameDatetime);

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
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM matches WHERE queue_id = 1100').get() as {
      cnt: number;
    };
    return Number(row?.cnt || 0);
  }

  public getRecentRankedMatches(
    regions: ServerRegion[],
    rollingHours = 48
  ): {
    matches: RiotMatchDto[];
    latestPatch: string;
    latestSetNumber: number;
  } {
    const cutoffMs = Date.now() - rollingHours * 3600 * 1000;
    const placeholders = regions.map(() => '?').join(',');
    const regionFilter = regions.length > 0 ? `AND region IN (${placeholders})` : '';

    // Heal any legacy Set 19 rows stamped with outdated patch labels (e.g. '19.1c' on post-Dec-16 games)
    const explicitOverride = getExplicitPatchOverride();
    if (explicitOverride) {
      this.db
        .prepare(`UPDATE matches SET patch_version = ? WHERE tft_set_number = 19 AND game_datetime >= ?`)
        .run(explicitOverride, cutoffMs);
    } else {
      const legacyRows = this.db
        .prepare(
          `SELECT match_id, patch_version, game_datetime, payload
           FROM matches
           WHERE tft_set_number = 19 AND patch_version IN ('19.1c', '19.1b', '19.1', '') AND game_datetime >= ?`
        )
        .all(SET19_PATCH_ANCHOR_UTC_MS + PATCH_CYCLE_MS) as Array<{
        match_id: string;
        patch_version: string;
        game_datetime: number;
        payload: string;
      }>;
      if (legacyRows.length > 0) {
        const updateStmt = this.db.prepare(`UPDATE matches SET patch_version = ? WHERE match_id = ?`);
        this.db.exec('BEGIN');
        try {
          for (const row of legacyRows) {
            let gameVer = '';
            try {
              const p = JSON.parse(row.payload) as RiotMatchDto;
              gameVer = p?.info?.game_version || '';
            } catch {}
            const healed = extractPatchVersion(gameVer, 19, row.game_datetime);
            if (healed && healed !== row.patch_version) {
              updateStmt.run(healed, row.match_id);
            }
          }
          this.db.exec('COMMIT');
        } catch (err) {
          this.db.exec('ROLLBACK');
          throw err;
        }
      }
    }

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
      patch_version DESC,
      MAX(game_datetime) DESC
    `;

    const setStmt = this.db.prepare(`
      SELECT tft_set_number, patch_version, COUNT(*) as cnt
      FROM matches
      WHERE queue_id = 1100 AND game_datetime >= ? ${regionFilter}
      GROUP BY tft_set_number, patch_version
      ORDER BY ${patchSortExpr}
      LIMIT 1
    `);
    let latestMeta = setStmt.get(cutoffMs, ...regions) as
      | { tft_set_number: number; patch_version: string; cnt: number }
      | undefined;

    let effectiveCutoff = cutoffMs;
    if (!latestMeta) {
      effectiveCutoff = 0;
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

    // STRICTLY filter by patch_version AND game_datetime >= effectiveCutoff (48h hotfix window!)
    const rowsStmt = this.db.prepare(`
      SELECT payload
      FROM matches
      WHERE queue_id = 1100
        AND tft_set_number = ?
        AND patch_version = ?
        AND game_datetime >= ?
        ${regionFilter}
      ORDER BY game_datetime DESC
      LIMIT 10000
    `);
    const rows = rowsStmt.all(
      latestMeta.tft_set_number,
      latestMeta.patch_version,
      effectiveCutoff,
      ...regions
    ) as Array<{ payload: string }>;

    const matches: RiotMatchDto[] = [];
    for (const r of rows) {
      try {
        matches.push(JSON.parse(r.payload) as RiotMatchDto);
      } catch {}
    }

    const resolvedPatch =
      latestMeta.tft_set_number === 19 && explicitOverride
        ? explicitOverride
        : extractPatchVersion(
            matches[0]?.info?.game_version,
            latestMeta.tft_set_number,
            matches[0]?.info?.game_datetime
          ) || latestMeta.patch_version;

    return {
      matches,
      latestPatch: resolvedPatch,
      latestSetNumber: latestMeta.tft_set_number,
    };
  }

  public pruneOldMatches(keepDays = 6): number {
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

    this.db.exec(`
      DELETE FROM snapshots
      WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 25)
    `);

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
      } catch {}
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
