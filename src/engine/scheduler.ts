import { EventEmitter } from 'node:events';
import { generateBootstrapMatches } from './bootstrapSeed';
import { CDragonService } from './cdragonService';
import { CompClusterer } from './compClusterer';
import { RiotHarvester } from './riotHarvester';
import { MetaStorage } from './storage';
import { MetaSnapshot, SyncConfig, SyncProgress } from './types';

export class MetaSyncOrchestrator extends EventEmitter {
  private storage: MetaStorage;
  private cdragon: CDragonService;
  private harvester: RiotHarvester;
  private clusterer: CompClusterer;
  private timer: NodeJS.Timeout | null = null;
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

  public async ensureInitialSnapshot(): Promise<MetaSnapshot> {
    const existing = this.storage.getLatestSnapshot();
    if (existing && existing.comps.length > 0) {
      return existing;
    }
    return await this.runSyncCycle({ forceBootstrapIfNoKey: true });
  }

  public startSchedule(): void {
    this.restartSchedule();
  }

  public restartSchedule(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const cfg = this.storage.getConfig();
    if (cfg.syncIntervalMinutes > 0) {
      const intervalMs = cfg.syncIntervalMinutes * 60 * 1000;
      this.progress.nextScheduledAt = new Date(Date.now() + intervalMs).toISOString();
      this.timer = setInterval(() => {
        const nextMs = cfg.syncIntervalMinutes * 60 * 1000;
        this.progress.nextScheduledAt = new Date(Date.now() + nextMs).toISOString();
        this.runSyncCycle({ forceBootstrapIfNoKey: false }).catch(() => {});
      }, intervalMs);
    } else {
      this.progress.nextScheduledAt = null;
    }
    this.emitProgress();
  }

  public async runSyncCycle(options?: {
    forceBootstrapIfNoKey?: boolean;
    forceRefreshCDragon?: boolean;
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

      // Optional: if user configured a remote GitHub Actions comps.json URL and has no local Riot API Key
      if (!config.riotApiKey.trim() && config.remoteSnapshotUrl.trim()) {
        this.updateStatus('syncing_cdragon', 'Đang tải bảng Meta từ Cloud URL...');
        const res = await fetch(config.remoteSnapshotUrl.trim(), {
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const remoteSnap = (await res.json()) as MetaSnapshot;
          if (remoteSnap?.comps?.length > 0) {
            this.storage.saveSnapshot(remoteSnap);
            this.finishSuccess(remoteSnap);
            return remoteSnap;
          }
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
