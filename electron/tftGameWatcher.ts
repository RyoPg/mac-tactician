import { app, desktopCapturer, screen, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  detectCombatPhaseFromOcr,
  DetectedAugmentHit,
  estimateBoardWinRateFromOcr,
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

    const tmpImg = path.join(os.tmpdir(), `mac-metatft-scan-${Date.now()}.png`);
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
        timeout: 6000,
        maxBuffer: 4 * 1024 * 1024,
      });

      const boxes = JSON.parse(stdout || '[]') as OcrTextBox[];
      const res = await fetch(`http://127.0.0.1:${this.apiPort}/api/comps`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return { detected: [] };
      const snapshot = (await res.json()) as MetaSnapshot;
      const catalog = snapshot.augments || [];
      const comps = snapshot.comps || [];

      const winRateEstimate = estimateBoardWinRateFromOcr(boxes, comps);
      const inCombat = detectCombatPhaseFromOcr(
        boxes,
        Boolean(winRateEstimate && winRateEstimate.matchedTraits.length > 0)
      );
      const combatWinRate = inCombat && winRateEstimate ? winRateEstimate.winRate : null;

      const hits = matchAugmentsFromOcr(boxes, catalog);
      const detected = hits.map((h) => h.augment);

      const topSample = boxes
        .filter((b) => b.y < 0.18)
        .slice(0, 6)
        .map((b) => b.text)
        .join(' | ');
      this.writeDebugLog(
        `boxes=${boxes.length} inGame=${this.status.inGame} perm=${this.status.screenPermission} inCombat=${inCombat} winRate=${combatWinRate} traits=[${(winRateEstimate?.matchedTraits || []).join(',')}] augs=${hits.length} top=[${topSample}]`
      );

      this.emit('combat-changed', {
        inCombat: Boolean(inCombat && combatWinRate !== null),
        winRate: combatWinRate,
        matchedTraits: winRateEstimate?.matchedTraits || [],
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

      return { detected, hits, inCombat, winRateEstimate };
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : String(err);
      this.writeDebugLog(`ERROR: ${msg}`);
      if (msg.includes('could not create image') || msg.includes('screencapture')) {
        this.status.screenPermission = 'denied';
        return {
          detected: [],
          permissionDenied: true,
          error: 'Cần cấp quyền Ghi màn hình (Screen Recording) cho Mac MetaTFT.',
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
