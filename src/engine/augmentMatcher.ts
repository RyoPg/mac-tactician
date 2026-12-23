import {
  AugmentStat,
  CombatModelWeights,
  ItemMeta,
  MetaComp,
  TraitMeta,
  VerifiedItemStat,
  VerifiedTraitStat,
} from './types';
import { ExplorerDataset } from './verifiedAnalytics';
import {
  AugmentBoardContext,
  createIdleTelemetry,
  evaluateLiveCombat,
  inferClosestMetaComp,
  LiveCombatEvaluation,
  LiveMatchTelemetry,
  mergeDetectedTraits,
  parseStageAndLevelFromOcr,
  parseStageTuple,
  rankContextualAugments,
  unitBasePower,
  unitItemScale,
} from './liveCombatEngine';

export type { AugmentBoardContext, LiveCombatEvaluation, LiveMatchTelemetry };
export {
  createIdleTelemetry,
  evaluateLiveCombat,
  inferClosestMetaComp,
  mergeDetectedTraits,
  parseStageAndLevelFromOcr,
  parseStageTuple,
  rankContextualAugments,
  unitBasePower,
  unitItemScale,
};

export interface CvUnitObservation {
  star: number;
  itemCount: number;
  itemApis?: string[];
  cost?: number;
  championApi?: string;
}

export interface CvDetectedTrait {
  apiName: string;
  style: number;
  count?: number;
}

export interface OcrTextBox {
  text: string;
  x: number; // 0..1 left to right
  y: number; // 0..1 top to bottom
  width: number;
  height: number;
}

export function normalizeVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9+\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactAlnum(norm: string): string {
  return norm.replace(/\s+/g, '');
}

function bigramDice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = bigrams.get(bg) ?? 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      matches++;
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function isOwnOverlayText(norm: string): boolean {
  return (
    norm.startsWith('thang ') ||
    norm.startsWith('hang tb') ||
    norm.includes('ti le thang') ||
    (norm.startsWith('toi ') && norm.includes('dich ')) ||
    norm.includes('top 4 ') ||
    norm.includes('top4 ')
  );
}

/**
 * Checks whether the bottom TFT Shop HUD is visible on screen
 * ("Cấp X", "Mua XP", "Đổi lại", or shop roll odds "15% • 20%...").
 * False in Lobby, Loading, Augment Select (shop is hidden during Augment Select!), and Post-Game.
 */
export function hasBottomShopHud(boxes: OcrTextBox[]): boolean {
  let signals = 0;
  for (const b of boxes) {
    if (b.y < 0.78) continue;
    const norm = normalizeVietnamese(b.text);
    const raw = b.text;
    if (
      /^cap\s*[1-9]/.test(norm) ||
      norm.includes('mua xp') ||
      norm.includes('doi lai') ||
      norm === 'oilal' ||
      (raw.match(/%/g) || []).length >= 2
    ) {
      signals++;
    }
  }
  return signals >= 1;
}

/**
 * Checks whether the screen is currently showing the 3-Augment Selection modal ("Chọn Một").
 */
export function isAugmentSelectionScreen(boxes: OcrTextBox[]): boolean {
  if (hasBottomShopHud(boxes)) {
    // During Augment Selection in TFT, the bottom shop is always hidden
    return false;
  }

  let hasChonMotHeader = false;
  const occupiedCardCols = new Set<number>();

  for (const b of boxes) {
    const norm = normalizeVietnamese(b.text);
    if (!norm || isOwnOverlayText(norm)) continue;

    // Header "Chọn Một" sits around x=0.42..0.58, y=0.16..0.25 (fast OCR may read "ChDn-Mot")
    if (b.y >= 0.14 && b.y <= 0.27 && b.x >= 0.35 && b.x <= 0.65) {
      if (
        norm.includes('chon mot') ||
        norm.includes('chdn mot') ||
        bigramDice(compactAlnum(norm), 'chonmot') >= 0.7
      ) {
        hasChonMotHeader = true;
      }
    }

    // Augment card title + description band: y in 0.48..0.66 across 3 card columns
    const cx = b.x + b.width / 2;
    if (b.y >= 0.47 && b.y <= 0.66 && norm.length >= 5) {
      if (cx >= 0.16 && cx < 0.39) occupiedCardCols.add(0);
      else if (cx >= 0.39 && cx < 0.61) occupiedCardCols.add(1);
      else if (cx >= 0.61 && cx <= 0.84) occupiedCardCols.add(2);
    }
  }

  return (hasChonMotHeader && occupiedCardCols.size >= 1) || occupiedCardCols.size >= 3;
}

export interface DetectedAugmentHit {
  augment: AugmentStat;
  score: number;
  x: number;
  y: number;
  slotIndex: number; // 0 = left (28%), 1 = middle (50%), 2 = right (72%)
  isRecommended?: boolean;
  contextualScore?: number;
  fitReason?: string;
}

