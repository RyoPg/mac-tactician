import {
  AugmentStat,
  CombatModelWeights,
  ItemMeta,
  MetaComp,
  PlaystyleTag,
  TraitMeta,
  VerifiedItemStat,
  VerifiedTraitStat,
} from './types';
import { ExplorerDataset } from './verifiedAnalytics';
import type {
  CvDetectedTrait,
  CvUnitObservation,
  DetectedAugmentHit,
  OcrTextBox,
} from './augmentMatcher';

export interface LiveMatchTelemetry {
  phase: 'idle' | 'planning' | 'combat' | 'augments';
  stage: string | null;
  level: number | null;
  winRate: number | null;
  confidence: number;
  inferredCompId: string | null;
  inferredCompName: string | null;
  inferredPlaystyle: string | null;
  activeTraits: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  friendlyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  enemyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  breakdown: {
    myUnitsPower: number;
    enemyUnitsPower: number;
    myItemsPower: number;
    enemyItemsPower: number;
    myTraitsMetaPower: number;
    enemyTraitsMetaPower: number;
  };
  updatedAt: string;
}

export interface ParsedStageTuple {
  raw: string;
  major: number;
  round: number;
  numericOrder: number;
}

export interface InferredCompMatch {
  comp: MetaComp;
  matchScore: number;
  coherenceRatio: number; // 0..1
  expectedCarryCost: number;
  expectedAvgCost: number;
  bisItemApis: Set<string>;
  altItemApis: Set<string>;
}

export interface LiveCombatEvaluation {
  winRate: number | null;
  confidence: number;
  stage: string | null;
  level: number | null;
  activeTraits: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  inferredComp: InferredCompMatch | null;
  friendlyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  enemyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  breakdown: LiveMatchTelemetry['breakdown'];
  summaryLabel: string;
}

