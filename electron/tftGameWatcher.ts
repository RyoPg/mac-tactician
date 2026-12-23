import { app, desktopCapturer, screen, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  createIdleTelemetry,
  CvDetectedTrait,
  CvUnitObservation,
  detectCombatPhaseFromOcr,
  DetectedAugmentHit,
  evaluateLiveCombat,
  hasBottomShopHud,
  LiveBoardWinRateEstimate,
  LiveCombatEvaluation,
  LiveMatchTelemetry,
  matchAugmentsFromOcr,
  OcrTextBox,
  parseStageTuple,
  rankContextualAugments,
} from '../src/engine/augmentMatcher';
import { AugmentStat, ItemMeta, MetaComp, MetaSnapshot, TraitMeta } from '../src/engine/types';
import { ExplorerDataset } from '../src/engine/verifiedAnalytics';

const execFileAsync = promisify(execFile);

export interface GameWatcherStatus {
  inGame: boolean;
  autoScanEnabled: boolean;
  screenPermission: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown';
  isScanning: boolean;
  lastScanAt: string | null;
  lastDetectedCount: number;
}

interface CleanCatalogFile {
  traits?: TraitMeta[];
  items?: ItemMeta[];
  components?: ItemMeta[];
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
  private capturePermissionDenied = false;
  private lastSignature = '';
  private cachedSnapshot: MetaSnapshot | null = null;
  private cachedSnapshotAt = 0;

  // Lightweight cached companions from data/catalog.json & data/explorer_boards.json
  private cachedCatalog: CleanCatalogFile | null = null;
  private cachedCatalogMtime = 0;
  private cachedExplorer: ExplorerDataset | null = null;
  private cachedExplorerMtime = 0;

  // Lock combat prediction at round start (when full boards clash, before units die mid-fight!)
  private lockedCombatEvaluation: LiveCombatEvaluation | null = null;
  private lockedCombatEstimate: LiveBoardWinRateEstimate | null = null;
  private lockedCombatPeakUnits = 0;
  private lockedCombatStartedAt = 0;

  // Rolling board memory across Planning -> Combat -> Augment Select (3-2 / 4-2 hides board & shop!)
  private lastKnownTraits: Array<{
    apiName: string;
    name: string;
    numUnits: number;
    style: number;
  }> = [];
  private lastKnownFriendlyUnits: Array<{
    star: number;
    itemCount: number;
    itemApis: string[];
  }> = [];
  private lastKnownStage: string | null = null;
  private lastKnownLevel: number | null = null;
  private lastKnownComp: MetaComp | null = null;
  private latestTelemetry: LiveMatchTelemetry = createIdleTelemetry();

  constructor(apiPort: number) {
    super();
    this.apiPort = apiPort;
  }

  public getStatus(): GameWatcherStatus {
    this.refreshScreenPermission();
    return { ...this.status };
  }

