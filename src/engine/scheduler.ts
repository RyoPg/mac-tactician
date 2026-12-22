import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { generateBootstrapMatches } from './bootstrapSeed';
import { CDragonService } from './cdragonService';
import { CompClusterer } from './compClusterer';
import { RiotHarvester } from './riotHarvester';
import { comparePatchVersions, MetaStorage } from './storage';
import { MetaSnapshot, SyncConfig, SyncProgress } from './types';

const DEFAULT_CLOUD_COMPS_URL =
  'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data/comps.json';
const CLOUD_MIRROR_INTERVAL_MS = 30 * 60 * 1000;
const STARTUP_CLOUD_CHECK_THROTTLE_MS = 5 * 60 * 1000;

export function isCloudSnapshotNewer(
  cloudSnap: MetaSnapshot,
  localSnap: MetaSnapshot | null
): boolean {
  if (!cloudSnap || !Array.isArray(cloudSnap.comps) || cloudSnap.comps.length === 0) {
    return false;
  }
  if (!localSnap || !Array.isArray(localSnap.comps) || localSnap.comps.length === 0) {
    return true;
  }
  if (localSnap.dataSource === 'bootstrap_demo' && cloudSnap.dataSource === 'riot_live') {
    return true;
  }
  const cloudSet = Number(cloudSnap.setNumber || 0);
  const localSet = Number(localSnap.setNumber || 0);
  if (cloudSet !== localSet) {
    return cloudSet > localSet;
  }
  const patchCmp = comparePatchVersions(cloudSnap.patchVersion, localSnap.patchVersion);
  if (patchCmp !== 0) {
    return patchCmp > 0;
  }
  const cloudTs = Date.parse(cloudSnap.generatedAt || '');
  const localTs = Date.parse(localSnap.generatedAt || '');
  if (Number.isFinite(cloudTs) && Number.isFinite(localTs)) {
    return cloudTs > localTs;
  }
  return Boolean(Number.isFinite(cloudTs) && !Number.isFinite(localTs));
}

function isAuthExpiredError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return (
    msg.includes('HTTP 401') ||
    msg.includes('HTTP 403') ||
    msg.includes('Riot API Key') ||
    msg.includes('hết hạn')
  );
}

function appendCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}t=${Date.now()}`;
}

export class MetaSyncOrchestrator extends EventEmitter {
  private dataDir: string;
  private storage: MetaStorage;
  private cdragon: CDragonService;
  private harvester: RiotHarvester;
  private clusterer: CompClusterer;
  private timer: NodeJS.Timeout | null = null;
  private cloudTimer: NodeJS.Timeout | null = null;
  private cloudSyncInFlight: Promise<{ updated: boolean; snapshot: MetaSnapshot | null }> | null =
    null;
  private lastCloudCheckAt = 0;
  private isRunning = false;

  private progress: SyncProgress = {
    status: 'idle',
    message: 'Sẵn sàng',
    fetchedMatchesThisRun: 0,
    targetMatchesThisRun: 0,
    totalMatchesInDb: 0,
    lastSyncedAt: null,
    lastError: null,
    nextScheduledAt: null,
  };

  constructor(dataDir: string) {
    super();
    this.dataDir = dataDir;
    this.storage = new MetaStorage(dataDir);
    this.cdragon = new CDragonService(dataDir);
    this.harvester = new RiotHarvester(this.storage);
    this.clusterer = new CompClusterer();
    this.progress.totalMatchesInDb = this.storage.getTotalMatchCount();
    const latest = this.storage.getLatestSnapshot();
    if (latest) {
      this.progress.lastSyncedAt = latest.generatedAt;
    }
  }

  private writeFileAtomic(filePath: string, content: string): void {
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, content, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  }

  public getStorage(): MetaStorage {
    return this.storage;
  }

  public getCDragon(): CDragonService {
    return this.cdragon;
  }

  public getProgress(): SyncProgress {
    return { ...this.progress };
  }

  public getConfig(): SyncConfig {
    return this.storage.getConfig();
  }

  public async updateConfig(partial: Partial<SyncConfig>): Promise<SyncConfig> {
    const updated = this.storage.saveConfig(partial);
    this.restartSchedule();
    return updated;
  }

  public async syncFromCloudMirror(options?: {
    force?: boolean;
    remoteUrl?: string;
    silent?: boolean;
  }): Promise<{ updated: boolean; snapshot: MetaSnapshot | null }> {
    if (this.cloudSyncInFlight) {
      return this.cloudSyncInFlight;
    }

    const run = async (): Promise<{ updated: boolean; snapshot: MetaSnapshot | null }> => {
      this.lastCloudCheckAt = Date.now();
      const cfg = this.storage.getConfig();
      const compsUrl = (
        options?.remoteUrl ||
        cfg.remoteSnapshotUrl ||
        DEFAULT_CLOUD_COMPS_URL
      ).trim();
      if (!compsUrl) {
        return { updated: false, snapshot: this.storage.getLatestSnapshot() };
      }

      const baseUrl = compsUrl.replace(/\/comps\.json(\?.*)?$/i, '');
      const catalogUrl = `${baseUrl}/catalog.json`;
      const explorerUrl = `${baseUrl}/explorer_boards.json`;

      try {
        const res = await fetch(appendCacheBuster(compsUrl), {
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          return { updated: false, snapshot: this.storage.getLatestSnapshot() };
        }
        const cloudSnap = (await res.json()) as MetaSnapshot;
        if (!cloudSnap || !Array.isArray(cloudSnap.comps) || cloudSnap.comps.length === 0) {
          return { updated: false, snapshot: this.storage.getLatestSnapshot() };
        }

        const localSnap = this.storage.getLatestSnapshot();
        if (!options?.force && !isCloudSnapshotNewer(cloudSnap, localSnap)) {
          return { updated: false, snapshot: localSnap };
        }

        // Fetch companion catalog.json & explorer_boards.json in parallel (best-effort)
        const [catalogRes, explorerRes] = await Promise.allSettled([
          fetch(appendCacheBuster(catalogUrl), { signal: AbortSignal.timeout(12_000) }),
          fetch(appendCacheBuster(explorerUrl), { signal: AbortSignal.timeout(12_000) }),
        ]);

        if (catalogRes.status === 'fulfilled' && catalogRes.value.ok) {
          try {
            const rawCatalog = await catalogRes.value.text();
            const parsedCatalog = JSON.parse(rawCatalog);
            if (parsedCatalog && Array.isArray(parsedCatalog.champions)) {
              this.writeFileAtomic(path.join(this.dataDir, 'catalog.json'), rawCatalog);
            }
          } catch {
            // Non-fatal
          }
        }

        if (explorerRes.status === 'fulfilled' && explorerRes.value.ok) {
          try {
            const rawExplorer = await explorerRes.value.text();
            const parsedExplorer = JSON.parse(rawExplorer);
            if (parsedExplorer && typeof parsedExplorer === 'object') {
              this.writeFileAtomic(path.join(this.dataDir, 'explorer_boards.json'), rawExplorer);
            }
          } catch {
            // Non-fatal
          }
        }

        // Atomically persist comps.json + SQLite snapshots table and broadcast to UI & HUD
        this.storage.saveSnapshot(cloudSnap);
        this.finishSuccess(cloudSnap);
        return { updated: true, snapshot: cloudSnap };
      } catch {
        return { updated: false, snapshot: this.storage.getLatestSnapshot() };
      }
    };

    this.cloudSyncInFlight = run().finally(() => {
      this.cloudSyncInFlight = null;
    });
    return this.cloudSyncInFlight;
  }

  public async ensureInitialSnapshot(): Promise<MetaSnapshot> {
    const existing = this.storage.getLatestSnapshot();
    if (existing && existing.comps.length > 0) {
      // Non-blocking background cloud mirror check on startup (throttled)
      if (Date.now() - this.lastCloudCheckAt >= STARTUP_CLOUD_CHECK_THROTTLE_MS) {
        this.syncFromCloudMirror({ silent: true }).catch(() => {});
      }
      return existing;
    }

    // No local snapshot yet: try Cloud Mirror first for instant zero-touch live Meta
    const cloud = await this.syncFromCloudMirror();
    if (cloud.snapshot && cloud.snapshot.comps.length > 0) {
      return cloud.snapshot;
    }

    return await this.runSyncCycle({ forceBootstrapIfNoKey: true });
  }

  public startSchedule(): void {
    this.restartSchedule();
  }

  public stopSchedule(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.cloudTimer) {
      clearInterval(this.cloudTimer);
      this.cloudTimer = null;
    }
  }

  public restartSchedule(): void {
    this.stopSchedule();

    // Always poll Cloud Mirror every 30 minutes for zero-touch patch & meta updates
    this.cloudTimer = setInterval(() => {
      this.syncFromCloudMirror({ silent: true }).catch(() => {});
    }, CLOUD_MIRROR_INTERVAL_MS);
    this.cloudTimer.unref?.();

    const cfg = this.storage.getConfig();
    if (cfg.syncIntervalMinutes > 0) {
      const intervalMs = cfg.syncIntervalMinutes * 60 * 1000;
      this.progress.nextScheduledAt = new Date(Date.now() + intervalMs).toISOString();
      this.timer = setInterval(() => {
        const nextMs = cfg.syncIntervalMinutes * 60 * 1000;
        this.progress.nextScheduledAt = new Date(Date.now() + nextMs).toISOString();
        this.runSyncCycle({ forceBootstrapIfNoKey: false }).catch(() => {});
      }, intervalMs);
      this.timer.unref?.();
    } else {
      this.progress.nextScheduledAt = null;
    }
    this.emitProgress();
  }

  public async runSyncCycle(options?: {
    forceBootstrapIfNoKey?: boolean;
    forceRefreshCDragon?: boolean;
    skipCloudFallback?: boolean;
  }): Promise<MetaSnapshot> {
    if (this.isRunning) {
      const cur = this.storage.getLatestSnapshot();
      if (cur) return cur;
    }

    this.isRunning = true;
    this.progress.lastError = null;
    this.progress.fetchedMatchesThisRun = 0;

    try {
      const config = this.storage.getConfig();

      // If no local Riot API Key, sync zero-touch from GitHub Cloud Mirror
      if (!config.riotApiKey.trim() && !options?.skipCloudFallback) {
        this.updateStatus('syncing_cdragon', 'Đang tải bảng Meta mới nhất từ Cloud Mirror...');
        const cloud = await this.syncFromCloudMirror();
        if (cloud.updated && cloud.snapshot) {
          return cloud.snapshot;
        }
        if (
          cloud.snapshot &&
          cloud.snapshot.dataSource === 'riot_live' &&
          cloud.snapshot.comps.length > 0
        ) {
          this.finishSuccess(cloud.snapshot);
          return cloud.snapshot;
        }
      }

      this.updateStatus(
        'syncing_cdragon',
        'Đang đồng bộ dữ liệu tướng, trang bị & tộc hệ từ CommunityDragon...'
      );
      const cdragonDb = await this.cdragon.getDatabase(Boolean(options?.forceRefreshCDragon));

      const apiKey = config.riotApiKey.trim();
      if (apiKey) {
        const regions =
          config.regions.length > 0 ? config.regions : (['vn2', 'kr', 'na1', 'euw1'] as const);
        const perRegionTarget = Math.max(15, config.matchesPerRegionCycle || 80);
        this.progress.targetMatchesThisRun = regions.length * perRegionTarget;

        // Harvest all configured regions IN PARALLEL (each regional routing cluster has its own independent rate-limit bucket!)
        const perRegionCounts = new Map<string, number>();
        try {
          await Promise.all(
            regions.map((region) =>
              this.harvester.harvestRegion(
                region,
                apiKey,
                perRegionTarget,
                {
                  onStatus: (msg, fetchedInRegion) => {
                    perRegionCounts.set(region, fetchedInRegion);
                    let sum = 0;
                    for (const v of perRegionCounts.values()) sum += v;
                    this.progress.fetchedMatchesThisRun = sum;
                    this.progress.totalMatchesInDb = this.storage.getTotalMatchCount();
                    this.updateStatus('harvesting_riot', msg);
                  },
                },
                Math.max(24, config.rollingHoursWindow || 48)
              )
            )
          );
        } catch (harvestErr) {
          // If local Riot API Key expired (HTTP 401/403), automatically fall back to Cloud Mirror
          if (!options?.skipCloudFallback && isAuthExpiredError(harvestErr)) {
            this.updateStatus(
              'syncing_cdragon',
              'Riot API Key hết hạn — Đang đồng bộ tự động từ Cloud Mirror...'
            );
            const cloud = await this.syncFromCloudMirror();
            if (cloud.snapshot && cloud.snapshot.comps.length > 0) {
              if (!cloud.updated) {
                this.finishSuccess(cloud.snapshot);
              }
              return cloud.snapshot;
            }
          }
          throw harvestErr;
        }

        this.storage.pruneOldMatches(6);
        this.storage.exportPortableMatchPool(Math.max(48, (config.rollingHoursWindow || 48) + 6));
        this.progress.totalMatchesInDb = this.storage.getTotalMatchCount();

        this.updateStatus('clustering', 'Đang gom cụm hàng nghìn bàn đấu & tính toán chỉ số Meta...');
        const liveSnap = await this.recomputeLiveSnapshot(config, cdragonDb);
        if (liveSnap && liveSnap.comps.length > 0) {
          this.finishSuccess(liveSnap);
          return liveSnap;
        }
      }

      // If no Riot API key yet (or 0 live matches in DB), check existing live snapshot or build Bootstrap Demo
      const existing = this.storage.getLatestSnapshot();
      if (existing && existing.dataSource === 'riot_live' && existing.comps.length > 0) {
        this.finishSuccess(existing);
        return existing;
      }

      if (options?.forceBootstrapIfNoKey !== false) {
        this.updateStatus(
          'clustering',
          `Chưa có Riot API Key — Đang khởi tạo bảng Meta mẫu Mùa ${cdragonDb.activeSetNumber} từ CommunityDragon...`
        );
        const demoMatches = generateBootstrapMatches(cdragonDb, 95);
        const demoSnap = this.clusterer.buildSnapshot({
          matches: demoMatches,
          cdragon: cdragonDb,
          patchVersion: `${cdragonDb.activeSetNumber}.1 (Demo)`,
          regions: config.regions,
          dataSource: 'bootstrap_demo',
          previousSnapshot: null,
        });
        this.storage.saveSnapshot(demoSnap);
        this.finishSuccess(demoSnap);
        return demoSnap;
      }

      throw new Error('Chưa cấu hình Riot API Key trong phần Cài đặt.');
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : String(err);
      this.progress.status = 'error';
      this.progress.lastError = msg;
      this.progress.message = `Lỗi đồng bộ: ${msg}`;
      this.emitProgress();
      throw err;
    } finally {
      this.isRunning = false;
    }
  }

  private async recomputeLiveSnapshot(
    config: SyncConfig,
    cdragonDb: Awaited<ReturnType<CDragonService['getDatabase']>>
  ): Promise<MetaSnapshot | null> {
    const { matches, latestPatch, latestSetNumber } = this.storage.getRecentRankedMatches(
      config.regions,
      config.rollingHoursWindow
    );
    if (matches.length === 0) return null;

    if (latestSetNumber > 0 && latestSetNumber !== cdragonDb.activeSetNumber) {
      this.cdragon.switchActiveSet(cdragonDb, latestSetNumber);
    }

    const prevSnap = this.storage.getPreviousLiveSnapshot();
    const snap = this.clusterer.buildSnapshot({
      matches,
      cdragon: cdragonDb,
      patchVersion: latestPatch,
      regions: config.regions,
      dataSource: 'riot_live',
      previousSnapshot: prevSnap,
    });
    this.storage.saveSnapshot(snap);
    this.emit('snapshot', snap);
    return snap;
  }

  private finishSuccess(snap: MetaSnapshot): void {
    this.progress.status = 'idle';
    this.progress.lastSyncedAt = snap.generatedAt;
    this.progress.totalMatchesInDb = this.storage.getTotalMatchCount();
    this.progress.message =
      snap.dataSource === 'riot_live'
        ? `Đã cập nhật ${snap.comps.length} đội hình Meta từ ${snap.totalMatchesAnalyzed} trận (Patch ${snap.patchVersion})`
        : `Đang hiển thị ${snap.comps.length} đội hình mẫu Mùa ${snap.setNumber} (Nhập Riot API Key để kéo trận thực tế)`;
    this.emit('snapshot', snap);
    this.emitProgress();
  }

  private updateStatus(status: SyncProgress['status'], message: string): void {
    this.progress.status = status;
    this.progress.message = message;
    this.emitProgress();
  }

  private emitProgress(): void {
    this.emit('progress', this.getProgress());
  }
}