export interface AugmentBoardContext {
  activeTraits: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  friendlyUnits?: Array<{ star: number; itemCount: number; itemApis?: string[] }>;
  friendlyItemApis?: string[];
  inferredComp?: MetaComp | null;
  stage?: string | null;
  level?: number | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeTextVi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9+/\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPunct(norm: string): string {
  return norm.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function compactAlnum(norm: string): string {
  return norm.replace(/[^a-z0-9]/g, '');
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

function isOverlayEcho(norm: string): boolean {
  const clean = stripPunct(norm);
  return (
    clean.startsWith('thang ') ||
    clean.startsWith('hang tb') ||
    clean.includes('ti le thang') ||
    (clean.startsWith('toi ') && clean.includes('dich ')) ||
    clean.includes('top 4 ') ||
    clean.includes('top4 ')
  );
}

export function createIdleTelemetry(): LiveMatchTelemetry {
  return {
    phase: 'idle',
    stage: null,
    level: null,
    winRate: null,
    confidence: 0,
    inferredCompId: null,
    inferredCompName: null,
    inferredPlaystyle: null,
    activeTraits: [],
    friendlyUnits: [],
    enemyUnits: [],
    breakdown: {
      myUnitsPower: 0,
      enemyUnitsPower: 0,
      myItemsPower: 0,
      enemyItemsPower: 0,
      myTraitsMetaPower: 0,
      enemyTraitsMetaPower: 0,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function parseStageTuple(stage: string | null | undefined): ParsedStageTuple | null {
  if (!stage) return null;
  const m = stage.trim().match(/^([1-8])\s*[-–—.]\s*([1-7])$/);
  if (!m) return null;
  const major = Number(m[1]);
  const round = Number(m[2]);
  return {
    raw: `${major}-${round}`,
    major,
    round,
    numericOrder: major * 10 + round,
  };
}

/**
 * Extracts TFT Stage (e.g. "2-1".."7-6" from top HUD bar y < 0.12)
 * and Player Level ("Cấp 3..10" from bottom shop HUD y > 0.78).
 */
export function parseStageAndLevelFromOcr(boxes: OcrTextBox[]): {
  stage: string | null;
  level: number | null;
} {
  let bestStage: string | null = null;
  let bestStageScore = -1;
  let bestLevel: number | null = null;
  let bestLevelScore = -1;

  for (const b of boxes) {
    const raw = (b.text || '').trim();
    if (!raw) continue;
    const norm = normalizeTextVi(raw);
    if (!norm || isOverlayEcho(norm)) continue;

    // 1. Top Bar Stage detection (y < 0.12)
    if (b.y < 0.12) {
      if (norm.includes('id tran')) continue;
      // Direct stage pattern e.g. "2-1", "4-2", "Vòng 3-5", "Stage 5-2"
      const directMatch =
        raw.match(/(?:^|[^\d])([1-7])\s*[-–—]\s*([1-7])(?:$|[^\d])/) ||
        norm.match(/(?:vong|stage)\s*([1-7])\s*[-–—.\s]\s*([1-7])\b/);
      if (directMatch) {
        const major = Number(directMatch[1]);
        const round = Number(directMatch[2]);
        if (major >= 1 && major <= 7 && round >= 1 && round <= 7) {
          const cx = b.x + (b.width || 0) / 2;
          // TFT top stage pill sits around x = 0.30..0.58
          const centerScore = cx >= 0.22 && cx <= 0.68 ? 2 : 1;
          const stage2PlusBonus = major >= 2 ? 0.5 : 0;
          const score = centerScore + stage2PlusBonus;
          if (score > bestStageScore) {
            bestStageScore = score;
            bestStage = `${major}-${round}`;
          }
        }
      }
    }

    // 2. Bottom Shop HUD Level detection (y > 0.78)
    if (b.y > 0.78) {
      const clean = stripPunct(norm);
      const lvMatch =
        clean.match(/\b(?:cap|c4p|lvl|lv|level)\s*(10|11|[1-9])\b/) ||
        clean.match(/^(?:cap|c4p)(10|11|[1-9])$/);
      if (lvMatch) {
        const lv = Number(lvMatch[1]);
        if (lv >= 1 && lv <= 11) {
          const leftBonus = b.x < 0.32 ? 2 : 1;
          if (leftBonus > bestLevelScore) {
            bestLevelScore = leftBonus;
            bestLevel = lv;
          }
        }
      }
    }
  }

  return { stage: bestStage, level: bestLevel };
}

interface UnifiedTraitEntry {
  apiName: string;
  name: string;
  normName: string;
  compactName: string;
  effects: Array<{ minUnits: number; style: number }>;
}

function buildTraitCatalogMap(params: {
  traitsCatalog?: TraitMeta[];
  traitStats?: VerifiedTraitStat[];
  comps?: MetaComp[];
}): {
  byApi: Map<string, UnifiedTraitEntry>;
  byApiLower: Map<string, UnifiedTraitEntry>;
  entries: UnifiedTraitEntry[];
  usesSet19FiveStyleScale: boolean;
} {
  const byApi = new Map<string, UnifiedTraitEntry>();

  const upsert = (
    apiName: string,
    name: string,
    effects: Array<{ minUnits: number; style: number }>
  ) => {
    if (!apiName || !name) return;
    const normName = stripPunct(normalizeTextVi(name));
    if (!normName) return;
    const existing = byApi.get(apiName);
    if (!existing) {
      byApi.set(apiName, {
        apiName,
        name,
        normName,
        compactName: compactAlnum(normName),
        effects: [...effects],
      });
    } else {
      for (const eff of effects) {
        if (!existing.effects.some((e) => e.minUnits === eff.minUnits)) {
          existing.effects.push(eff);
        }
      }
    }
  };

  for (const tm of params.traitsCatalog || []) {
    upsert(
      tm.apiName,
      tm.name,
      (tm.effects || []).map((e) => ({ minUnits: e.minUnits, style: e.style }))
    );
  }

  for (const ts of params.traitStats || []) {
    upsert(ts.apiName, ts.name, [{ minUnits: Math.max(1, ts.numUnits), style: ts.style }]);
  }

  for (const c of params.comps || []) {
    for (const tr of c.traits || []) {
      upsert(tr.apiName, tr.name, [
        { minUnits: Math.max(1, tr.numUnits), style: Math.max(1, tr.style || 1) },
      ]);
    }
  }

  let hasStyle2 = false;
  let hasStyle6 = false;
  const byApiLower = new Map<string, UnifiedTraitEntry>();
  for (const entry of byApi.values()) {
    entry.effects.sort((a, b) => a.minUnits - b.minUnits || a.style - b.style);
    byApiLower.set(entry.apiName.toLowerCase(), entry);
    for (const eff of entry.effects) {
      if (eff.style === 2) hasStyle2 = true;
      if (eff.style >= 6) hasStyle6 = true;
    }
  }

  return {
    byApi,
    byApiLower,
    entries: [...byApi.values()],
    usesSet19FiveStyleScale: hasStyle2 || !hasStyle6,
  };
}

function inferStyleFromCount(entry: UnifiedTraitEntry, count: number): number {
  if (!entry.effects.length) {
    return count >= 6 ? 4 : count >= 4 ? 2 : 1;
  }
  let matchedStyle = 0;
  for (const eff of entry.effects) {
    if (count >= eff.minUnits) {
      matchedStyle = Math.max(matchedStyle, eff.style);
    }
  }
  return matchedStyle;
}

function inferMinUnitsFromStyle(entry: UnifiedTraitEntry, style: number): number {
  if (!entry.effects.length) {
    return style >= 4 ? 6 : style >= 2 ? 4 : 2;
  }
  let bestUnits = entry.effects[0].minUnits;
  for (const eff of entry.effects) {
    if (eff.style <= style && eff.minUnits >= bestUnits) {
      bestUnits = eff.minUnits;
    }
  }
  const exact = entry.effects.find((e) => e.style === style);
  return exact ? exact.minUnits : Math.max(1, bestUnits);
}

/**
 * Merges OCR text-matched traits (left sidebar) + CV 2D icon-matched `detectedTraits`
 * so collapsed icon-only trait badges during active combat are 100% captured.
 */
export function mergeDetectedTraits(params: {
  boxes: OcrTextBox[];
  detectedTraits?: CvDetectedTrait[];
  traitsCatalog?: TraitMeta[];
  traitStats?: VerifiedTraitStat[];
  comps?: MetaComp[];
}): Array<{ apiName: string; name: string; numUnits: number; style: number }> {
  const { boxes, detectedTraits = [], traitsCatalog, traitStats, comps } = params;
  const catalog = buildTraitCatalogMap({ traitsCatalog, traitStats, comps });
  const merged = new Map<
    string,
    { apiName: string; name: string; numUnits: number; style: number; hasExplicitCount: boolean }
  >();

  const leftBoxes = boxes.filter((b) => b.x < 0.20 && b.y >= 0.15 && b.y <= 0.79);

  // Extract standalone numeric / fraction boxes on the left sidebar (e.g. "6", "4/6")
  const numericRowBoxes: Array<{ y: number; x: number; count: number; isFraction: boolean; used: boolean }> = [];
  for (const b of leftBoxes) {
    const raw = (b.text || '').trim();
    const frac = raw.match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/);
    if (frac) {
      numericRowBoxes.push({
        y: b.y,
        x: b.x,
        count: Number(frac[1]),
        isFraction: true,
        used: false,
      });
      continue;
    }
    if (/^\d{1,2}$/.test(raw)) {
      const val = Number(raw);
      if (val >= 1 && val <= 26) {
        numericRowBoxes.push({ y: b.y, x: b.x, count: val, isFraction: false, used: false });
      }
    }
  }

  // 1. Ingest CV 2D icon-matched traits first (works even when sidebar text is collapsed!)
  for (const dt of detectedTraits) {
    if (!dt || !dt.apiName || (dt.style ?? 0) < 1) continue;
    const entry =
      catalog.byApi.get(dt.apiName) || catalog.byApiLower.get(dt.apiName.toLowerCase());
    const apiName = entry?.apiName || dt.apiName;
    const displayName = entry?.name || dt.apiName.replace(/^DA_|19$|_UniqueTrait$/g, '');

    let numUnits: number;
    let style = Math.max(1, Math.round(dt.style));
    let hasExplicitCount = false;

    if (typeof dt.count === 'number' && dt.count >= 1) {
      numUnits = Math.round(dt.count);
      hasExplicitCount = true;
      if (entry && entry.effects.length > 0) {
        const calcStyle = inferStyleFromCount(entry, numUnits);
        if (calcStyle >= 1) style = Math.max(style, calcStyle);
      }
    } else if (entry) {
      numUnits = inferMinUnitsFromStyle(entry, style);
    } else {
      numUnits = style >= 4 ? 6 : style >= 2 ? 4 : 2;
    }

    const prev = merged.get(apiName);
    if (!prev || style > prev.style || numUnits > prev.numUnits) {
      merged.set(apiName, { apiName, name: displayName, numUnits, style, hasExplicitCount });
    }
  }

  // 2. Ingest OCR text-matched traits from left sidebar & pair adjacent count boxes
  for (const b of leftBoxes) {
    const raw = (b.text || '').trim();
    if (!raw || /^\d{1,2}(?:\s*\/\s*\d{1,2})?$/.test(raw)) continue;
    const normFull = normalizeTextVi(raw);
    if (normFull.length < 2 || isOverlayEcho(normFull)) continue;

    let explicitCount: number | null = null;
    let wasExplicitFraction = false;
    let textPart = normFull;

    const leadFrac = normFull.match(/^(\d{1,2})\s*\/\s*\d{1,2}\s+(.+)$/);
    const leadNum = !leadFrac ? normFull.match(/^(\d{1,2})\s+(.+)$/) : null;
    const trailFrac =
      !leadFrac && !leadNum ? normFull.match(/^(.+?)\s+(\d{1,2})\s*\/\s*\d{1,2}$/) : null;
    const trailNum =
      !leadFrac && !leadNum && !trailFrac ? normFull.match(/^(.+?)\s+(\d{1,2})$/) : null;

    if (leadFrac) {
      explicitCount = Number(leadFrac[1]);
      wasExplicitFraction = true;
      textPart = leadFrac[2];
    } else if (leadNum && !textPart.startsWith('8-bit') && !textPart.startsWith('8 bit')) {
      explicitCount = Number(leadNum[1]);
      textPart = leadNum[2];
    } else if (trailFrac) {
      explicitCount = Number(trailFrac[2]);
      wasExplicitFraction = true;
      textPart = trailFrac[1];
    } else if (trailNum) {
      explicitCount = Number(trailNum[2]);
      textPart = trailNum[1];
    }

    const cleaned = stripPunct(textPart);
    const cleanedCompact = compactAlnum(cleaned);
    if (cleanedCompact.length < 2) continue;

    // Pair with standalone numeric OCR box on the same horizontal row if no inline number
    if (explicitCount === null) {
      let bestNumBox: (typeof numericRowBoxes)[number] | null = null;
      let bestDy = 0.033;
      for (const nb of numericRowBoxes) {
        if (nb.used) continue;
        const dy = Math.abs(nb.y - b.y);
        if (dy < bestDy && nb.x <= b.x + 0.08) {
          bestDy = dy;
          bestNumBox = nb;
        }
      }
      if (bestNumBox) {
        explicitCount = bestNumBox.count;
        wasExplicitFraction = bestNumBox.isFraction;
        bestNumBox.used = true;
      }
    }

    // Find best matching trait in catalog
    let bestEntry: UnifiedTraitEntry | null = null;
    let bestMatchSim = 0;

    for (const entry of catalog.entries) {
      let sim = 0;
      if (cleaned === entry.normName || cleanedCompact === entry.compactName) {
        sim = 1.0;
      } else if (entry.normName.length >= 4 && cleaned.includes(entry.normName)) {
        sim = 0.92;
      } else if (entry.compactName.length >= 4) {
        sim = bigramDice(cleanedCompact, entry.compactName);
      }
      if (sim > bestMatchSim) {
        bestMatchSim = sim;
        bestEntry = entry;
      }
    }

    if (!bestEntry || bestMatchSim < 0.74) continue;

    const minReq = bestEntry.effects[0]?.minUnits ?? 1;
    // If OCR saw an inactive fraction like "1/2 Vệ Sĩ" and CV didn't see an active badge, skip inactive trait
    if (
      explicitCount !== null &&
      wasExplicitFraction &&
      explicitCount < minReq &&
      !merged.has(bestEntry.apiName)
    ) {
      continue;
    }

    const numUnits =
      explicitCount !== null ? Math.max(1, explicitCount) : Math.max(1, minReq);
    let style = inferStyleFromCount(bestEntry, numUnits);
    if (style < 1) {
      if (wasExplicitFraction && explicitCount !== null && explicitCount < minReq) {
        continue;
      }
      style = bestEntry.effects[0]?.style ?? 1;
    }

    const prev = merged.get(bestEntry.apiName);
    if (!prev) {
      merged.set(bestEntry.apiName, {
        apiName: bestEntry.apiName,
        name: bestEntry.name,
        numUnits,
        style,
        hasExplicitCount: explicitCount !== null,
      });
    } else {
      const nextUnits =
        explicitCount !== null
          ? prev.hasExplicitCount
            ? Math.max(prev.numUnits, numUnits)
            : numUnits
          : prev.numUnits;
      const calcStyle = inferStyleFromCount(bestEntry, nextUnits);
      merged.set(bestEntry.apiName, {
        apiName: bestEntry.apiName,
        name: bestEntry.name,
        numUnits: nextUnits,
        style: Math.max(prev.style, style, calcStyle),
        hasExplicitCount: prev.hasExplicitCount || explicitCount !== null,
      });
    }
  }

  return [...merged.values()]
    .map(({ apiName, name, numUnits, style }) => ({ apiName, name, numUnits, style }))
    .sort((a, b) => b.style - a.style || b.numUnits - a.numUnits || a.name.localeCompare(b.name));
}

function normalizeUnitObservations(
  units: CvUnitObservation[] | undefined
): Array<{ star: number; itemCount: number; itemApis: string[] }> {
  if (!Array.isArray(units)) return [];
  return units.map((u) => {
    const star = clamp(Math.round(Number(u?.star || 1)), 1, 4);
    const itemApis = Array.isArray(u?.itemApis) ? u.itemApis.filter(Boolean).slice(0, 3) : [];
    const itemCount = clamp(
      Math.max(itemApis.length, Math.round(Number(u?.itemCount || 0))),
      0,
      3
    );
    return { star, itemCount, itemApis };
  });
}

function extractEmblemTraitPrefix(itemApi: string): string | null {
  const m = itemApi.match(/^(.+?)_Emblem$/i);
  if (!m) return null;
  return m[1].toLowerCase();
}

/**
 * Scores all `snapshot.comps` (`MetaComp[]`) against `(activeTraits + friendlyItemApis + unitCount + 3★ presence + level)`
 * to infer the player's closest Meta Comp archetype, expected carry cost, and empirical Meta strength.
 */
export function inferClosestMetaComp(params: {
  comps: MetaComp[];
  activeTraits: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  friendlyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  level?: number | null;
  stage?: string | null;
}): InferredCompMatch | null {
  const { comps, activeTraits, friendlyUnits, level } = params;
  if (!comps || comps.length === 0) return null;

  const friendlyItemApis = friendlyUnits.flatMap((u) => u.itemApis || []);
  if (activeTraits.length === 0 && friendlyItemApis.length === 0) {
    return null;
  }

  const threeStarCount = friendlyUnits.filter((u) => u.star >= 3).length;
  const boardLevel = level ?? (friendlyUnits.length > 0 ? friendlyUnits.length : null);

  let bestMatch: InferredCompMatch | null = null;

  for (const comp of comps) {
    let score = 0;

    const compTraitByApi = new Map<string, { numUnits: number; style: number }>();
    const compTraitByNorm = new Map<string, { apiName: string; numUnits: number; style: number }>();
    let coreTraitDemand = 0;
    let matchedCoreTraitUnits = 0;

    for (const ct of comp.traits || []) {
      compTraitByApi.set(ct.apiName, { numUnits: ct.numUnits, style: ct.style });
      compTraitByNorm.set(stripPunct(normalizeTextVi(ct.name)), {
        apiName: ct.apiName,
        numUnits: ct.numUnits,
        style: ct.style,
      });
      const isCore = ct.numUnits >= 3 || ct.style >= 2 || comp.id.startsWith(ct.apiName);
      if (isCore) coreTraitDemand += Math.max(2, ct.numUnits);
    }

    for (const at of activeTraits) {
      const normAt = stripPunct(normalizeTextVi(at.name));
      const ct = compTraitByApi.get(at.apiName) || compTraitByNorm.get(normAt);
      if (ct) {
        const isPrimaryCompTrait =
          comp.id.toLowerCase().startsWith(at.apiName.toLowerCase()) ||
          ct.numUnits >= 4 ||
          ct.style >= 3;
        const unitRatio = clamp(at.numUnits / Math.max(1, ct.numUnits), 0.35, 1.25);
        const weight = isPrimaryCompTrait ? 3.4 : 1.45;
        score += weight * unitRatio + (at.style >= 2 ? 0.65 : 0.25);
        if (isPrimaryCompTrait || ct.numUnits >= 3 || ct.style >= 2) {
          matchedCoreTraitUnits += Math.min(ct.numUnits, at.numUnits);
        }
      } else if (at.numUnits >= 4 || at.style >= 2) {
        // Strong off-archetype vertical active on player's board penalizes unrelated comps
        score -= 1.15;
      }
    }

    // Build BIS & Alt item sets for this comp
    const bisItemApis = new Set<string>();
    const altItemApis = new Set<string>();
    const carryCosts: number[] = [];
    let weightedCostSum = 0;
    let weightSum = 0;

    for (const cu of comp.units || []) {
      const freq = Math.max(0.2, cu.frequency || 0.8);
      weightedCostSum += cu.cost * freq;
      weightSum += freq;
      if (cu.isCarry) carryCosts.push(cu.cost);

      for (const bis of cu.bisItems || []) {
        if (cu.isCarry || cu.isMainTank) bisItemApis.add(bis.apiName);
        else altItemApis.add(bis.apiName);
      }
      for (const alt of cu.altItems || []) {
        altItemApis.add(alt.apiName);
      }
    }

    // Score item & emblem alignment
    for (const fu of friendlyUnits) {
      const unitMult = fu.star >= 2 || fu.itemCount >= 2 ? 1.25 : 1.0;
      for (const itApi of fu.itemApis) {
        if (bisItemApis.has(itApi)) {
          score += 1.15 * unitMult;
        } else if (altItemApis.has(itApi)) {
          score += 0.5 * unitMult;
        }
        const embPrefix = extractEmblemTraitPrefix(itApi);
        if (embPrefix) {
          const matchesCompTrait = (comp.traits || []).some(
            (t) => t.apiName.toLowerCase() === embPrefix
          );
          if (matchesCompTrait) score += 2.2;
        }
      }
    }

    // Score playstyle / 3★ / level coherence
    const isSlowRoll =
      comp.playstyle.startsWith('Slow Roll') ||
      (comp.units || []).some((u) => u.prioritizeThreeStar);
    if (threeStarCount >= 1 && isSlowRoll) {
      score += 1.35 * Math.min(2, threeStarCount);
    } else if (
      threeStarCount === 0 &&
      !isSlowRoll &&
      boardLevel !== null &&
      boardLevel >= 8
    ) {
      score += 0.85;
    }

    // Empirical Bayesian strength tie-breaker
    const bayes = comp.bayesianScore || comp.avgPlacement || 4.5;
    score += clamp(4.5 - bayes, -0.5, 1.2) * 0.32;

    if (score >= 1.25 && (!bestMatch || score > bestMatch.matchScore)) {
      const expectedAvgCost = weightSum > 0 ? weightedCostSum / weightSum : 2.8;
      const expectedCarryCost =
        carryCosts.length > 0
          ? carryCosts.reduce((s, c) => s + c, 0) / carryCosts.length
          : Math.max(2.0, expectedAvgCost + 0.8);
      const traitCoherence =
        coreTraitDemand > 0
          ? clamp(matchedCoreTraitUnits / coreTraitDemand, 0.15, 1.0)
          : clamp(score / 6.5, 0.2, 0.9);
      const sizeCoherence =
        friendlyUnits.length > 0
          ? clamp(friendlyUnits.length / Math.max(5, comp.avgLevel || 8), 0.35, 1.0)
          : 0.65;

      bestMatch = {
        comp,
        matchScore: Number(score.toFixed(3)),
        coherenceRatio: Number(clamp(traitCoherence * 0.7 + sizeCoherence * 0.3, 0.15, 1.0).toFixed(3)),
        expectedCarryCost: Number(expectedCarryCost.toFixed(2)),
        expectedAvgCost: Number(expectedAvgCost.toFixed(2)),
        bisItemApis,
        altItemApis,
      };
    }
  }

  return bestMatch;
}

function estimateEffectiveLevel(
  explicitLevel: number | null | undefined,
  stageTuple: ParsedStageTuple | null,
  unitCount: number
): number {
  if (typeof explicitLevel === 'number' && explicitLevel >= 1 && explicitLevel <= 11) {
    return explicitLevel;
  }
  const stageExpected = !stageTuple
    ? 7
    : stageTuple.major <= 1
      ? 3
      : stageTuple.major === 2
        ? stageTuple.round <= 3
          ? 4
          : 5
        : stageTuple.major === 3
          ? stageTuple.round <= 3
            ? 6
            : 7
          : stageTuple.major === 4
            ? stageTuple.round <= 1
              ? 7
              : 8
            : 9;
  if (unitCount > 0) {
    return clamp(Math.round(unitCount * 0.65 + stageExpected * 0.35), 3, 10);
  }
  return stageExpected;
}

function stageExpectedUnitCosts(effLevel: number): { carryCost: number; supportCost: number } {
  if (effLevel <= 4) return { carryCost: 1.85, supportCost: 1.35 };
  if (effLevel === 5) return { carryCost: 2.30, supportCost: 1.65 };
  if (effLevel === 6) return { carryCost: 2.75, supportCost: 1.95 };
  if (effLevel === 7) return { carryCost: 3.30, supportCost: 2.25 };
  if (effLevel === 8) return { carryCost: 3.90, supportCost: 2.60 };
  return { carryCost: 4.45, supportCost: 3.05 };
}

function scoreSideUnitsAndItems(params: {
  units: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  effectiveLevel: number;
  inferredComp: InferredCompMatch | null;
  combatModel?: CombatModelWeights | null;
  itemStatsByApi: Map<string, VerifiedItemStat>;
  itemsCatalogByApi: Map<string, ItemMeta>;
}): { unitsPower: number; itemsPower: number } {
  const {
    units,
    effectiveLevel,
    inferredComp,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  } = params;
  if (units.length === 0) return { unitsPower: 0, itemsPower: 0 };

  const baseCosts = stageExpectedUnitCosts(effectiveLevel);
  const compPlaystyle = inferredComp?.comp.playstyle || null;

  // Rank units by carry likelihood (items equipped first, then star level) without mutating input order
  const rankedIndices = units
    .map((u, idx) => ({
      idx,
      priority: u.itemCount * 3.0 + u.itemApis.length * 0.5 + u.star * 1.4,
    }))
    .sort((a, b) => b.priority - a.priority);

  const roleRankByIdx = new Map<number, number>();
  rankedIndices.forEach((r, rank) => roleRankByIdx.set(r.idx, rank));

  let unitsPower = 0;
  let itemsPower = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const roleRank = roleRankByIdx.get(i) ?? i;
    const isPrimaryCarryOrTank =
      roleRank < 2 && (u.itemCount >= 2 || u.star >= 3 || (units.length <= 3 && u.star >= 2));
    const isSecondaryCore = !isPrimaryCarryOrTank && (u.itemCount >= 1 || u.star >= 2);

    let expectedCost: number;
    if (isPrimaryCarryOrTank) {
      expectedCost = inferredComp
        ? baseCosts.carryCost + clamp((inferredComp.expectedCarryCost - baseCosts.carryCost) * 0.15, -0.3, 0.3)
        : baseCosts.carryCost;
    } else if (isSecondaryCore) {
      const midBase = (baseCosts.carryCost + baseCosts.supportCost) * 0.5;
      expectedCost = inferredComp
        ? midBase + clamp((inferredComp.expectedAvgCost - midBase) * 0.1, -0.2, 0.2)
        : midBase;
    } else {
      // Unitemized 1★ trait bot has distinctly lower board weight than itemized carries
      expectedCost = baseCosts.supportCost * (u.star === 1 && u.itemCount === 0 ? 0.86 : 1.0);
    }

    // Star multiplier: strictly monotonic 1★ < 2★ < 3★
    // Reroll 3★ carries in Slow Roll comps scale sharply in real TFT even at 1-3 gold base cost
    let starMult = u.star >= 3 ? 3.35 : u.star === 2 ? 1.88 : 1.0;
    if (u.star >= 3 && compPlaystyle?.startsWith('Slow Roll')) {
      expectedCost = Math.max(expectedCost, 2.75);
      starMult = 3.55;
    }

    unitsPower += expectedCost * starMult * 0.44;

    // Score equipped items (exact CV-identified itemApis + fallback generic slots)
    const matchedApis = u.itemApis;
    const unmatchedSlots = Math.max(0, u.itemCount - matchedApis.length);
    const totalItemsOnUnit = matchedApis.length + unmatchedSlots;

    if (totalItemsOnUnit > 0) {
      let rawUnitItemScore = 0;

      for (const api of matchedApis) {
        const apiLower = api.toLowerCase();
        const catMeta = itemsCatalogByApi.get(api);
        const statMeta = itemStatsByApi.get(api);

        const isComponent = apiLower.includes('component_');
        const isRadiant = Boolean(catMeta?.isRadiant || apiLower.includes('radiant'));
        const isArtifact = Boolean(
          catMeta?.isArtifact ||
            apiLower.includes('artifact') ||
            apiLower.includes('uniqueitem') ||
            apiLower.includes('heavenly')
        );
        const isEmblem = Boolean(catMeta?.isEmblem || apiLower.includes('emblem'));

        let itemBase = 0.72;
        if (isComponent) itemBase = 0.32;
        else if (isRadiant) itemBase = 1.12;
        else if (isArtifact) itemBase = 0.94;
        else if (isEmblem) itemBase = 0.84;

        // Empirical combatModel + itemStats placement value
        const modelDelta = combatModel?.itemDelta?.[api];
        const statDelta = statMeta ? 4.5 - statMeta.avgPlacement : undefined;
        let empDelta = 0;
        if (modelDelta !== undefined && statDelta !== undefined) {
          empDelta = modelDelta * 0.65 + statDelta * 0.35;
        } else if (modelDelta !== undefined) {
          empDelta = modelDelta;
        } else if (statDelta !== undefined) {
          empDelta = statDelta;
        }

        const empBonus = isComponent
          ? clamp(empDelta * 0.15, -0.06, 0.10)
          : clamp(empDelta * 0.52, -0.20, 0.56);

        // BIS Synergy bonus when item matches inferred Meta Comp's carry/tank BIS
        let bisBonus = 0;
        if (!isComponent && inferredComp) {
          if (inferredComp.bisItemApis.has(api)) {
            bisBonus = 0.26;
          } else if (inferredComp.altItemApis.has(api)) {
            bisBonus = 0.10;
          }
        }

        rawUnitItemScore += Math.max(0.24, itemBase + empBonus + bisBonus);
      }

      // Fallback score for item slots detected by CV brightness without exact template ID
      rawUnitItemScore += unmatchedSlots * 0.64;

      // Multiplicative TFT carry scaling: items on 2★/3★ carries and 3-item stacks multiply combat output!
      const starItemMult = u.star >= 3 ? 1.52 : u.star === 2 ? 1.25 : 1.0;
      const stackMult =
        totalItemsOnUnit >= 3 ? 1.18 : totalItemsOnUnit === 2 ? 1.08 : 1.0;

      itemsPower += rawUnitItemScore * starItemMult * stackMult;
    }
  }

  return {
    unitsPower: Number(unitsPower.toFixed(3)),
    itemsPower: Number(itemsPower.toFixed(3)),
  };
}

function resolveMonotonicTraitPower(params: {
  trait: { apiName: string; name: string; numUnits: number; style: number };
  catalogEntry?: UnifiedTraitEntry;
  usesSet19FiveStyleScale: boolean;
  combatModel?: CombatModelWeights | null;
  traitStatsByKey: Map<string, VerifiedTraitStat>;
}): number {
  const { trait, catalogEntry, usesSet19FiveStyleScale, combatModel, traitStatsByKey } = params;
  if (!trait.style || trait.style < 1) return 0;

  const isSingleUnique =
    catalogEntry?.effects.length === 1 && trait.style === 3 && trait.numUnits === 1;

  const baseForStyle = (s: number): number => {
    if (isSingleUnique && s === 3) return 1.05;
    if (usesSet19FiveStyleScale) {
      // Set 19 styles: 1=Bronze, 2=Silver, 3=Unique/Mid-Gold, 4=Gold, 5=Prismatic
      if (s >= 5) return 2.55;
      if (s === 4) return 1.68;
      if (s === 3) return 1.22;
      if (s === 2) return 0.94;
      return 0.46;
    }
    // Legacy 6-level styles: 1=Bronze, 3=Silver, 4=Unique, 5=Gold, 6=Prismatic
    if (s >= 6) return 2.55;
    if (s === 5) return 1.68;
    if (s === 4) return 1.22;
    if (s >= 2) return 0.94;
    return 0.46;
  };

  const lookupEmpAdj = (s: number): number => {
    const kApi = `${trait.apiName}:${s}`;
    const kName = `${trait.name}:${s}`;
    let raw =
      combatModel?.traitStyleDelta?.[kApi] ?? combatModel?.traitStyleDelta?.[kName];
    if (raw === undefined) {
      const ts = traitStatsByKey.get(kApi) || traitStatsByKey.get(kName);
      if (ts) raw = 4.5 - ts.avgPlacement;
    }
    return raw !== undefined ? clamp(raw * 0.26, -0.12, 0.52) : 0;
  };

  // Guarantee strict monotonicity across all lower breakpoint styles of the same trait
  const stylesToCheck: number[] = [];
  if (catalogEntry && catalogEntry.effects.length > 0) {
    for (const eff of catalogEntry.effects) {
      if (eff.style >= 1 && eff.style <= trait.style && !stylesToCheck.includes(eff.style)) {
        stylesToCheck.push(eff.style);
      }
    }
  }
  if (!stylesToCheck.includes(trait.style)) {
    stylesToCheck.push(trait.style);
  }
  stylesToCheck.sort((a, b) => a - b);

  let prevScore = 0;
  for (const s of stylesToCheck) {
    const candidate = baseForStyle(s) + lookupEmpAdj(s) + Math.min(0.18, trait.numUnits * 0.02);
    prevScore = Math.max(prevScore + 0.24, candidate);
  }

  return prevScore;
}

function estimateEnemyTraitsMetaBaseline(params: {
  enemyUnits: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  effectiveEnemyLevel: number;
  combatModel?: CombatModelWeights | null;
  catalogByApiLower: Map<string, UnifiedTraitEntry>;
}): number {
  const { enemyUnits, combatModel, catalogByApiLower } = params;
  const n = enemyUnits.length;
  if (n <= 1) return 0;

  // Continuous board-size expected trait baseline (strictly independent of friendly traits!)
  const sizeBaseline =
    n === 2
      ? 0.36
      : n === 3
        ? 0.58
        : n === 4
          ? 0.88
          : n === 5
            ? 1.18
            : n === 6
              ? 1.48
              : n === 7
                ? 1.82
                : 2.15 + Math.min(2, n - 8) * 0.30;

  // Spot Emblem items on enemy units -> enemy likely unlocked vertical Gold breakpoint
  let emblemBonus = 0;
  for (const eu of enemyUnits) {
    for (const itApi of eu.itemApis) {
      const prefix = extractEmblemTraitPrefix(itApi);
      if (prefix) {
        const matchedEntry = catalogByApiLower.get(prefix);
        const goldKey = matchedEntry ? `${matchedEntry.apiName}:4` : '';
        const emp = goldKey ? combatModel?.traitStyleDelta?.[goldKey] ?? 0 : 0;
        emblemBonus += 0.52 + clamp(emp * 0.18, 0, 0.32);
      }
    }
  }

  return Number((sizeBaseline + emblemBonus).toFixed(3));
}

interface IndexedExplorerBoard {
  placement: number;
  level: number;
  unitCount: number;
  starSum: number;
  threeStarCount: number;
  itemCount: number;
  itemIdxs: number[];
  traitPairs: Array<[number, number]>; // [traitIdx, style]
}

interface IndexedExplorerCache {
  itemIdxByApi: Map<string, number>;
  traitIdxByApi: Map<string, number>;
  levelMeanPlacement: Map<number, number>;
  boardsByLevel: Map<number, IndexedExplorerBoard[]>;
}

const explorerCacheMap = new WeakMap<ExplorerDataset, IndexedExplorerCache>();

function getIndexedExplorer(dataset: ExplorerDataset): IndexedExplorerCache {
  const cached = explorerCacheMap.get(dataset);
  if (cached) return cached;

  const itemIdxByApi = new Map<string, number>();
  (dataset.items || []).forEach((api, idx) => itemIdxByApi.set(api, idx));
  const traitIdxByApi = new Map<string, number>();
  (dataset.traits || []).forEach((api, idx) => traitIdxByApi.set(api, idx));

  const boardsByLevel = new Map<number, IndexedExplorerBoard[]>();
  const levelSums = new Map<number, { sum: number; n: number }>();

  for (const row of dataset.boards || []) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [placement, level, uArr, tArr] = row;
    const unitCount = uArr.length;
    let starSum = 0;
    let threeStarCount = 0;
    let itemCount = 0;
    const itemIdxs: number[] = [];

    for (const u of uArr) {
      const st = u[1] || 1;
      starSum += st;
      if (st >= 3) threeStarCount++;
      for (let k = 2; k < u.length; k++) {
        itemCount++;
        itemIdxs.push(u[k]);
      }
    }

    const traitPairs: Array<[number, number]> = (tArr || []).map((t) => [t[0], t[2] || 1]);
    const rec: IndexedExplorerBoard = {
      placement,
      level,
      unitCount,
      starSum,
      threeStarCount,
      itemCount,
      itemIdxs,
      traitPairs,
    };

    const bucket = boardsByLevel.get(level) || [];
    bucket.push(rec);
    boardsByLevel.set(level, bucket);

    const ls = levelSums.get(level) || { sum: 0, n: 0 };
    ls.sum += placement;
    ls.n++;
    levelSums.set(level, ls);
  }

  const levelMeanPlacement = new Map<number, number>();
  for (const [lv, st] of levelSums.entries()) {
    levelMeanPlacement.set(lv, st.n > 0 ? st.sum / st.n : 4.5);
  }

  const built: IndexedExplorerCache = {
    itemIdxByApi,
    traitIdxByApi,
    levelMeanPlacement,
    boardsByLevel,
  };
  explorerCacheMap.set(dataset, built);
  return built;
}

/**
 * Smooth kernel K-Nearest Real Boards calibration against `explorer_boards.json`
 * (with seamless zero-offset fallback when dataset is absent or sparse).
 */
function computeExplorerKnnOffset(params: {
  dataset: ExplorerDataset | null | undefined;
  effectiveLevel: number;
  units: Array<{ star: number; itemCount: number; itemApis: string[] }>;
  activeTraits?: Array<{ apiName: string; style: number }>;
}): number {
  const { dataset, effectiveLevel, units, activeTraits = [] } = params;
  if (!dataset || !dataset.boards || dataset.boards.length < 40 || units.length === 0) {
    return 0;
  }

  const idx = getIndexedExplorer(dataset);
  const candidates: IndexedExplorerBoard[] = [];
  for (const lv of [effectiveLevel, effectiveLevel - 1, effectiveLevel + 1]) {
    const b = idx.boardsByLevel.get(lv);
    if (b) candidates.push(...b);
  }
  if (candidates.length < 15) return 0;

  const targetUnits = units.length;
  const targetStars = units.reduce((s, u) => s + u.star, 0);
  const targetThreeStars = units.filter((u) => u.star >= 3).length;
  const targetItems = units.reduce((s, u) => s + Math.max(u.itemCount, u.itemApis.length), 0);

  const targetItemIdxs = new Set<number>();
  for (const u of units) {
    for (const api of u.itemApis) {
      const iIdx = idx.itemIdxByApi.get(api);
      if (iIdx !== undefined) targetItemIdxs.add(iIdx);
    }
  }

  const targetTraitStyleByIdx = new Map<number, number>();
  for (const tr of activeTraits) {
    const tIdx = idx.traitIdxByApi.get(tr.apiName);
    if (tIdx !== undefined) targetTraitStyleByIdx.set(tIdx, tr.style);
  }

  let weightSum = 0;
  let weightedPlaceSum = 0;

  // Smooth Gaussian kernel across candidate boards ensures zero discrete step inversions!
  const limit = Math.min(candidates.length, 2500);
  const stride = Math.max(1, Math.floor(candidates.length / limit));

  for (let i = 0; i < candidates.length; i += stride) {
    const c = candidates[i];
    const dUnits = Math.abs(c.unitCount - targetUnits);
    if (dUnits > 3) continue;

    const dStars = Math.abs(c.starSum - targetStars) * 0.55;
    const d3Star = Math.abs(c.threeStarCount - targetThreeStars) * 0.8;
    const dItems = Math.abs(c.itemCount - targetItems) * 0.45;

    let traitBonus = 0;
    if (targetTraitStyleByIdx.size > 0) {
      for (const [tIdx, style] of c.traitPairs) {
        const myStyle = targetTraitStyleByIdx.get(tIdx);
        if (myStyle !== undefined) {
          traitBonus += 0.65 - Math.min(0.45, Math.abs(style - myStyle) * 0.15);
        }
      }
    }

    let itemBonus = 0;
    if (targetItemIdxs.size > 0) {
      for (const itIdx of c.itemIdxs) {
        if (targetItemIdxs.has(itIdx)) itemBonus += 0.35;
      }
    }

    const dist = Math.max(0.15, dUnits * 0.9 + dStars + d3Star + dItems - traitBonus - itemBonus);
    const w = Math.exp(-dist * 0.85);
    weightSum += w;
    weightedPlaceSum += w * c.placement;
  }

  if (weightSum <= 1e-6) return 0;
  const estPlace = weightedPlaceSum / weightSum;
  const baselinePlace = idx.levelMeanPlacement.get(effectiveLevel) ?? 4.5;
  return clamp((baselinePlace - estPlace) * 0.22, -0.55, 0.55);
}

/**
 * Multi-Signal Live Combat & Board Evaluator.
 * Combines Stage/Level expected costs, unit counts & star scaling, exact CV-identified items + BIS comp synergy +
 * multiplicative carry star/stack scaling, merged OCR+CV active trait breakpoints, Meta Comp archetype coherence,
 * and optional K-Nearest Real Boards calibration.
 */
export function evaluateLiveCombat(params: {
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
}): LiveCombatEvaluation {
  const {
    boxes,
    comps = [],
    traitsCatalog = [],
    itemsCatalog = [],
    itemStats = [],
    traitStats = [],
    combatModel = null,
    explorerDataset = null,
    fallbackTraits = [],
    fallbackStage = null,
    fallbackLevel = null,
  } = params;

  const parsed = parseStageAndLevelFromOcr(boxes);
  const stage = parsed.stage ?? fallbackStage;
  const level = parsed.level ?? fallbackLevel;
  const stageTuple = parseStageTuple(stage);

  const friendlyNorm = normalizeUnitObservations(params.friendlyUnits);
  const enemyNorm = normalizeUnitObservations(params.enemyUnits);

  let activeTraits = mergeDetectedTraits({
    boxes,
    detectedTraits: params.detectedTraits,
    traitsCatalog,
    traitStats,
    comps,
  });
  if (activeTraits.length === 0 && fallbackTraits.length > 0) {
    activeTraits = [...fallbackTraits];
  }

  const inferredComp = inferClosestMetaComp({
    comps,
    activeTraits,
    friendlyUnits: friendlyNorm,
    level,
    stage,
  });

  const itemStatsByApi = new Map<string, VerifiedItemStat>();
  for (const is of itemStats) itemStatsByApi.set(is.apiName, is);
  const itemsCatalogByApi = new Map<string, ItemMeta>();
  for (const im of itemsCatalog) itemsCatalogByApi.set(im.apiName, im);

  const traitCatalogMap = buildTraitCatalogMap({ traitsCatalog, traitStats, comps });
  const traitStatsByKey = new Map<string, VerifiedTraitStat>();
  for (const ts of traitStats) {
    traitStatsByKey.set(`${ts.apiName}:${ts.style}`, ts);
    traitStatsByKey.set(`${ts.name}:${ts.style}`, ts);
  }

  const myEffLevel = estimateEffectiveLevel(level, stageTuple, friendlyNorm.length);
  const enemyEffLevel = estimateEffectiveLevel(null, stageTuple, enemyNorm.length);
  // Keep symmetrical effective level baseline when both boards have identical unit count and no explicit asymmetric level
  const effectiveEnemyLv =
    level === null && friendlyNorm.length === enemyNorm.length ? myEffLevel : enemyEffLevel;

  const myUnitItem = scoreSideUnitsAndItems({
    units: friendlyNorm,
    effectiveLevel: myEffLevel,
    inferredComp,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  });

  const enemyUnitItem = scoreSideUnitsAndItems({
    units: enemyNorm,
    effectiveLevel: effectiveEnemyLv,
    inferredComp: null,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  });

  // Friendly active traits + Meta Comp archetype coherence
  let myTraitsRaw = 0;
  for (const tr of activeTraits) {
    const catEntry =
      traitCatalogMap.byApi.get(tr.apiName) ||
      traitCatalogMap.byApiLower.get(tr.apiName.toLowerCase());
    myTraitsRaw += resolveMonotonicTraitPower({
      trait: tr,
      catalogEntry: catEntry,
      usesSet19FiveStyleScale: traitCatalogMap.usesSet19FiveStyleScale,
      combatModel,
      traitStatsByKey,
    });
  }

  if (inferredComp) {
    const bayes = inferredComp.comp.bayesianScore || inferredComp.comp.avgPlacement || 4.5;
    const compStrengthEdge = clamp(4.5 - bayes, -0.35, 1.25);
    const coherenceBonus = inferredComp.coherenceRatio * (0.28 + compStrengthEdge * 0.46);
    myTraitsRaw += Math.max(0.05, coherenceBonus);
  }

  const enemyTraitsRaw = estimateEnemyTraitsMetaBaseline({
    enemyUnits: enemyNorm,
    effectiveEnemyLevel: effectiveEnemyLv,
    combatModel,
    catalogByApiLower: traitCatalogMap.byApiLower,
  });

  // Optional K-Nearest Real Boards calibration
  const myKnnAdj = computeExplorerKnnOffset({
    dataset: explorerDataset,
    effectiveLevel: myEffLevel,
    units: friendlyNorm,
    activeTraits,
  });
  const enemyKnnAdj = computeExplorerKnnOffset({
    dataset: explorerDataset,
    effectiveLevel: effectiveEnemyLv,
    units: enemyNorm,
  });

  const myTraitsMetaPower = Number(Math.max(0, myTraitsRaw + myKnnAdj).toFixed(2));
  const enemyTraitsMetaPower = Number(
    Math.max(0, enemyTraitsRaw + (enemyNorm.length > 0 ? enemyKnnAdj : 0)).toFixed(2)
  );
  const myUnitsPower = Number(myUnitItem.unitsPower.toFixed(2));
  const enemyUnitsPower = Number(enemyUnitItem.unitsPower.toFixed(2));
  const myItemsPower = Number(myUnitItem.itemsPower.toFixed(2));
  const enemyItemsPower = Number(enemyUnitItem.itemsPower.toFixed(2));

  let winRate: number | null = null;
  if (friendlyNorm.length > 0 && enemyNorm.length > 0) {
    const myTotal = myUnitsPower + myItemsPower + myTraitsMetaPower;
    const enemyTotal = enemyUnitsPower + enemyItemsPower + enemyTraitsMetaPower;
    const diff = myTotal - enemyTotal;
    const rawK = combatModel?.logisticScale;
    const k = rawK ? clamp(Math.max(0.32, rawK * 1.32), 0.30, 0.46) : 0.36;
    const prob = 1 / (1 + Math.exp(-k * diff));
    winRate = Number(clamp(prob * 100, 2.0, 98.0).toFixed(1));
  }

  const matchedItemCount =
    friendlyNorm.reduce((s, u) => s + u.itemApis.length, 0) +
    enemyNorm.reduce((s, u) => s + u.itemApis.length, 0);
  let confidence = 0.46;
  if (activeTraits.length > 0) confidence += 0.16;
  if (matchedItemCount > 0) confidence += 0.16;
  if (stage || level) confidence += 0.08;
  if (inferredComp) confidence += 0.08;
  if (explorerDataset && (explorerDataset.boards?.length ?? 0) > 0) confidence += 0.04;
  if (friendlyNorm.length === 0 && activeTraits.length === 0) confidence = 0;
  confidence = Number(clamp(confidence, 0, 0.98).toFixed(2));

  const myStarsTotal = friendlyNorm.reduce((s, u) => s + u.star, 0);
  const enemyStarsTotal = enemyNorm.reduce((s, u) => s + u.star, 0);
  const myItemsTotal = friendlyNorm.reduce((s, u) => s + u.itemCount, 0);
  const enemyItemsTotal = enemyNorm.reduce((s, u) => s + u.itemCount, 0);

  const summaryLabel =
    friendlyNorm.length > 0 && enemyNorm.length > 0
      ? `Tôi ${friendlyNorm.length} tướng (${myStarsTotal}★ • ${myItemsTotal} đồ) ⚔ Địch ${enemyNorm.length} tướng (${enemyStarsTotal}★ • ${enemyItemsTotal} đồ)`
      : '';

  return {
    winRate,
    confidence,
    stage,
    level,
    activeTraits,
    inferredComp,
    friendlyUnits: friendlyNorm,
    enemyUnits: enemyNorm,
    breakdown: {
      myUnitsPower,
      enemyUnitsPower,
      myItemsPower,
      enemyItemsPower,
      myTraitsMetaPower,
      enemyTraitsMetaPower,
    },
    summaryLabel,
  };
}

interface ResolvedAugmentTrait {
  apiName: string | null;
  normName: string;
  displayName: string;
}

function resolveAugmentTrait(
  aug: AugmentStat,
  traitCatalog: ReturnType<typeof buildTraitCatalogMap>
): ResolvedAugmentTrait | null {
  const rawApi = (aug as AugmentStat & { associatedTraitApi?: string | null }).associatedTraitApi;
  if (rawApi) {
    const entry =
      traitCatalog.byApi.get(rawApi) || traitCatalog.byApiLower.get(rawApi.toLowerCase());
    if (entry) {
      return { apiName: entry.apiName, normName: entry.normName, displayName: entry.name };
    }
    const fallbackName = aug.associatedTraitName || rawApi;
    return {
      apiName: rawApi,
      normName: stripPunct(normalizeTextVi(fallbackName)),
      displayName: fallbackName,
    };
  }

  if (aug.associatedTraitName) {
    const norm = stripPunct(normalizeTextVi(aug.associatedTraitName));
    const entry = traitCatalog.entries.find(
      (e) => e.normName === norm || e.compactName === compactAlnum(norm)
    );
    return {
      apiName: entry?.apiName || null,
      normName: norm,
      displayName: entry?.name || aug.associatedTraitName,
    };
  }

  // Fallback: detect trait Crown/Crest/Circlet/Emblem from Vietnamese name (e.g. "Vương Miện Vệ Sĩ")
  const normAugName = stripPunct(normalizeTextVi(aug.name));
  const prefixMatch = normAugName.match(
    /^(?:vuong mien|huy hieu|vong tron|linh hon|an)\s+(.+)$/
  );
  if (prefixMatch || aug.category === 'trait') {
    const candidateNorm = prefixMatch ? prefixMatch[1] : normAugName;
    for (const entry of traitCatalog.entries) {
      if (
        entry.normName.length >= 3 &&
        (candidateNorm === entry.normName ||
          (prefixMatch && candidateNorm.startsWith(entry.normName)) ||
          (aug.category === 'trait' && normAugName.includes(entry.normName)))
      ) {
        return {
          apiName: entry.apiName,
          normName: entry.normName,
          displayName: entry.name,
        };
      }
    }
  }

  return null;
}

function classifyBoardItemProfile(params: {
  itemApis: string[];
  activeTraits: Array<{ name: string; numUnits: number }>;
  inferredComp: MetaComp | null;
}): { isAdHeavy: boolean; isApHeavy: boolean; isTankHeavy: boolean } {
  let ad = 0;
  let ap = 0;
  let tank = 0;

  const allApis = [...params.itemApis];
  if (params.inferredComp) {
    for (const u of params.inferredComp.units || []) {
      if (!u.isCarry && !u.isMainTank) continue;
      for (const bis of u.bisItems || []) allApis.push(bis.apiName);
    }
  }

  for (const api of allApis) {
    const low = api.toLowerCase();
    if (
      low.includes('infinityedge') ||
      low.includes('lastwhisper') ||
      low.includes('deathblade') ||
      low.includes('giantslayer') ||
      low.includes('bloodthirster') ||
      low.includes('guinsoo') ||
      low.includes('runaan') ||
      low.includes('sterak') ||
      low.includes('edgeofnight') ||
      low.includes('redbuff') ||
      low.includes('strikersflail')
    ) {
      ad++;
    }
    if (
      low.includes('jeweledgauntlet') ||
      low.includes('rabadon') ||
      low.includes('bluebuff') ||
      low.includes('shojin') ||
      low.includes('archangel') ||
      low.includes('morello') ||
      low.includes('voidstaff') ||
      low.includes('nashor') ||
      low.includes('adaptivehelm') ||
      low.includes('gunblade') ||
      low.includes('ionicspark')
    ) {
      ap++;
    }
    if (
      low.includes('bramble') ||
      low.includes('dragonsclaw') ||
      low.includes('warmog') ||
      low.includes('gargoyle') ||
      low.includes('sunfire') ||
      low.includes('redemption') ||
      low.includes('spiritvisage') ||
      low.includes('protectorsvow') ||
      low.includes('steadfast') ||
      low.includes('evenshroud') ||
      low.includes('crownguard')
    ) {
      tank++;
    }
  }

  for (const tr of params.activeTraits) {
    const norm = stripPunct(normalizeTextVi(tr.name));
    if (
      tr.numUnits >= 4 &&
      (norm.includes('ve si') ||
        norm.includes('dung si') ||
        norm.includes('dau si') ||
        norm.includes('can ve'))
    ) {
      tank += 2;
    }
  }

  return {
    isAdHeavy: ad >= 2 && ad >= ap,
    isApHeavy: ap >= 2 && ap > ad,
    isTankHeavy: tank >= 2,
  };
}

/**
 * Contextual Augment Ranker (`rankContextualAugments`):
 * - At Stage `2-1` (or when board has <2 traits and <2 items): ranks primarily by empirical `avgPlacement` & `winRate`.
 * - At Stage `3-2`, `4-2`, etc. (or when board has >=2 active traits / >=2 items):
 *   applies active trait boosts (-0.45), off-trait Crown/Crest/Emblem penalties (+0.55),
 *   playstyle synergy (Fast 8/9 econ -0.18, Slow Roll reroll -0.22 / Fast 9 reroll +0.20),
 *   and AD/AP/Tank combat/item fit, marking the #1 best choice with `isRecommended = true` & Vietnamese `fitReason`.
 */
export function rankContextualAugments(
  hits: DetectedAugmentHit[],
  context: AugmentBoardContext,
  comps: MetaComp[] = [],
  traitsCatalog: TraitMeta[] = []
): DetectedAugmentHit[] {
  if (!hits || hits.length === 0) return [];

  const stageTuple = parseStageTuple(context.stage);
  const isStage2_1 =
    stageTuple !== null && (stageTuple.major < 2 || (stageTuple.major === 2 && stageTuple.round <= 1));
  const isStage3Plus =
    stageTuple !== null &&
    (stageTuple.major >= 3 || (stageTuple.major === 2 && stageTuple.round >= 5));
  const isStage4Plus = stageTuple !== null && stageTuple.major >= 4;

  const activeTraits = (context.activeTraits || []).filter(
    (t) => (t.style ?? 0) >= 1 || (t.numUnits ?? 0) >= 2
  );
  const unitObjects = normalizeUnitObservations(
    (context.friendlyUnits || []).map((u) => ({
      star: u.star,
      itemCount: u.itemCount,
      itemApis: u.itemApis,
    }))
  );
  const itemApis = [
    ...(context.friendlyItemApis || []),
    ...unitObjects.flatMap((u) => u.itemApis),
  ];
  const uniqueItemCount = Math.max(
    itemApis.length,
    unitObjects.reduce((s, u) => s + u.itemCount, 0)
  );

  const inferredComp =
    context.inferredComp ??
    inferClosestMetaComp({
      comps,
      activeTraits,
      friendlyUnits: unitObjects,
      level: context.level,
      stage: context.stage,
    })?.comp ??
    null;

  const isContextualMidLate =
    !isStage2_1 && (isStage3Plus || activeTraits.length >= 2 || uniqueItemCount >= 2);

  const traitCatalog = buildTraitCatalogMap({
    traitsCatalog,
    comps: [
      ...comps,
      ...(inferredComp ? [inferredComp] : []),
    ],
  });
  // Also ensure activeTraits themselves are registered in traitCatalog for lookup
  for (const at of activeTraits) {
    const norm = stripPunct(normalizeTextVi(at.name));
    if (at.apiName && !traitCatalog.byApi.has(at.apiName)) {
      const entry: UnifiedTraitEntry = {
        apiName: at.apiName,
        name: at.name,
        normName: norm,
        compactName: compactAlnum(norm),
        effects: [{ minUnits: Math.max(1, at.numUnits), style: Math.max(1, at.style) }],
      };
      traitCatalog.byApi.set(at.apiName, entry);
      traitCatalog.byApiLower.set(at.apiName.toLowerCase(), entry);
      traitCatalog.entries.push(entry);
    }
  }

  const profile = classifyBoardItemProfile({
    itemApis,
    activeTraits,
    inferredComp,
  });

  const threeStarCount = unitObjects.filter((u) => u.star >= 3).length;
  const effectivePlaystyle: PlaystyleTag | null =
    inferredComp?.playstyle ??
    (threeStarCount >= 1
      ? 'Slow Roll Lv6'
      : (context.level ?? 0) >= 9
        ? 'Fast 9'
        : (context.level ?? 0) >= 8
          ? 'Fast 8'
          : null);

  const scored = hits.map((hit) => {
    const aug = hit.augment;
    // Empirical anchor: lower effectivePlacement = stronger augment
    let effectivePlacement = aug.avgPlacement - (aug.winRate - 12.5) * 0.005;
    let fitReason = 'Tỉ lệ thắng cao nhất đầu trận';

    if (!isContextualMidLate) {
      // Stage 2-1 or empty early board: rank strictly by global empirical placement & winRate
      if (aug.tier === 'S' && aug.winRate >= 18) {
        fitReason = 'Tỉ lệ thắng cao nhất đầu trận';
      } else {
        fitReason = 'Thông số Meta mạnh nhất đầu trận';
      }
      const contextualScore = Number(
        clamp((6.0 - effectivePlacement) * 25, 1.0, 99.9).toFixed(1)
      );
      return {
        hit: {
          ...hit,
          contextualScore,
          fitReason,
          isRecommended: false,
        },
        effectivePlacement,
      };
    }

    // Mid/Late Contextual Ranking (Stage 3-2, 4-2, or established board)
    const augTrait = resolveAugmentTrait(aug, traitCatalog);
    let matchedTraitReason: string | null = null;
    let penalizedOffTrait = false;

    if (augTrait) {
      const boardTrait = activeTraits.find(
        (bt) =>
          (augTrait.apiName &&
            bt.apiName.toLowerCase() === augTrait.apiName.toLowerCase()) ||
          stripPunct(normalizeTextVi(bt.name)) === augTrait.normName
      );

      const compCoreTrait =
        !boardTrait && inferredComp
          ? (inferredComp.traits || []).find(
              (ct) =>
                (ct.numUnits >= 3 || ct.style >= 2) &&
                ((augTrait.apiName &&
                  ct.apiName.toLowerCase() === augTrait.apiName.toLowerCase()) ||
                  stripPunct(normalizeTextVi(ct.name)) === augTrait.normName)
            )
          : undefined;

      if (boardTrait) {
        // Strong boost (-0.45) + extra vertical synergy bonus when trait is already deep (>=4 units)
        const deepBonus = boardTrait.numUnits >= 4 || boardTrait.style >= 2 ? -0.12 : 0;
        effectivePlacement += -0.45 + deepBonus;
        matchedTraitReason = `Hợp bài ${boardTrait.numUnits} ${boardTrait.name}`;
      } else if (compCoreTrait && inferredComp) {
        effectivePlacement -= 0.42;
        matchedTraitReason = `Hợp bài ${inferredComp.name}`;
      } else if (aug.category === 'trait') {
        // Strong penalty (+0.55, +0.62 at Stage 4-2+) for off-trait Crown/Crest/Emblem!
        effectivePlacement += isStage4Plus ? 0.62 : 0.55;
        penalizedOffTrait = true;
      }
    }

    // Playstyle synergy (Econ vs Reroll vs Fast 8/9)
    let playstyleReason: string | null = null;
    const descNorm = stripPunct(normalizeTextVi(`${aug.name} ${aug.description || ''}`));

    if (aug.category === 'econ') {
      if (effectivePlaystyle === 'Fast 8' || effectivePlaystyle === 'Fast 9') {
        effectivePlacement -= 0.18;
        playstyleReason = `Chuẩn lối chơi ${effectivePlaystyle}`;
      } else if (effectivePlaystyle?.startsWith('Slow Roll') && isStage4Plus) {
        effectivePlacement += 0.08;
      }
    } else if (aug.category === 'reroll') {
      if (effectivePlaystyle?.startsWith('Slow Roll')) {
        effectivePlacement -= 0.22;
        if (
          (effectivePlaystyle === 'Slow Roll Lv5' &&
            (descNorm.includes('1 vang') || descNorm.includes('bac 1'))) ||
          (effectivePlaystyle === 'Slow Roll Lv6' &&
            (descNorm.includes('2 vang') || descNorm.includes('bac 2'))) ||
          (effectivePlaystyle === 'Slow Roll Lv7' &&
            (descNorm.includes('3 vang') || descNorm.includes('bac 3')))
        ) {
          effectivePlacement -= 0.08;
        }
        playstyleReason = `Chuẩn lối chơi ${effectivePlaystyle}`;
      } else if (effectivePlaystyle === 'Fast 9') {
        effectivePlacement += 0.20;
      } else if (effectivePlaystyle === 'Fast 8' && isStage4Plus) {
        effectivePlacement += 0.12;
      }
    }

    // Combat & Item augment synergy against board's AD / AP / Tank profile & inferredComp
    let combatItemReason: string | null = null;
    if (aug.category === 'combat' || aug.category === 'item') {
      if (
        profile.isTankHeavy &&
        (descNorm.includes('giap') ||
          descNorm.includes('khang phep') ||
          descNorm.includes('la chan') ||
          descNorm.includes('mau toi da') ||
          descNorm.includes('chong chiu') ||
          descNorm.includes('hang truoc'))
      ) {
        effectivePlacement -= 0.16;
        combatItemReason = 'Tăng chống chịu dàn chắn';
      } else if (
        profile.isAdHeavy &&
        (descNorm.includes('cong kich') ||
          descNorm.includes('toc do danh') ||
          descNorm.includes('chi mang') ||
          descNorm.includes('vat ly'))
      ) {
        effectivePlacement -= 0.16;
        combatItemReason = 'Tối ưu sát thương chủ lực STVL';
      } else if (
        profile.isApHeavy &&
        (descNorm.includes('phep thuat') ||
          descNorm.includes('nang luong') ||
          descNorm.includes('sat thuong phep'))
      ) {
        effectivePlacement -= 0.16;
        combatItemReason = 'Tối ưu sát thương phép & năng lượng';
      }

      if (inferredComp && (aug.bestCompIds || []).includes(inferredComp.id)) {
        effectivePlacement -= 0.12;
        if (!combatItemReason) {
          combatItemReason = `Hợp đội hình ${inferredComp.name}`;
        }
      }
    }

    if (matchedTraitReason) {
      fitReason = matchedTraitReason;
    } else if (playstyleReason) {
      fitReason = playstyleReason;
    } else if (combatItemReason) {
      fitReason = combatItemReason;
    } else if (penalizedOffTrait) {
      fitReason = 'Lệch tộc/hệ đang chơi';
    } else if (inferredComp && (aug.bestCompIds || []).includes(inferredComp.id)) {
      fitReason = `Hợp đội hình ${inferredComp.name}`;
    } else {
      fitReason = 'Lõi đa dụng tỉ lệ thắng cao';
    }

    const contextualScore = Number(
      clamp((6.0 - effectivePlacement) * 25, 1.0, 99.9).toFixed(1)
    );

    return {
      hit: {
        ...hit,
        contextualScore,
        fitReason,
        isRecommended: false,
      },
      effectivePlacement,
    };
  });

  scored.sort(
    (a, b) =>
      a.effectivePlacement - b.effectivePlacement ||
      b.hit.augment.winRate - a.hit.augment.winRate
  );

  if (scored.length > 0) {
    scored[0].hit.isRecommended = true;
  }

  return scored.map((s) => s.hit);
}