const SLOT_CENTER_X = [0.28, 0.50, 0.72] as const;

/**
 * Matches macOS Vision OCR text boxes against the live TFT Augment catalog.
 * Uses BOTH title matching (space-insensitive for fast OCR like "HopMu" -> "Hộp Mù")
 * AND description matching (for short titles missed by fast OCR like "Mở Lối").
 */
export function matchAugmentsFromOcr(
  boxes: OcrTextBox[],
  augments: AugmentStat[],
  options?: { skipScreenGate?: boolean }
): DetectedAugmentHit[] {
  if (!boxes.length || !augments.length) return [];
  if (!options?.skipScreenGate && !isAugmentSelectionScreen(boxes)) {
    return [];
  }

  const catalog = augments
    .map((aug) => {
      const normName = normalizeVietnamese(aug.name);
      const compactName = compactAlnum(normName);
      const normDesc = normalizeVietnamese(aug.description || '');
      const descTokens = normDesc.split(' ').filter((w) => w.length >= 3);
      return { aug, normName, compactName, normDesc, descTokens };
    })
    .filter((item) => item.compactName.length >= 3);

  // Bucket OCR lines inside the 3 Augment card columns (0: Left, 1: Center, 2: Right)
  const colTitleLines: Array<string[]> = [[], [], []];
  const colAllLines: Array<string[]> = [[], [], []];

  for (const b of boxes) {
    if (b.y < 0.38 || b.y > 0.70) continue;
    const norm = normalizeVietnamese(b.text);
    if (norm.length < 2 || isOwnOverlayText(norm)) continue;

    const cx = b.x + b.width / 2;
    let slot = -1;
    if (cx >= 0.14 && cx < 0.39) slot = 0;
    else if (cx >= 0.39 && cx < 0.61) slot = 1;
    else if (cx >= 0.61 && cx <= 0.86) slot = 2;
    if (slot < 0) continue;

    colAllLines[slot].push(norm);
    // Card titles sit around y = 0.45..0.54
    if (b.y <= 0.545) {
      colTitleLines[slot].push(norm);
    }
  }

  const usedApi = new Set<string>();
  const results: DetectedAugmentHit[] = [];

  for (let slot = 0; slot < 3; slot++) {
    const titles = colTitleLines[slot];
    const allLines = colAllLines[slot];
    if (titles.length === 0 && allLines.length === 0) continue;

    // Candidate title strings (single line + joined 2-line title)
    const titleCands = [...titles];
    if (titles.length >= 2) {
      titleCands.push(titles.slice(0, 2).join(' '));
    }
    const joinedColDesc = allLines.join(' ');
    const compactColDesc = compactAlnum(joinedColDesc);

    let bestAug: AugmentStat | null = null;
    let bestScore = 0;

    for (const entry of catalog) {
      if (usedApi.has(entry.aug.apiName)) continue;

      let titleScore = 0;
      for (const tc of titleCands) {
        const tcCompact = compactAlnum(tc);
        if (tcCompact === entry.compactName) {
          titleScore = 1.0;
          break;
        }
        const dice = Math.max(
          bigramDice(tc, entry.normName),
          bigramDice(tcCompact, entry.compactName)
        );
        if (dice > titleScore) titleScore = dice;
      }

      // Description similarity (rescues short titles missed by fast OCR, e.g. "Mở Lối")
      let descScore = 0;
      if (joinedColDesc.length >= 15 && entry.descTokens.length >= 4) {
        let matchedTokens = 0;
        for (const tok of entry.descTokens) {
          if (joinedColDesc.includes(tok) || (tok.length >= 4 && compactColDesc.includes(tok))) {
            matchedTokens++;
          }
        }
        const tokenRatio = matchedTokens / entry.descTokens.length;
        const descDice = bigramDice(
          compactColDesc.slice(0, 90),
          compactAlnum(entry.normDesc).slice(0, 90)
        );
        descScore = Math.max(tokenRatio * 0.95, descDice);
      }

      const combined = Math.max(titleScore, descScore * 0.96, titleScore * 0.65 + descScore * 0.4);
      if (combined > bestScore) {
        bestScore = combined;
        bestAug = entry.aug;
      }
    }

    if (bestAug && bestScore >= 0.56) {
      usedApi.add(bestAug.apiName);
      results.push({
        augment: bestAug,
        score: Number(bestScore.toFixed(3)),
        x: SLOT_CENTER_X[slot],
        y: 0.855,
        slotIndex: slot,
      });
    }
  }

  return results;
}