  public getLatestTelemetry(): LiveMatchTelemetry {
    return this.latestTelemetry;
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

  private resetRollingMemory(): void {
    this.lastKnownTraits = [];
    this.lastKnownFriendlyUnits = [];
    this.lastKnownStage = null;
    this.lastKnownLevel = null;
    this.lastKnownComp = null;
    this.lockedCombatEvaluation = null;
    this.lockedCombatEstimate = null;
    this.lockedCombatPeakUnits = 0;
    this.lockedCombatStartedAt = 0;
  }

  private refreshScreenPermission(): void {
    if (process.platform === 'darwin') {
      try {
        const perm = systemPreferences.getMediaAccessStatus('screen') as GameWatcherStatus['screenPermission'];
        if (this.capturePermissionDenied && perm !== 'granted') {
          this.status.screenPermission = 'denied';
        } else {
          this.status.screenPermission = perm;
        }
      } catch {
        this.status.screenPermission = this.capturePermissionDenied ? 'denied' : 'unknown';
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
        this.resetRollingMemory();
        this.emit('game-entered');
      } else {
        this.lastSignature = '';
        this.resetRollingMemory();
        const idleTelemetry = createIdleTelemetry();
        this.latestTelemetry = idleTelemetry;
        this.emit('augments-detected', []);
        this.emit('combat-changed', {
          inCombat: false,
          winRate: null,
          matchedTraits: [],
          telemetry: idleTelemetry,
        });
        this.emit('telemetry-changed', idleTelemetry);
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

  private resolveDataFilePath(filename: string): string | null {
    const candidates: string[] = [];
    try {
      candidates.push(path.join(app.getPath('userData'), 'data', filename));
    } catch {}
    if (process.resourcesPath) {
      candidates.push(path.join(process.resourcesPath, 'data', filename));
    }
    candidates.push(path.resolve(__dirname, '..', '..', 'data', filename));
    candidates.push(path.resolve(process.cwd(), 'data', filename));

    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
    return null;
  }

  private resolveVisionTemplatesPath(): string | null {
    return this.resolveDataFilePath('vision_templates.json');
  }

  private getCatalogData(): CleanCatalogFile | null {
    const filePath = this.resolveDataFilePath('catalog.json');
    if (!filePath) return this.cachedCatalog;
    try {
      const stat = fs.statSync(filePath);
      if (this.cachedCatalog && stat.mtimeMs === this.cachedCatalogMtime) {
        return this.cachedCatalog;
      }
      this.cachedCatalog = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as CleanCatalogFile;
      this.cachedCatalogMtime = stat.mtimeMs;
    } catch {}
    return this.cachedCatalog;
  }

  private getExplorerDataset(): ExplorerDataset | null {
    const filePath = this.resolveDataFilePath('explorer_boards.json');
    if (!filePath) return this.cachedExplorer;
    try {
      const stat = fs.statSync(filePath);
      if (this.cachedExplorer && stat.mtimeMs === this.cachedExplorerMtime) {
        return this.cachedExplorer;
      }
      this.cachedExplorer = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ExplorerDataset;
      this.cachedExplorerMtime = stat.mtimeMs;
    } catch {}
    return this.cachedExplorer;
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
    if (!this.cachedSnapshot) {
      const localComps = this.resolveDataFilePath('comps.json');
      if (localComps) {
        try {
          this.cachedSnapshot = JSON.parse(fs.readFileSync(localComps, 'utf-8')) as MetaSnapshot;
          this.cachedSnapshotAt = Date.now();
        } catch {}
      }
    }
    return this.cachedSnapshot;
  }

  private buildTraitsCatalog(
    snapshot: MetaSnapshot,
    catalogFile: CleanCatalogFile | null
  ): TraitMeta[] {
    const byApi = new Map<string, TraitMeta>();
    for (const tm of catalogFile?.traits || []) {
      byApi.set(tm.apiName, {
        apiName: tm.apiName,
        name: tm.name,
        iconUrl: tm.iconUrl,
        effects: [...(tm.effects || [])],
      });
    }
    for (const ts of snapshot.traitStats || []) {
      const cur = byApi.get(ts.apiName) || {
        apiName: ts.apiName,
        name: ts.name,
        iconUrl: ts.iconUrl,
        effects: [],
      };
      if (!cur.effects.some((e) => e.minUnits === ts.numUnits)) {
        cur.effects.push({ minUnits: ts.numUnits, maxUnits: 99, style: ts.style });
      }
      byApi.set(ts.apiName, cur);
    }
    return [...byApi.values()];
  }

  public async scanScreenNow(manual = true): Promise<{
    detected: AugmentStat[];
    hits?: DetectedAugmentHit[];
    inCombat?: boolean;
    winRateEstimate?: LiveBoardWinRateEstimate | null;
    telemetry?: LiveMatchTelemetry;
    permissionDenied?: boolean;
    error?: string;
  }> {
    if (this.status.isScanning) {
      return { detected: [], telemetry: this.latestTelemetry };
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
      // Use Electron's native desktopCapturer so it directly uses Mac Tactician's Screen Recording TCC permission
      const primary = screen.getPrimaryDisplay();
      const thumbW = Math.min(
        1920,
        Math.round(primary.size.width * Math.min(2, primary.scaleFactor || 1))
      );
      const thumbH = Math.min(
        1080,
        Math.round(primary.size.height * Math.min(2, primary.scaleFactor || 1))
      );
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });

      const primarySource =
        sources.find((s) => s.display_id === String(primary.id)) || sources[0];
      if (!primarySource || primarySource.thumbnail.isEmpty()) {
        this.capturePermissionDenied = true;
        this.status.screenPermission = 'denied';
        this.emitStatus();
        this.writeDebugLog(
          `ERROR: desktopCapturer empty thumbnail (perm=${this.status.screenPermission})`
        );
        return {
          detected: [],
          permissionDenied: true,
          error: 'Chưa có quyền Ghi màn hình (Screen Recording).',
        };
      }

      fs.writeFileSync(tmpImg, primarySource.thumbnail.toPNG());
      this.capturePermissionDenied = false;
      this.status.screenPermission = 'granted';

      const templatesPath = this.resolveVisionTemplatesPath();
      const ocrArgs = templatesPath ? [tmpImg, templatesPath] : [tmpImg];
      const { stdout } = await execFileAsync(ocrBin, ocrArgs, {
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
      const detectedTraits: CvDetectedTrait[] = Array.isArray(parsedOut?.detectedTraits)
        ? parsedOut.detectedTraits
        : [];

      const snapshot = await this.getSnapshot();
      if (!snapshot) return { detected: [] };
      const catalogAugments = snapshot.augments || [];
      const comps = snapshot.comps || [];
      const catalogFile = this.getCatalogData();
      const explorerDataset = this.getExplorerDataset();
      const traitsCatalog = this.buildTraitsCatalog(snapshot, catalogFile);
      const itemsCatalog: ItemMeta[] = [
        ...(catalogFile?.items || []),
        ...(catalogFile?.components || []),
      ];

      const rawHits = matchAugmentsFromOcr(boxes, catalogAugments);
      const hasShopHud = hasBottomShopHud(boxes);

      // Evaluate current live board frame (merges OCR + CV traits, Stage/Level, items, Meta Comp, Explorer KNN)
      const liveEval = evaluateLiveCombat({
        boxes,
        friendlyUnits,
        enemyUnits,
        detectedTraits,
        comps,
        traitsCatalog,
        itemsCatalog,
        itemStats: snapshot.itemStats || [],
        traitStats: snapshot.traitStats || [],
        combatModel: snapshot.combatModel || null,
        explorerDataset,
        fallbackTraits: hasShopHud ? this.lastKnownTraits : [],
        fallbackStage: this.lastKnownStage,
        fallbackLevel: this.lastKnownLevel,
      });

      // Detect new match reset (e.g. stage rolled back from Stage 3+ to Stage 1/2-1, or level dropped by >= 3)
      if (liveEval.stage && this.lastKnownStage) {
        const curSt = parseStageTuple(liveEval.stage);
        const prevSt = parseStageTuple(this.lastKnownStage);
        if (curSt && prevSt && curSt.numericOrder + 4 < prevSt.numericOrder) {
          this.resetRollingMemory();
        }
      }
      if (
        liveEval.level !== null &&
        this.lastKnownLevel !== null &&
        liveEval.level + 3 <= this.lastKnownLevel
      ) {
        this.resetRollingMemory();
      }

      if (liveEval.stage) this.lastKnownStage = liveEval.stage;
      if (liveEval.level !== null) this.lastKnownLevel = liveEval.level;

      // IMPORTANT: Do NOT require matchedTraits.length > 0 when friendlyUnits >= 1 && enemyUnits >= 2 && hasShopHud
      // because collapsed trait sidebars during combat previously caused traits=[] with enemyBars=10!
      const inCombat =
        rawHits.length === 0 &&
        friendlyUnits.length >= 1 &&
        enemyUnits.length >= 2 &&
        hasShopHud &&
        detectCombatPhaseFromOcr(boxes, {
          hasMatchedTraits:
            liveEval.activeTraits.length > 0 ||
            (friendlyUnits.length >= 1 && enemyUnits.length >= 2 && hasShopHud),
          enemyHpStripes,
          friendlyUnitsCount: friendlyUnits.length,
          enemyUnitsCount: enemyUnits.length,
        });

      const inPlanning = rawHits.length === 0 && !inCombat && hasShopHud;

      // Update rolling board memory during Planning & early peak Combat (never overwrite with mid-combat casualties!)
      if (inPlanning) {
        if (liveEval.activeTraits.length > 0) {
          this.lastKnownTraits = liveEval.activeTraits;
        }
        if (liveEval.friendlyUnits.length > 0) {
          this.lastKnownFriendlyUnits = liveEval.friendlyUnits;
        }
        if (liveEval.inferredComp) {
          this.lastKnownComp = liveEval.inferredComp.comp;
        }
      }

      // Lock initial full-board prediction at start of combat (first 4.5s window takes frame with maximum alive units!)
      if (inCombat && liveEval.winRate !== null) {
        const totalAlive = friendlyUnits.length + enemyUnits.length;
        const now = Date.now();
        const shouldLockOrUpgrade =
          !this.lockedCombatEvaluation ||
          (now - this.lockedCombatStartedAt <= 4500 &&
            totalAlive > this.lockedCombatPeakUnits);

        if (shouldLockOrUpgrade) {
          if (!this.lockedCombatEvaluation) {
            this.lockedCombatStartedAt = now;
          }
          this.lockedCombatEvaluation = liveEval;
          this.lockedCombatPeakUnits = totalAlive;
          this.lockedCombatEstimate = {
            winRate: liveEval.winRate,
            matchedCompName: liveEval.inferredComp?.comp.name ?? null,
            matchedTraits: liveEval.activeTraits.map((t) => t.name),
            summaryLabel: liveEval.summaryLabel,
            myUnitsCount: liveEval.friendlyUnits.length,
            enemyUnitsCount: liveEval.enemyUnits.length,
            myStarsTotal: liveEval.friendlyUnits.reduce((s, u) => s + u.star, 0),
            enemyStarsTotal: liveEval.enemyUnits.reduce((s, u) => s + u.star, 0),
            myItemsTotal: liveEval.friendlyUnits.reduce((s, u) => s + u.itemCount, 0),
            enemyItemsTotal: liveEval.enemyUnits.reduce((s, u) => s + u.itemCount, 0),
            source: 'cv_head_to_head',
          };

          if (liveEval.activeTraits.length > 0) {
            this.lastKnownTraits = liveEval.activeTraits;
          }
          if (liveEval.friendlyUnits.length >= this.lastKnownFriendlyUnits.length) {
            this.lastKnownFriendlyUnits = liveEval.friendlyUnits;
          }
          if (liveEval.inferredComp) {
            this.lastKnownComp = liveEval.inferredComp.comp;
          }
        }
      } else if (!inCombat) {
        this.lockedCombatEvaluation = null;
        this.lockedCombatEstimate = null;
        this.lockedCombatPeakUnits = 0;
        this.lockedCombatStartedAt = 0;
      }

      // Contextually rank detected augments using rolling board memory (works even at 3-2 / 4-2 when board is hidden!)
      const minRequired = manual ? 1 : 2;
      const rankedHits =
        rawHits.length > 0
          ? rankContextualAugments(
              rawHits,
              {
                activeTraits:
                  liveEval.activeTraits.length > 0
                    ? liveEval.activeTraits
                    : this.lastKnownTraits,
                friendlyUnits:
                  liveEval.friendlyUnits.length > 0
                    ? liveEval.friendlyUnits
                    : this.lastKnownFriendlyUnits,
                inferredComp: liveEval.inferredComp?.comp ?? this.lastKnownComp,
                stage: liveEval.stage ?? this.lastKnownStage,
                level: liveEval.level ?? this.lastKnownLevel,
              },
              comps,
              traitsCatalog
            )
          : [];
      const isAugmentPhase = rankedHits.length >= minRequired;
      const detected = rankedHits.map((h) => h.augment);

      const activeEstimate = inCombat ? this.lockedCombatEstimate : null;
      const activeCombatEval = inCombat ? this.lockedCombatEvaluation : null;
      const combatWinRate = activeEstimate ? activeEstimate.winRate : null;

      // Construct LiveMatchTelemetry for all 4 phases ('augments' | 'combat' | 'planning' | 'idle')
      let telemetry: LiveMatchTelemetry;
      if (isAugmentPhase) {
        const compRef = liveEval.inferredComp?.comp ?? this.lastKnownComp;
        telemetry = {
          phase: 'augments',
          stage: liveEval.stage ?? this.lastKnownStage,
          level: liveEval.level ?? this.lastKnownLevel,
          winRate: null,
          confidence: Math.max(0.7, liveEval.confidence),
          inferredCompId: compRef?.id ?? null,
          inferredCompName: compRef?.name ?? null,
          inferredPlaystyle: compRef?.playstyle ?? null,
          activeTraits: this.lastKnownTraits,
          friendlyUnits: this.lastKnownFriendlyUnits,
          enemyUnits: [],
          breakdown: {
            myUnitsPower: liveEval.breakdown.myUnitsPower,
            enemyUnitsPower: 0,
            myItemsPower: liveEval.breakdown.myItemsPower,
            enemyItemsPower: 0,
            myTraitsMetaPower: liveEval.breakdown.myTraitsMetaPower,
            enemyTraitsMetaPower: 0,
          },
          updatedAt: new Date().toISOString(),
        };
      } else if (inCombat && activeCombatEval) {
        const compRef = activeCombatEval.inferredComp?.comp ?? this.lastKnownComp;
        telemetry = {
          phase: 'combat',
          stage: activeCombatEval.stage ?? this.lastKnownStage,
          level: activeCombatEval.level ?? this.lastKnownLevel,
          winRate: combatWinRate,
          confidence: activeCombatEval.confidence,
          inferredCompId: compRef?.id ?? null,
          inferredCompName: compRef?.name ?? null,
          inferredPlaystyle: compRef?.playstyle ?? null,
          activeTraits: activeCombatEval.activeTraits,
          friendlyUnits: activeCombatEval.friendlyUnits,
          enemyUnits: activeCombatEval.enemyUnits,
          breakdown: activeCombatEval.breakdown,
          updatedAt: new Date().toISOString(),
        };
      } else if (inPlanning) {
        const compRef = liveEval.inferredComp?.comp ?? this.lastKnownComp;
        telemetry = {
          phase: 'planning',
          stage: liveEval.stage ?? this.lastKnownStage,
          level: liveEval.level ?? this.lastKnownLevel,
          winRate: null,
          confidence: liveEval.confidence,
          inferredCompId: compRef?.id ?? null,
          inferredCompName: compRef?.name ?? null,
          inferredPlaystyle: compRef?.playstyle ?? null,
          activeTraits:
            liveEval.activeTraits.length > 0 ? liveEval.activeTraits : this.lastKnownTraits,
          friendlyUnits:
            liveEval.friendlyUnits.length > 0
              ? liveEval.friendlyUnits
              : this.lastKnownFriendlyUnits,
          enemyUnits: [],
          breakdown: {
            myUnitsPower: liveEval.breakdown.myUnitsPower,
            enemyUnitsPower: 0,
            myItemsPower: liveEval.breakdown.myItemsPower,
            enemyItemsPower: 0,
            myTraitsMetaPower: liveEval.breakdown.myTraitsMetaPower,
            enemyTraitsMetaPower: 0,
          },
          updatedAt: new Date().toISOString(),
        };
      } else {
        telemetry = createIdleTelemetry();
      }

      this.latestTelemetry = telemetry;

      this.writeDebugLog(
        `phase=${telemetry.phase} stage=${telemetry.stage || '-'} lv=${telemetry.level || '-'} boxes=${boxes.length} enemyBars=${enemyHpStripes} inCombat=${inCombat} winRate=${combatWinRate} comp="${telemetry.inferredCompName || '-'}" traits=${telemetry.activeTraits.length} augs=[${detected.map((d) => d.name).join(' | ')}]`
      );

      this.emit('combat-changed', {
        inCombat: Boolean(inCombat && combatWinRate !== null),
        winRate: combatWinRate,
        summaryLabel: activeEstimate?.summaryLabel || '',
        matchedTraits: activeEstimate?.matchedTraits || [],
        telemetry,
      });
      this.emit('telemetry-changed', telemetry);

      this.status.lastScanAt = new Date().toISOString();
      this.status.lastDetectedCount = detected.length;

      if (isAugmentPhase) {
        const sig = [...rankedHits]
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .map((h) => `${h.augment.apiName}@${h.x.toFixed(2)}:${h.isRecommended ? 1 : 0}`)
          .join('|');
        if (manual || sig !== this.lastSignature) {
          this.lastSignature = sig;
          this.emit('augments-detected', rankedHits);
        }
      } else if (this.lastSignature !== '') {
        // Augments disappeared from screen (user finished picking) -> auto-hide badges!
        this.lastSignature = '';
        this.emit('augments-detected', []);
      }

      return {
        detected,
        hits: rankedHits,
        inCombat,
        winRateEstimate: activeEstimate,
        telemetry,
      };
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : String(err);
      this.writeDebugLog(`ERROR: ${msg}`);
      if (
        msg.includes('Failed to get sources') ||
        msg.includes('could not create image') ||
        msg.includes('screencapture')
      ) {
        this.capturePermissionDenied = true;
        this.status.screenPermission = 'denied';
        this.emitStatus();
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
