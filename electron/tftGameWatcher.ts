import { app, desktopCapturer, screen, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  CvUnitObservation,
  detectCombatPhaseFromOcr,
  DetectedAugmentHit,
  estimateLiveCombatWinChance,
  LiveBoardWinRateEstimate,
  matchAugmentsFromOcr,
  OcrTextBox,
} from '../src/engine/augmentMatcher';
import { AugmentStat, MetaSnapshot } from '../src/engine/types';

const execFileAsync = promisify(execFile);

export interface GameWatcherStatus {
  inGame: boolean;
  autoScanEnabled: boolean;
  screenPermission: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown';
  isScanning: boolean;
  lastScanAt: string | null;
  lastDetectedCount: number;
}

export class TftGameWatcher extends EventEmitter {
  private apiPort: number;
  private pollTimer: NodeJS.Timeout | null = null;
  private scanTimer: NodeJS.Timeout | null = null;
  private status: GameWatcherStatus = {
    inGame: false,
    autoScanEnabled: true,
    screenPermission: 'unknown',
    isScanning: false,
    lastScanAt: null,
    lastDetectedCount: 0,
  };
  private lastSignature = '';
  private cachedSnapshot: MetaSnapshot | null = null;
  private cachedSnapshotAt = 0;
  // Lock combat prediction at round start (when full boards clash, before units die mid-fight!)
  private lockedCombatEstimate: LiveBoardWinRateEstimate | null = null;
  private lockedCombatPeakUnits = 0;
  private lockedCombatStartedAt = 0;

  constructor(apiPort: number) {
    super();
    this.apiPort = apiPort;
  }

  public getStatus(): GameWatcherStatus {
    this.refreshScreenPermission();
    return { ...this.status };
  }

  public setAutoScanEnabled(enabled: boolean): GameWatcherStatus {
    this.status.autoScanEnabled = enabled;
    this.emitStatus();
    return this.getStatus();
  }

  public start(): void {
    this.refreshScreenPermission();
    this.checkGameProcess().catch(() => {});

    this.pollTimer = setInterval(() => {
      this.checkGameProcess().catch(() => {});
    }, 3000);

    this.scanTimer = setInterval(() => {
      if (this.status.inGame && this.status.autoScanEnabled && !this.status.isScanning) {
        this.scanScreenNow(false).catch(() => {});
      }
    }, 2200);
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
  }

  private refreshScreenPermission(): void {
    if (process.platform === 'darwin') {
      try {
        const perm = systemPreferences.getMediaAccessStatus('screen');
        this.status.screenPermission = perm as GameWatcherStatus['screenPermission'];
      } catch {
        this.status.screenPermission = 'unknown';
      }
    } else {
      this.status.screenPermission = 'granted';
    }
  }

  private async checkGameProcess(): Promise<void> {
    let running = false;
    if (process.platform === 'darwin') {
      try {
        // Standalone macOS TFT Unreal client (TFTClient-Mac-Shipping) or legacy LeagueofLegends
        await execFileAsync('/usr/bin/pgrep', ['-f', 'TFTClient-Mac-Shipping|LeagueofLegends'], {
          timeout: 1500,
        });
        running = true;
      } catch {
        running = false;
      }
    }

    const prev = this.status.inGame;
    if (running !== prev) {
      this.status.inGame = running;
      this.emitStatus();
      if (running) {
        this.lastSignature = '';
        this.emit('game-entered');
      } else {
        this.lastSignature = '';
        this.emit('augments-detected', []);
        this.emit('combat-changed', { inCombat: false, winRate: null, matchedTraits: [] });
        this.emit('game-exited');
      }
    }
  }

  private resolveOcrBinaryPath(): string | null {
    const candidates = [
      path.join(process.resourcesPath || '', 'bin', 'tft-ocr'),
      path.resolve(__dirname, '..', '..', 'bin', 'tft-ocr'),
      path.resolve(process.cwd(), 'bin', 'tft-ocr'),
    ];
    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
    return null;
  }