export interface LiveBoardWinRateEstimate {
  winRate: number; // 0..100
  matchedCompName: string | null;
  matchedTraits: string[];
  summaryLabel: string;
  myUnitsCount: number;
  enemyUnitsCount: number;
  myStarsTotal: number;
  enemyStarsTotal: number;
  myItemsTotal: number;
  enemyItemsTotal: number;
  source: 'cv_head_to_head';
}

/**
 * Computes live Head-to-Head Combat Win % between YOUR board and the ENEMY board
 * using real detected units, star levels (1★/2★/3★), exact CV-matched items,
 * merged OCR + CV trait breakpoints, Meta Comp archetype synergy, and empirical weights.
 */
export function estimateLiveCombatWinChance(params: {
  boxes: OcrTextBox[];
  friendlyUnits: CvUnitObservation[];
  enemyUnits: CvUnitObservation[];
  detectedTraits?: CvDetectedTrait[];
  comps: MetaComp[];
  traitsCatalog?: TraitMeta[];
  itemsCatalog?: ItemMeta[];
  itemStats?: VerifiedItemStat[];
  traitStats?: VerifiedTraitStat[];
  combatModel?: CombatModelWeights | null;
  explorerDataset?: ExplorerDataset | null;
  fallbackTraits?: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  fallbackStage?: string | null;
  fallbackLevel?: number | null;
  enemyLevel?: number | null;
}): LiveBoardWinRateEstimate | null {
  if (params.friendlyUnits.length === 0 || params.enemyUnits.length === 0) return null;

  const evaluation = evaluateLiveCombat(params);
  if (evaluation.winRate === null) return null;

  const myStarsTotal = evaluation.friendlyUnits.reduce((s, u) => s + u.star, 0);
  const enemyStarsTotal = evaluation.enemyUnits.reduce((s, u) => s + u.star, 0);
  const myItemsTotal = evaluation.friendlyUnits.reduce((s, u) => s + u.itemCount, 0);
  const enemyItemsTotal = evaluation.enemyUnits.reduce((s, u) => s + u.itemCount, 0);

  return {
    winRate: evaluation.winRate,
    matchedCompName: evaluation.inferredComp?.comp.name ?? null,
    matchedTraits: evaluation.activeTraits.map((t) => t.name),
    summaryLabel: evaluation.summaryLabel,
    myUnitsCount: evaluation.friendlyUnits.length,
    enemyUnitsCount: evaluation.enemyUnits.length,
    myStarsTotal,
    enemyStarsTotal,
    myItemsTotal,
    enemyItemsTotal,
    source: 'cv_head_to_head',
  };
}

/**
 * Detects whether the TFT screen is currently in an active combat round (NOT Lobby, NOT Planning, NOT Augment Select, NOT Post-Game).
 * - Requires bottom Shop HUD to be visible (proves we are on the live board, not Lobby/Carousel/Augment/Post-Game).
 * - Does NOT fail when left-sidebar traits are collapsed (`hasMatchedTraits === false`) as long as
 *   `friendlyUnitsCount >= 1 && enemyUnitsCount >= 2` are observed on the live arena.
 */
export function detectCombatPhaseFromOcr(
  boxes: OcrTextBox[],
  options?: {
    hasMatchedTraits?: boolean;
    enemyHpStripes?: number;
    friendlyUnitsCount?: number;
    enemyUnitsCount?: number;
  }
): boolean {
  if (!boxes.length) return false;

  // Post-game summary check ("ID Trận Đấu" at top)
  for (const b of boxes) {
    if (b.y < 0.12 && normalizeVietnamese(b.text).includes('id tran')) {
      return false;
    }
  }

  const hasArenaClash =
    (options?.friendlyUnitsCount ?? 0) >= 1 && (options?.enemyUnitsCount ?? 0) >= 2;
  const hasBoardPresence = Boolean(options?.hasMatchedTraits) || hasArenaClash;
  const onActiveBoard = hasBottomShopHud(boxes) && hasBoardPresence;
  if (!onActiveBoard) return false;

  // Explicit "Giao Tranh" / "VS" banner while on an active PvP board
  for (const b of boxes) {
    if (b.y > 0.23) continue;
    const cx = b.x + b.width / 2;
    if (cx < 0.25 || cx > 0.75) continue;
    const norm = normalizeVietnamese(b.text);
    if (!norm || isOwnOverlayText(norm)) continue;
    const compact = compactAlnum(norm);
    if (
      norm === 'vs' ||
      /\bvs\b/.test(norm) ||
      norm.includes('giao tranh') ||
      bigramDice(compact, 'giaotranh') >= 0.68
    ) {
      return (options?.enemyHpStripes ?? 10) >= 8;
    }
  }

  // Active PvP combat has enemy team units on the arena (>= 9 crimson/red HP bar stripes)
  if (typeof options?.enemyHpStripes === 'number') {
    return options.enemyHpStripes >= 9;
  }

  return false;
}
