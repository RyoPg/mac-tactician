import { AugmentStat, MetaComp } from './types';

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

export interface DetectedAugmentHit {
  augment: AugmentStat;
  score: number;
  x: number;
  y: number;
  slotIndex: number; // 0 = left, 1 = middle, 2 = right
}

/**
 * Matches macOS Vision OCR text boxes against the live TFT Augment catalog.
 * Prioritizes the 3 augment card zones (Left / Center / Right) and returns up to 3 matches ordered left-to-right.
 */
export function matchAugmentsFromOcr(
  boxes: OcrTextBox[],
  augments: AugmentStat[]
): DetectedAugmentHit[] {
  if (!boxes.length || !augments.length) return [];

  const normalizedCatalog = augments
    .map((aug) => ({
      aug,
      norm: normalizeVietnamese(aug.name),
    }))
    .filter((item) => item.norm.length >= 3);

  // Merge adjacent lines in the same card column (some augment names wrap to 2 lines)
  const candidates: Array<{ text: string; norm: string; x: number; y: number }> = [];
  for (const b of boxes) {
    const norm = normalizeVietnamese(b.text);
    if (norm.length < 3) continue;
    // Ignore very top/bottom edge HUD chrome (LP/timer/chat) unless full screen
    if (b.y < 0.08 || b.y > 0.90) continue;
    candidates.push({ text: b.text, norm, x: b.x + b.width / 2, y: b.y });
  }

  // Also synthesize 2-line combinations for vertically close boxes in the same column
  // IMPORTANT: freeze baseCount so pushed combinations don't loop infinitely!
  const baseCount = candidates.length;
  for (let i = 0; i < baseCount; i++) {
    for (let j = i + 1; j < baseCount; j++) {
      const a = candidates[i];
      const b = candidates[j];
      if (Math.abs(a.x - b.x) < 0.09 && Math.abs(a.y - b.y) < 0.045) {
        const first = a.y <= b.y ? a : b;
        const second = a.y <= b.y ? b : a;
        candidates.push({
          text: `${first.text} ${second.text}`,
          norm: `${first.norm} ${second.norm}`,
          x: (first.x + second.x) / 2,
          y: first.y,
        });
      }
    }
  }

  const hits: DetectedAugmentHit[] = [];

  for (const cand of candidates) {
    let bestAug: AugmentStat | null = null;
    let bestScore = 0;

    for (const entry of normalizedCatalog) {
      let score = 0;
      if (cand.norm === entry.norm) {
        score = 1.0;
      } else if (
        cand.norm.length >= 6 &&
        entry.norm.length >= 6 &&
        (cand.norm.includes(entry.norm) || entry.norm.includes(cand.norm))
      ) {
        const ratio =
          Math.min(cand.norm.length, entry.norm.length) /
          Math.max(cand.norm.length, entry.norm.length);
        score = ratio >= 0.72 ? 0.85 + ratio * 0.12 : 0;
      } else {
        const dice = bigramDice(cand.norm, entry.norm);
        if (dice >= 0.78) {
          score = dice;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestAug = entry.aug;
      }
    }

    if (bestAug && bestScore >= 0.78) {
      const slotIndex = cand.x < 0.37 ? 0 : cand.x < 0.63 ? 1 : 2;
      hits.push({
        augment: bestAug,
        score: bestScore,
        x: cand.x,
        y: cand.y,
        slotIndex,
      });
    }
  }

  // Deduplicate by apiName keeping highest score, then pick best per slot (left/middle/right)
  hits.sort((a, b) => b.score - a.score);
  const usedApi = new Set<string>();
  const bySlot = new Map<number, DetectedAugmentHit>();

  for (const hit of hits) {
    if (usedApi.has(hit.augment.apiName)) continue;
    if (!bySlot.has(hit.slotIndex)) {
      bySlot.set(hit.slotIndex, hit);
      usedApi.add(hit.augment.apiName);
    } else if (bySlot.size < 3) {
      // If two distinct augments fell in same horizontal bucket, still keep up to 3
      const freeSlot = [0, 1, 2].find((s) => !bySlot.has(s));
      if (freeSlot !== undefined) {
        bySlot.set(freeSlot, { ...hit, slotIndex: freeSlot });
        usedApi.add(hit.augment.apiName);
      }
    }
    if (bySlot.size >= 3) break;
  }

  return [...bySlot.values()].sort((a, b) => a.x - b.x);
}

export interface LiveBoardWinRateEstimate {
  winRate: number; // 0..100
  matchedCompName: string | null;
  matchedTraits: string[];
  source: 'ocr_traits' | 'pinned_comp';
}

/**
 * Reads active TFT traits from the left sidebar (x < 0.24) via OCR and matches
 * them against live Riot API MetaComps to estimate the player's current Win Rate %.
 */
export function estimateBoardWinRateFromOcr(
  boxes: OcrTextBox[],
  comps: MetaComp[]
): LiveBoardWinRateEstimate | null {
  if (!boxes.length || !comps.length) return null;

  // Collect all unique trait names from current live MetaComps
  const traitMap = new Map<string, string>(); // normalized -> display name
  for (const c of comps) {
    for (const tr of c.traits) {
      const norm = normalizeVietnamese(tr.name);
      if (norm.length >= 3) {
        traitMap.set(norm, tr.name);
      }
    }
  }

  // Left sidebar of TFT screen where active traits are always listed
  const leftBoxes = boxes.filter((b) => b.x < 0.24 && b.y >= 0.10 && b.y <= 0.85);
  const detectedTraits = new Set<string>();

  for (const b of leftBoxes) {
    const norm = normalizeVietnamese(b.text);
    if (norm.length < 3) continue;
    for (const [trNorm, trName] of traitMap.entries()) {
      if (norm === trNorm || norm.includes(trNorm) || (trNorm.length >= 5 && bigramDice(norm, trNorm) >= 0.82)) {
        detectedTraits.add(trName);
      }
    }
  }

  if (detectedTraits.size === 0) return null;

  // Score each live MetaComp by trait overlap with the player's current board
  let bestComp: MetaComp | null = null;
  let bestScore = 0;

  for (const comp of comps) {
    let overlap = 0;
    for (const tr of comp.traits) {
      if (detectedTraits.has(tr.name)) {
        overlap += tr.style >= 5 ? 2.2 : tr.style >= 3 ? 1.5 : 1.0;
      }
    }
    if (overlap > bestScore) {
      bestScore = overlap;
      bestComp = comp;
    }
  }

  if (!bestComp || bestScore <= 0) return null;

  // Convert comp's Top 1% + Top 4% into a live combat/match win probability indicator
  // Weighted blend reflecting how strong the board is in the current live meta
  const liveWinChance = Number(
    Math.max(12, Math.min(88, bestComp.top4Rate * 0.72 + bestComp.winRate * 0.85)).toFixed(1)
  );

  return {
    winRate: liveWinChance,
    matchedCompName: bestComp.name,
    matchedTraits: [...detectedTraits].slice(0, 4),
    source: 'ocr_traits',
  };
}

/**
 * Detects whether the TFT screen is currently in an active match / combat round (not in lobby).
 * Supports both legacy "VS" header AND new Unreal Engine TFT client (Stage "X-Y" at top + active traits on left).
 */
export function detectCombatPhaseFromOcr(boxes: OcrTextBox[], hasMatchedTraits = false): boolean {
  if (!boxes.length) return false;
  let hasStageHeader = false;
  for (const b of boxes) {
    if (b.y > 0.18) continue;
    const cx = b.x + b.width / 2;
    if (cx < 0.18 || cx > 0.82) continue;
    const raw = b.text.trim().toLowerCase();
    // Explicit "vs" combat header
    if (raw === 'vs' || raw === 'v.s' || /\bvs\b/.test(raw)) {
      return true;
    }
    // TFT Stage indicator at top (e.g., "2-1", "3-4", "4-2", "5-6")
    if (/^[1-8]\s*-\s*[1-7]$/.test(raw)) {
      hasStageHeader = true;
    }
  }
  return hasStageHeader && hasMatchedTraits;
}