  private writeDebugLog(line: string): void {
    try {
      const logDir = path.join(app.getPath('userData'), 'data');
      fs.mkdirSync(logDir, { recursive: true });
      const logPath = path.join(logDir, 'hud-debug.log');
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf-8');
    } catch {}
  }

  private async getSnapshot(): Promise<MetaSnapshot | null> {
    if (this.cachedSnapshot && Date.now() - this.cachedSnapshotAt < 120_000) {
      return this.cachedSnapshot;
    }
    try {
      const res = await fetch(`http://127.0.0.1:${this.apiPort}/api/comps`, {
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        this.cachedSnapshot = (await res.json()) as MetaSnapshot;
        this.cachedSnapshotAt = Date.now();
      }
    } catch {}
    return this.cachedSnapshot;
  }

  public async scanScreenNow(manual = true): Promise<{
    detected: AugmentStat[];
    hits?: DetectedAugmentHit[];
    inCombat?: boolean;
    winRateEstimate?: LiveBoardWinRateEstimate | null;
    permissionDenied?: boolean;
    error?: string;
  }> {
    if (this.status.isScanning) {
      return { detected: [] };
    }

    this.refreshScreenPermission();

    const ocrBin = this.resolveOcrBinaryPath();
    if (!ocrBin) {
      this.writeDebugLog('ERROR: ocrBin missing');
      return { detected: [], error: 'Không tìm thấy công cụ OCR macOS (bin/tft-ocr).' };
    }

    this.status.isScanning = true;
    this.emitStatus();

    const tmpImg = path.join(os.tmpdir(), `mac-tactician-scan-${Date.now()}.png`);
    try {
      // Use Electron's native desktopCapturer so it directly uses Mac MetaTFT.app's Screen Recording TCC permission
      const primary = screen.getPrimaryDisplay();
      const thumbW = Math.min(1920, Math.round(primary.size.width * Math.min(2, primary.scaleFactor || 1)));
      const thumbH = Math.min(1080, Math.round(primary.size.height * Math.min(2, primary.scaleFactor || 1)));
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });

      const primarySource =
        sources.find((s) => s.display_id === String(primary.id)) || sources[0];
      if (!primarySource || primarySource.thumbnail.isEmpty()) {
        this.status.screenPermission = 'denied';
        this.writeDebugLog(`ERROR: desktopCapturer empty thumbnail (perm=${this.status.screenPermission})`);
        return {
          detected: [],
          permissionDenied: true,
          error: 'Chưa có quyền Ghi màn hình (Screen Recording).',
        };
      }

      fs.writeFileSync(tmpImg, primarySource.thumbnail.toPNG());
      this.status.screenPermission = 'granted';

      const { stdout } = await execFileAsync(ocrBin, [tmpImg], {
        timeout: 8000,
        maxBuffer: 8 * 1024 * 1024,
      });

      const parsedOut = JSON.parse(stdout || '{}');
      const boxes: OcrTextBox[] = Array.isArray(parsedOut)
        ? parsedOut
        : Array.isArray(parsedOut.boxes)
          ? parsedOut.boxes
          : [];
      const enemyHpStripes: number | undefined =
        typeof parsedOut?.enemyHpStripes === 'number' ? parsedOut.enemyHpStripes : undefined;
      const friendlyUnits: CvUnitObservation[] = Array.isArray(parsedOut?.friendlyUnits)
        ? parsedOut.friendlyUnits
        : [];
      const enemyUnits: CvUnitObservation[] = Array.isArray(parsedOut?.enemyUnits)
        ? parsedOut.enemyUnits
        : [];

      const snapshot = await this.getSnapshot();
      if (!snapshot) return { detected: [] };
      const catalog = snapshot.augments || [];
      const comps = snapshot.comps || [];

      const hits = matchAugmentsFromOcr(boxes, catalog);
      const detected = hits.map((h) => h.augment);

      const traitsCatalog = (() => {
        const byApi = new Map<string, { apiName: string; name: string; iconUrl: string; effects: Array<{ minUnits: number; maxUnits: number; style: number }> }>();
        for (const ts of snapshot.traitStats || []) {
          const cur = byApi.get(ts.apiName) || {
            apiName: ts.apiName,
            name: ts.name,
            iconUrl: ts.iconUrl,
            effects: [],
          };
          cur.effects.push({ minUnits: ts.numUnits, maxUnits: 99, style: ts.style });
          byApi.set(ts.apiName, cur);
        }
        return [...byApi.values()];
      })();

      const rawEstimate = estimateLiveCombatWinChance({
        boxes,
        friendlyUnits,
        enemyUnits,
        comps,
        traitsCatalog,
        combatModel: snapshot.combatModel || null,
      });

      const inCombat =
        hits.length === 0 &&
        enemyUnits.length >= 2 &&
        friendlyUnits.length >= 1 &&
        detectCombatPhaseFromOcr(boxes, {
          hasMatchedTraits: true,
          enemyHpStripes,
        });

      // Lock initial full-board prediction at start of combat (first 4.5s window takes frame with maximum alive units!)
      if (inCombat && rawEstimate) {
        const totalAlive = friendlyUnits.length + enemyUnits.length;
        const now = Date.now();
        if (!this.lockedCombatEstimate) {
          this.lockedCombatEstimate = rawEstimate;
          this.lockedCombatPeakUnits = totalAlive;
          this.lockedCombatStartedAt = now;
        } else if (
          now - this.lockedCombatStartedAt <= 4500 &&
          totalAlive > this.lockedCombatPeakUnits
        ) {
          this.lockedCombatEstimate = rawEstimate;
          this.lockedCombatPeakUnits = totalAlive;
        }
      } else if (!inCombat) {
        this.lockedCombatEstimate = null;
        this.lockedCombatPeakUnits = 0;
        this.lockedCombatStartedAt = 0;
      }

      const activeEstimate = inCombat ? this.lockedCombatEstimate : null;
      const combatWinRate = activeEstimate ? activeEstimate.winRate : null;

      this.writeDebugLog(
        `boxes=${boxes.length} enemyBars=${enemyHpStripes} inCombat=${inCombat} winRate=${combatWinRate} (${activeEstimate?.summaryLabel || 'idle'}) augs=[${detected.map((d) => d.name).join(' | ')}]`
      );

      this.emit('combat-changed', {
        inCombat: Boolean(inCombat && combatWinRate !== null),
        winRate: combatWinRate,
        summaryLabel: activeEstimate?.summaryLabel || '',
        matchedTraits: activeEstimate?.matchedTraits || [],
      });

      this.status.lastScanAt = new Date().toISOString();
      this.status.lastDetectedCount = detected.length;

      const minRequired = manual ? 1 : 2;
      if (hits.length >= minRequired) {
        const sig = hits.map((h) => `${h.augment.apiName}@${h.x.toFixed(2)}`).join('|');
        if (manual || sig !== this.lastSignature) {
          this.lastSignature = sig;
          this.emit('augments-detected', hits);
        }
      } else if (this.lastSignature !== '') {
        // Augments disappeared from screen (user finished picking) -> auto-hide badges!
        this.lastSignature = '';
        this.emit('augments-detected', []);
      }

      return { detected, hits, inCombat, winRateEstimate: activeEstimate };
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : String(err);
      this.writeDebugLog(`ERROR: ${msg}`);
      if (msg.includes('could not create image') || msg.includes('screencapture')) {
        this.status.screenPermission = 'denied';
        return {
          detected: [],
          permissionDenied: true,
          error: 'Cần cấp quyền Ghi màn hình (Screen Recording) cho Mac Tactician.',
        };
      }
      return { detected: [], error: msg };
    } finally {
      this.status.isScanning = false;
      try {
        if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg);
      } catch {}
      this.emitStatus();
    }
  }

  private emitStatus(): void {
    this.emit('status-changed', { ...this.status });
  }
}
