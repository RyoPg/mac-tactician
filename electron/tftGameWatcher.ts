import { app, systemPreferences } from 'electron';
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
    if (process.platform === 'darwin' && this.status.screenPermission === 'denied') {
      this.emitStatus();
      return {
        detected: [],
        permissionDenied: true,
        error: 'Cần cấp quyền Ghi màn hình (Screen Recording) trong Cài đặt macOS để tự quét Lõi.',
      };
    }

    const ocrBin = this.resolveOcrBinaryPath();
    if (!ocrBin) {
      return { detected: [], error: 'Không tìm thấy công cụ OCR macOS (bin/tft-ocr).' };
    }

    this.status.isScanning = true;
    this.emitStatus();

    const tmpImg = path.join(os.tmpdir(), `mac-metatft-scan-${Date.now()}.png`);
    try {
      // Capture main display silently (-x = no shutter sound)
      await execFileAsync('/usr/sbin/screencapture', ['-x', '-t', 'png', tmpImg], {
        timeout: 4000,
      });

      if (!fs.existsSync(tmpImg)) {
        this.status.screenPermission = 'denied';
        return {
          detected: [],
          permissionDenied: true,
          error: 'Chưa có quyền Ghi màn hình (Screen Recording).',
        };
      }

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

      const inCombat = detectCombatPhaseFromOcr(boxes);
      const winRateEstimate = estimateBoardWinRateFromOcr(boxes, comps);
      const combatWinRate = inCombat && winRateEstimate ? winRateEstimate.winRate : null;

      this.emit('combat-changed', {
        inCombat: Boolean(inCombat && combatWinRate !== null),
        winRate: combatWinRate,
        matchedTraits: winRateEstimate?.matchedTraits || [],
      });

      const hits = matchAugmentsFromOcr(boxes, catalog);
      const detected = hits.map((h) => h.augment);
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
