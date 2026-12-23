import {
  AugmentStat,
  CombatModelWeights,
  CompUnit,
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
  friendlyUnits?: Array<{
    star: number;
    itemCount: number;
    itemApis?: string[];
    cost?: number;
    championApi?: string;
  }>;
  friendlyItemApis?: string[];
  inferredComp?: MetaComp | null;
  stage?: string | null;
  level?: number | null;
}

interface NormalizedUnitObservation {
  star: number;
  itemCount: number;
  itemApis: string[];
  cost?: number;
  championApi?: string;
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
      const directMatch =
        raw.match(/(?:^|[^\d])([1-7])\s*[-–—]\s*([1-7])(?:$|[^\d])/) ||
        norm.match(/(?:vong|stage)\s*([1-7])\s*[-–—.\s]\s*([1-7])\b/);
      if (directMatch) {
        const major = Number(directMatch[1]);
        const round = Number(directMatch[2]);
        if (major >= 1 && major <= 7 && round >= 1 && round <= 7) {
          const cx = b.x + (b.width || 0) / 2;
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

  const numericRowBoxes: Array<{
    y: number;
    x: number;
    count: number;
    isFraction: boolean;
    used: boolean;
  }> = [];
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

  // 1. Ingest CV 2D icon-matched traits first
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
): NormalizedUnitObservation[] {
  if (!Array.isArray(units)) return [];
  return units.map((u) => {
    const star = clamp(Math.round(Number(u?.star || 1)), 1, 4);
    const itemApis = Array.isArray(u?.itemApis) ? u.itemApis.filter(Boolean).slice(0, 3) : [];
    const itemCount = clamp(
      Math.max(itemApis.length, Math.round(Number(u?.itemCount || 0))),
      0,
      3
    );
    const cost =
      typeof u?.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 1 && u.cost <= 7
        ? u.cost
        : undefined;
    const championApi =
      typeof u?.championApi === 'string' && u.championApi.trim()
        ? u.championApi.trim()
        : undefined;
    return { star, itemCount, itemApis, cost, championApi };
  });
}

function toPublicTelemetryUnits(
  units: NormalizedUnitObservation[]
): Array<{ star: number; itemCount: number; itemApis: string[] }> {
  return units.map(({ star, itemCount, itemApis }) => ({ star, itemCount, itemApis }));
}

function extractEmblemTraitPrefix(itemApi: string): string | null {
  const m = itemApi.match(/^(.+?)_Emblem$/i);
  if (!m) return null;
  return m[1].toLowerCase();
}

function stripRadiantItemSuffix(itemApi: string): string {
  return itemApi.replace(/_?Radiant$/i, '');
}

/**
 * Scores all `snapshot.comps` (`MetaComp[]`) against `(activeTraits + friendlyItemApis + unitCount + 3★ presence + level)`
 * to infer the player's closest Meta Comp archetype, expected carry cost, and empirical Meta strength.
 */
export function inferClosestMetaComp(params: {
  comps: MetaComp[];
  activeTraits: Array<{ apiName: string; name: string; numUnits: number; style: number }>;
  friendlyUnits: Array<{
    star: number;
    itemCount: number;
    itemApis: string[];
    cost?: number;
    championApi?: string;
  }>;
  level?: number | null;
  stage?: string | null;
}): InferredCompMatch | null {
  const { comps, activeTraits, friendlyUnits, level } = params;
  if (!comps || comps.length === 0) return null;

  const friendlyChampApis = new Set(
    friendlyUnits.map((u) => u.championApi).filter((c): c is string => Boolean(c))
  );
  // Require at least one active trait (or explicit champion identity) to infer a Meta Comp archetype
  if (activeTraits.length === 0 && friendlyChampApis.size === 0) {
    return null;
  }

  const threeStarCount = friendlyUnits.filter((u) => u.star >= 3).length;
  const boardLevel = level ?? (friendlyUnits.length > 0 ? friendlyUnits.length : null);
  const activeTraitByApiLower = new Map<string, { numUnits: number; style: number }>();
  const activeTraitByNorm = new Map<string, { numUnits: number; style: number }>();
  for (const at of activeTraits) {
    activeTraitByApiLower.set(at.apiName.toLowerCase(), {
      numUnits: at.numUnits,
      style: at.style,
    });
    activeTraitByNorm.set(stripPunct(normalizeTextVi(at.name)), {
      numUnits: at.numUnits,
      style: at.style,
    });
  }

  let bestMatch: InferredCompMatch | null = null;

  for (const comp of comps) {
    let score = 0;

    const compTraitByApi = new Map<string, { numUnits: number; style: number }>();
    const compTraitByNorm = new Map<string, { apiName: string; numUnits: number; style: number }>();
    let coreTraitDemand = 0;
    let matchedCoreTraitUnits = 0;
    const compPrimaryPrefix = (comp.id.split('__')[0] || '').toLowerCase();

    for (const ct of comp.traits || []) {
      compTraitByApi.set(ct.apiName, { numUnits: ct.numUnits, style: ct.style });
      const normCt = stripPunct(normalizeTextVi(ct.name));
      compTraitByNorm.set(normCt, {
        apiName: ct.apiName,
        numUnits: ct.numUnits,
        style: ct.style,
      });
      const isHeadlineTrait =
        ct.apiName.toLowerCase() === compPrimaryPrefix || ct.numUnits >= 4;
      const isCore = isHeadlineTrait || ct.numUnits >= 3 || ct.style >= 2;
      if (isCore) coreTraitDemand += Math.max(2, ct.numUnits);

      // Penalize comps whose headline vertical trait is completely absent from player's active traits
      if (
        activeTraits.length > 0 &&
        isHeadlineTrait &&
        !ct.apiName.includes('_UniqueTrait') &&
        !activeTraitByApiLower.has(ct.apiName.toLowerCase()) &&
        !activeTraitByNorm.has(normCt)
      ) {
        score -= 2.4;
      }
    }

    for (const at of activeTraits) {
      const normAt = stripPunct(normalizeTextVi(at.name));
      const ct = compTraitByApi.get(at.apiName) || compTraitByNorm.get(normAt);
      if (ct) {
        const isPrimaryCompTrait =
          at.apiName.toLowerCase() === compPrimaryPrefix ||
          ct.numUnits >= 4 ||
          ct.style >= 3;
        const unitRatio = clamp(at.numUnits / Math.max(1, ct.numUnits), 0.35, 1.25);
        const weight = isPrimaryCompTrait ? 3.6 : 1.35;
        score += weight * unitRatio + (at.style >= 2 ? 0.65 : 0.25);
        if (isPrimaryCompTrait || ct.numUnits >= 3 || ct.style >= 2) {
          matchedCoreTraitUnits += Math.min(ct.numUnits, at.numUnits);
        }
      } else if (at.numUnits >= 4 || at.style >= 2) {
        score -= 1.35;
      }
    }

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
      if (friendlyChampApis.has(cu.apiName)) {
        score += cu.isCarry ? 2.4 : 1.1;
      }

      for (const bis of cu.bisItems || []) {
        if (cu.isCarry || cu.isMainTank) bisItemApis.add(bis.apiName);
        else altItemApis.add(bis.apiName);
      }
      for (const alt of cu.altItems || []) {
        altItemApis.add(alt.apiName);
      }
    }

    for (const fu of friendlyUnits) {
      const unitMult = fu.star >= 2 || fu.itemCount >= 2 ? 1.25 : 1.0;
      for (const itApi of fu.itemApis) {
        const baseApi = stripRadiantItemSuffix(itApi);
        if (bisItemApis.has(itApi) || bisItemApis.has(baseApi)) {
          score += 1.05 * unitMult;
        } else if (altItemApis.has(itApi) || altItemApis.has(baseApi)) {
          score += 0.45 * unitMult;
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
      score += 0.75;
    }

    const bayes = comp.bayesianScore || comp.avgPlacement || 4.5;
    score += clamp(4.5 - bayes, -0.5, 1.2) * 0.3;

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
        coherenceRatio: Number(
          clamp(traitCoherence * 0.7 + sizeCoherence * 0.3, 0.15, 1.0).toFixed(3)
        ),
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
    const blended = Math.round(unitCount * 0.65 + stageExpected * 0.35);
    return clamp(Math.max(unitCount, blended), 3, 10);
  }
  return stageExpected;
}

/**
 * Empirical Base Unit Power Matrix calibrated on 22,745 real Set 19 boards.
 * Preserves the strict TFT cost × star power hierarchy:
 * 1v1★ (0.55) < 2v1★ (0.72) < 3v1★ (0.92) < 1v2★ (1.15) < 4v1★ (1.28) < 2v2★ (1.52)
 * < 3v2★ (1.98) < 5v1★ (2.15) < 1v3★ (2.35) < 2v3★ (3.05) < 4v2★ (3.30) < 3v3★ (3.85)
 * < 7v1★ (4.15) < 5v2★ (4.80) < 7v2★ (6.15) < 4v3★ (8.20) < 5v3★ (12.50).
 */
const COST_GRID = [1, 2, 3, 4, 5, 7] as const;
const EMPIRICAL_UNIT_POWER_BY_STAR: Record<1 | 2 | 3, readonly number[]> = {
  1: [0.55, 0.72, 0.92, 1.28, 2.15, 4.15],
  2: [1.15, 1.52, 1.98, 3.30, 4.80, 6.15],
  3: [2.35, 3.05, 3.85, 8.20, 12.50, 16.00],
};

export function unitBasePower(cost: number, star: number): number {
  const c = clamp(cost, 1, 7);
  const s = clamp(Math.round(star || 1), 1, 4);
  const starKey: 1 | 2 | 3 = s >= 3 ? 3 : (s as 1 | 2);
  const row = EMPIRICAL_UNIT_POWER_BY_STAR[starKey];

  let interp = row[row.length - 1];
  if (c <= COST_GRID[0]) {
    interp = row[0];
  } else {
    for (let i = 0; i < COST_GRID.length - 1; i++) {
      const c0 = COST_GRID[i];
      const c1 = COST_GRID[i + 1];
      if (c >= c0 && c <= c1) {
        const t = (c - c0) / (c1 - c0);
        interp = row[i] + t * (row[i + 1] - row[i]);
        break;
      }
    }
  }

  return s >= 4 ? interp * 1.38 : interp;
}

/**
 * Multiplicative item scaling on a unit as a joint function of BOTH champion gold cost and star tier.
 * 3 items on a 4v 2★ (1.42) or 5v 2★ (1.51) amplify base kit & scalings more than on a 1v 3★ (1.30).
 */
export function unitItemScale(cost: number, star: number): number {
  const c = clamp(cost, 1, 7);
  const s = clamp(Math.round(star || 1), 1, 4);
  return 1 + 0.15 * (s - 1) + 0.09 * Math.max(0, c - 1);
}

interface AggregatedChampionProfile {
  apiName: string;
  cost: number;
  isCarryAny: boolean;
  isTankAny: boolean;
  maxThreeStarRate: number;
  prioritizeThreeStarAny: boolean;
  bisApis: Set<string>;
  altApis: Set<string>;
}

function buildChampionProfilesFromComps(
  comps: MetaComp[]
): Map<string, AggregatedChampionProfile> {
  const map = new Map<string, AggregatedChampionProfile>();
  for (const c of comps) {
    for (const u of c.units || []) {
      let cur = map.get(u.apiName);
      if (!cur) {
        cur = {
          apiName: u.apiName,
          cost: clamp(u.cost || 2, 1, 7),
          isCarryAny: Boolean(u.isCarry),
          isTankAny: Boolean(u.isMainTank),
          maxThreeStarRate: u.threeStarRate || 0,
          prioritizeThreeStarAny: Boolean(u.prioritizeThreeStar),
          bisApis: new Set<string>(),
          altApis: new Set<string>(),
        };
        map.set(u.apiName, cur);
      } else {
        cur.isCarryAny = cur.isCarryAny || Boolean(u.isCarry);
        cur.isTankAny = cur.isTankAny || Boolean(u.isMainTank);
        cur.maxThreeStarRate = Math.max(cur.maxThreeStarRate, u.threeStarRate || 0);
        cur.prioritizeThreeStarAny =
          cur.prioritizeThreeStarAny || Boolean(u.prioritizeThreeStar);
      }
      for (const b of u.bisItems || []) cur.bisApis.add(b.apiName);
      for (const a of u.altItems || []) cur.altApis.add(a.apiName);
    }
  }
  return map;
}

// Empirical prior P(3★ | cost) across 22,745 real Set 19 boards (99.25% of 3★ units are 1v/2v/3v!)
function priorThreeStarWeightByCost(cost: number, effectiveLevel: number): number {
  const base =
    cost <= 1
      ? 0.16
      : cost === 2
        ? 0.46
        : cost === 3
          ? 0.37
          : cost === 4
            ? 0.009
            : cost === 5
              ? 0.001
              : 0.0001;
  if (effectiveLevel <= 5) {
    if (cost === 1) return base * 2.8;
    if (cost === 2) return base * 0.55;
    if (cost >= 3) return base * 0.05;
  } else if (effectiveLevel === 6) {
    if (cost === 1) return base * 1.15;
    if (cost === 2) return base * 1.45;
    if (cost === 3) return base * 0.45;
    if (cost >= 4) return 0;
  } else if (effectiveLevel === 7) {
    if (cost === 3) return base * 1.4;
    if (cost >= 4) return base * 0.15;
  }
  return base;
}

/**
 * Posterior expected gold cost E[cost | star, itemApis, itemCount, roleRank, effectiveLevel, compPlaystyle]
 * for enemy units and any friendly unit not assigned to a specific comp slot.
 */
function inferPosteriorUnitCost(params: {
  unit: NormalizedUnitObservation;
  roleRank: number;
  totalUnits: number;
  effectiveLevel: number;
  compPlaystyle: PlaystyleTag | null;
  champProfiles: Map<string, AggregatedChampionProfile>;
}): number {
  const { unit, roleRank, totalUnits, effectiveLevel, compPlaystyle, champProfiles } = params;
  if (typeof unit.cost === 'number') return clamp(unit.cost, 1, 7);
  if (unit.championApi && champProfiles.has(unit.championApi)) {
    return champProfiles.get(unit.championApi)!.cost;
  }

  const totalItems = Math.max(unit.itemCount, unit.itemApis.length);
  const isPrimary =
    roleRank < 2 && (totalItems >= 2 || unit.star >= 3 || (totalUnits <= 2 && roleRank === 0));

  // 1. 3★ units: NEVER assign Fast 8/9 4v-5v carry cost baseline!
  if (unit.star >= 3) {
    let priorCost: number;
    if (compPlaystyle === 'Slow Roll Lv5' || effectiveLevel <= 5) {
      priorCost = isPrimary ? 1.15 : 1.05;
    } else if (compPlaystyle === 'Slow Roll Lv6' || effectiveLevel === 6) {
      priorCost = isPrimary ? 2.00 : 1.28;
    } else if (compPlaystyle === 'Slow Roll Lv7' || effectiveLevel === 7) {
      priorCost = isPrimary ? 2.90 : 1.85;
    } else {
      // Late-game Lv8/9 board holding a 3★ reroll unit brought from mid-game
      priorCost = isPrimary ? 2.35 : 1.65;
    }

    if (unit.itemApis.length > 0 && champProfiles.size > 0) {
      let wSum = 0;
      let costSum = 0;
      for (const ch of champProfiles.values()) {
        let itemHits = 0;
        for (const api of unit.itemApis) {
          const baseApi = stripRadiantItemSuffix(api);
          if (ch.bisApis.has(api) || ch.bisApis.has(baseApi)) itemHits += 2.6;
          else if (ch.altApis.has(api) || ch.altApis.has(baseApi)) itemHits += 0.9;
        }
        if (itemHits <= 0) continue;
        const p3 = priorThreeStarWeightByCost(ch.cost, effectiveLevel);
        if (p3 <= 0) continue;
        const rerollBoost = 1 + 2.2 * ch.maxThreeStarRate + (ch.prioritizeThreeStarAny ? 0.6 : 0);
        const w = itemHits * p3 * rerollBoost;
        wSum += w;
        costSum += w * ch.cost;
      }
      if (wSum > 1e-6) {
        const itemPosterior = costSum / wSum;
        return clamp(priorCost * 0.55 + itemPosterior * 0.45, 1.0, 3.6);
      }
    }
    return priorCost;
  }

  // 2. 2★ units: itemized carries at Lv8 -> ~4.0 (4v 2★), Lv9+ -> ~4.75 (5v 2★); unitemized supports -> 2.3..2.8
  if (unit.star === 2) {
    if (isPrimary && totalItems >= 2) {
      let baseCarry2 =
        effectiveLevel <= 4
          ? 1.45
          : effectiveLevel === 5
            ? 1.90
            : effectiveLevel === 6
              ? 2.45
              : effectiveLevel === 7
                ? 3.18
                : effectiveLevel === 8
                  ? 3.98
                  : 4.78;
      if (effectiveLevel <= 6) {
        if (compPlaystyle === 'Slow Roll Lv5') baseCarry2 = Math.min(baseCarry2, 1.65);
        else if (compPlaystyle === 'Slow Roll Lv6') baseCarry2 = Math.min(baseCarry2, 2.35);
      }

      if (unit.itemApis.length > 0 && effectiveLevel >= 8 && champProfiles.size > 0) {
        let wSum = 0;
        let cSum = 0;
        for (const ch of champProfiles.values()) {
          if (ch.cost < 3) continue;
          if (effectiveLevel === 8 && ch.cost > 5) continue;
          let hits = 0;
          for (const api of unit.itemApis) {
            const baseApi = stripRadiantItemSuffix(api);
            if (ch.bisApis.has(api) || ch.bisApis.has(baseApi)) hits += 2.4;
            else if (ch.altApis.has(api) || ch.altApis.has(baseApi)) hits += 0.8;
          }
          if (hits <= 0) continue;
          const lvPrior =
            effectiveLevel >= 9
              ? ch.cost >= 5
                ? 1.45
                : ch.cost === 4
                  ? 1.0
                  : 0.3
              : ch.cost === 4
                ? 1.55
                : ch.cost === 5
                  ? 0.45
                  : 0.4;
          const w = hits * lvPrior * (ch.isCarryAny || ch.isTankAny ? 1.4 : 0.7);
          wSum += w;
          cSum += w * ch.cost;
        }
        if (wSum > 1e-6) {
          baseCarry2 = baseCarry2 * 0.55 + clamp(cSum / wSum, 3.0, 5.4) * 0.45;
        }
      }
      return clamp(baseCarry2, 1.0, 5.5);
    }

    if (totalItems === 1) {
      return effectiveLevel <= 5
        ? 1.55
        : effectiveLevel === 6
          ? 2.00
          : effectiveLevel === 7
            ? 2.55
            : effectiveLevel === 8
              ? 3.10
              : 3.65;
    }

    // Unitemized 2★ support unit
    return effectiveLevel <= 5
      ? 1.30
      : effectiveLevel === 6
        ? 1.68
        : effectiveLevel === 7
          ? 2.08
          : effectiveLevel === 8
            ? 2.45
            : 2.80;
  }

  // 3. 1★ units
  if (totalItems >= 2) {
    return effectiveLevel <= 5
      ? 1.55
      : effectiveLevel === 6
        ? 2.25
        : effectiveLevel === 7
          ? 3.15
          : effectiveLevel === 8
            ? 3.85
            : 4.55;
  }

  return effectiveLevel <= 5
    ? 1.18
    : effectiveLevel === 6
      ? 1.52
      : effectiveLevel === 7
        ? 1.90
        : effectiveLevel === 8
          ? 2.30
          : 2.75;
}

interface ResolvedUnitSlot {
  cost: number;
  championApi: string | null;
  matchedCompUnit: CompUnit | null;
}

/**
 * Resolves per-unit `(cost, championApi)` across a board side using:
 * 1) Explicit `unit.cost` / `unit.championApi` if provided,
 * 2) Greedy non-overlapping bipartite slot assignment to `inferredComp.comp.units` (with strict 3★ <=3v protection),
 * 3) Empirical posterior `inferPosteriorUnitCost` fallback.
 */
function resolveSideUnitSlots(params: {
  units: NormalizedUnitObservation[];
  roleRankByIdx: Map<number, number>;
  effectiveLevel: number;
  inferredComp: InferredCompMatch | null;
  champProfiles: Map<string, AggregatedChampionProfile>;
}): ResolvedUnitSlot[] {
  const { units, roleRankByIdx, effectiveLevel, inferredComp, champProfiles } = params;
  const compPlaystyle = inferredComp?.comp.playstyle ?? null;
  const results: Array<ResolvedUnitSlot | null> = Array.from({ length: units.length }, () => null);
  const compUnits = inferredComp?.comp.units || [];
  const usedCompIdxs = new Set<number>();

  // First honor explicit championApi / explicit cost
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.championApi) {
      const cuIdx = compUnits.findIndex(
        (cu, idx) => !usedCompIdxs.has(idx) && cu.apiName === u.championApi
      );
      const cu = cuIdx >= 0 ? compUnits[cuIdx] : null;
      if (cuIdx >= 0) usedCompIdxs.add(cuIdx);
      const profileCost = champProfiles.get(u.championApi)?.cost;
      results[i] = {
        cost: u.cost ?? cu?.cost ?? profileCost ?? 3,
        championApi: u.championApi,
        matchedCompUnit: cu,
      };
    } else if (typeof u.cost === 'number') {
      const totalItems = Math.max(u.itemCount, u.itemApis.length);
      const cuIdx = compUnits.findIndex((cu, idx) => {
        if (usedCompIdxs.has(idx) || cu.cost !== Math.round(u.cost!)) return false;
        if (totalItems >= 2 && !cu.isCarry && !cu.isMainTank) {
          const hasItemOverlap = (cu.bisItems || []).some((b) =>
            u.itemApis.some(
              (it) => it === b.apiName || stripRadiantItemSuffix(it) === b.apiName
            )
          );
          return hasItemOverlap;
        }
        return true;
      });
      const cu = cuIdx >= 0 ? compUnits[cuIdx] : null;
      if (cuIdx >= 0) usedCompIdxs.add(cuIdx);
      results[i] = {
        cost: u.cost,
        championApi: cu?.apiName ?? null,
        matchedCompUnit: cu,
      };
    }
  }

  // Bipartite/greedy assignment of remaining units to inferredComp.comp.units (when inferredComp is known)
  if (compUnits.length > 0) {
    const pendingUnitIdxs = units
      .map((u, idx) => ({
        idx,
        orderKey:
          (u.star >= 3 ? 100 : 0) +
          Math.max(u.itemCount, u.itemApis.length) * 12 +
          u.star * 4,
      }))
      .filter((x) => results[x.idx] === null)
      .sort((a, b) => b.orderKey - a.orderKey);

    for (const { idx } of pendingUnitIdxs) {
      const u = units[idx];
      const roleRank = roleRankByIdx.get(idx) ?? idx;
      const totalItems = Math.max(u.itemCount, u.itemApis.length);
      const posteriorCost = inferPosteriorUnitCost({
        unit: u,
        roleRank,
        totalUnits: units.length,
        effectiveLevel,
        compPlaystyle,
        champProfiles,
      });

      const hasAvailableLowCostFor3Star =
        u.star >= 3 &&
        compUnits.some((cu, cuIdx) => !usedCompIdxs.has(cuIdx) && cu.cost <= 3);

      let bestCuIdx = -1;
      let bestScore = -1.5;

      for (let cuIdx = 0; cuIdx < compUnits.length; cuIdx++) {
        if (usedCompIdxs.has(cuIdx)) continue;
        const cu = compUnits[cuIdx];

        const bisSet = new Set((cu.bisItems || []).map((b) => b.apiName));
        const altSet = new Set((cu.altItems || []).map((a) => a.apiName));
        let bisHits = 0;
        let altHits = 0;
        for (const api of u.itemApis) {
          const baseApi = stripRadiantItemSuffix(api);
          if (bisSet.has(api) || bisSet.has(baseApi)) bisHits++;
          else if (altSet.has(api) || altSet.has(baseApi)) altHits++;
        }

        // STRICT 3★ RULE: 99.25% of 3★ units are 1v/2v/3v. Never match 3★ to 4v/5v/7v unless all <=3v slots
        // are exhausted, effectiveLevel >= 8, AND itemApis explicitly match BIS of that 4v/5v carry!
        if (u.star >= 3) {
          if (cu.cost >= 4) {
            if (hasAvailableLowCostFor3Star || effectiveLevel < 8 || bisHits < 2) {
              continue;
            }
          }
        } else {
          // Shop-odds level feasibility for 1★ / 2★ units
          if (effectiveLevel <= 4 && cu.cost >= 4) continue;
          if (effectiveLevel <= 5 && cu.cost >= 5) continue;
          if (effectiveLevel <= 5 && cu.cost === 4 && u.star >= 2) continue;
          if (effectiveLevel === 6 && cu.cost >= 5 && u.star >= 2) continue;
        }

        let s = (cu.frequency || 0.7) * 0.6;
        s += bisHits * 2.5 + altHits * 0.95;

        if (u.star >= 3) {
          if (cu.prioritizeThreeStar || (cu.threeStarRate ?? 0) >= 0.22) s += 4.2;
          s += (cu.threeStarRate ?? 0) * 2.0;
          if (compPlaystyle === 'Slow Roll Lv5' && cu.cost === 1) s += 2.6;
          else if (compPlaystyle === 'Slow Roll Lv6' && cu.cost === 2) s += 1.8;
          else if (compPlaystyle === 'Slow Roll Lv7' && cu.cost === 3) s += 2.2;
          if (effectiveLevel <= 5 && cu.cost === 1) s += 2.8;
          if (effectiveLevel <= 5 && cu.cost === 3) s -= 3.0;
        } else {
          if (effectiveLevel === 6 && cu.cost === 4 && u.star === 2) s -= 2.4;
          if (effectiveLevel === 7 && cu.cost >= 5 && u.star === 2) s -= 2.8;
          if (
            u.star === 2 &&
            totalItems >= 2 &&
            effectiveLevel >= 8 &&
            !compPlaystyle?.startsWith('Slow Roll')
          ) {
            s += Math.min(5, cu.cost) * 0.45;
          }
        }

        if (totalItems >= 2) {
          s += cu.isCarry || cu.isMainTank ? 2.4 : -1.2;
        } else if (totalItems === 0) {
          s += !cu.isCarry && !cu.isMainTank ? 1.1 : -1.3;
        }

        s -= Math.abs(cu.cost - posteriorCost) * 0.35;

        if (s > bestScore) {
          bestScore = s;
          bestCuIdx = cuIdx;
        }
      }

      if (bestCuIdx >= 0) {
        usedCompIdxs.add(bestCuIdx);
        const cu = compUnits[bestCuIdx];
        const hasAnyThreeStarOnBoard = units.some((x) => x.star >= 3);
        let effectiveSlotCost: number;
        if (u.star >= 3) {
          effectiveSlotCost = cu.cost;
        } else if (!hasAnyThreeStarOnBoard && effectiveLevel >= 8) {
          // At Lv8+ with 0 three-stars, keep 1★/2★ unit cost >= Stage/Level posterior
          // so activating a splash trait never downgrades a Lv8 2★ carry into a 2-cost reroll unit
          effectiveSlotCost = Math.max(
            posteriorCost,
            posteriorCost * 0.78 + cu.cost * 0.22
          );
        } else if (totalItems >= 2) {
          effectiveSlotCost = posteriorCost * 0.55 + cu.cost * 0.45;
        } else {
          effectiveSlotCost = posteriorCost * 0.65 + cu.cost * 0.35;
        }
        results[idx] = {
          cost: clamp(effectiveSlotCost, 1, 7),
          championApi: cu.apiName,
          matchedCompUnit: cu,
        };
      }
    }
  }

  // Fallback to empirical posterior cost for all remaining slots (e.g. enemyUnits or unmatched units)
  for (let i = 0; i < units.length; i++) {
    if (results[i] !== null) continue;
    const roleRank = roleRankByIdx.get(i) ?? i;
    results[i] = {
      cost: inferPosteriorUnitCost({
        unit: units[i],
        roleRank,
        totalUnits: units.length,
        effectiveLevel,
        compPlaystyle,
        champProfiles,
      }),
      championApi: units[i].championApi ?? null,
      matchedCompUnit: null,
    };
  }

  return results as ResolvedUnitSlot[];
}

function scoreSideUnitsAndItems(params: {
  units: NormalizedUnitObservation[];
  effectiveLevel: number;
  inferredComp: InferredCompMatch | null;
  champProfiles: Map<string, AggregatedChampionProfile>;
  combatModel?: CombatModelWeights | null;
  itemStatsByApi: Map<string, VerifiedItemStat>;
  itemsCatalogByApi: Map<string, ItemMeta>;
}): { unitsPower: number; itemsPower: number } {
  const {
    units,
    effectiveLevel,
    inferredComp,
    champProfiles,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  } = params;
  if (units.length === 0) return { unitsPower: 0, itemsPower: 0 };

  const rankedIndices = units
    .map((u, idx) => ({
      idx,
      priority:
        Math.max(u.itemCount, u.itemApis.length) * 3.0 +
        u.itemApis.length * 0.4 +
        u.star * 1.4 +
        (u.cost ?? 0) * 0.35,
    }))
    .sort((a, b) => b.priority - a.priority);

  const roleRankByIdx = new Map<number, number>();
  rankedIndices.forEach((r, rank) => roleRankByIdx.set(r.idx, rank));

  const resolvedSlots = resolveSideUnitSlots({
    units,
    roleRankByIdx,
    effectiveLevel,
    inferredComp,
    champProfiles,
  });

  let unitsPower = 0;
  let itemsPower = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const slot = resolvedSlots[i];
    const baseUnitVal = unitBasePower(slot.cost, u.star);

    // Gentle empirical champion:star delta when championApi is known or matched from comp
    // (Skip negative survivor-bias delta on uncompleted <3★ reroll units when inferred via CV comp slot)
    let empUnitAdj = 0;
    if (slot.championApi && combatModel?.unitStarDelta) {
      const rawDelta = combatModel.unitStarDelta[`${slot.championApi}:${u.star}`];
      const isInferredIncompleteReroll =
        !u.championApi &&
        u.star < 3 &&
        Boolean(slot.matchedCompUnit?.prioritizeThreeStar) &&
        (rawDelta ?? 0) < 0;
      if (rawDelta !== undefined && !isInferredIncompleteReroll) {
        empUnitAdj = clamp(rawDelta * 0.14, -0.18, 0.28);
      }
    }

    unitsPower += Math.max(0.35, baseUnitVal + empUnitAdj);

    const matchedApis = u.itemApis;
    const unmatchedSlots = Math.max(0, u.itemCount - matchedApis.length);
    const totalItemsOnUnit = matchedApis.length + unmatchedSlots;

    if (totalItemsOnUnit > 0) {
      let rawUnitItemScore = 0;
      const slotBisSet = slot.matchedCompUnit
        ? new Set((slot.matchedCompUnit.bisItems || []).map((b) => b.apiName))
        : null;

      const lookupEmpDeltaForApi = (targetApi: string): number => {
        const mDelta = combatModel?.itemDelta?.[targetApi];
        const sMeta = itemStatsByApi.get(targetApi);
        const sDelta = sMeta ? 4.5 - sMeta.avgPlacement : undefined;
        if (mDelta !== undefined && sDelta !== undefined) {
          return mDelta * 0.65 + sDelta * 0.35;
        }
        if (mDelta !== undefined) return mDelta;
        if (sDelta !== undefined) return sDelta;
        return 0;
      };

      for (const api of matchedApis) {
        const apiLower = api.toLowerCase();
        const baseNormalApi = stripRadiantItemSuffix(api);
        const catMeta = itemsCatalogByApi.get(api);
        const isComponent = apiLower.includes('component_');
        const isRadiant = Boolean(catMeta?.isRadiant || apiLower.includes('radiant'));
        const isArtifact = Boolean(
          catMeta?.isArtifact ||
            apiLower.includes('artifact') ||
            apiLower.includes('uniqueitem') ||
            apiLower.includes('heavenly')
        );
        const isEmblem = Boolean(catMeta?.isEmblem || apiLower.includes('emblem'));

        let itemBase = 0.70;
        if (isComponent) itemBase = 0.32;
        else if (isRadiant) itemBase = 1.14;
        else if (isArtifact) itemBase = 0.92;
        else if (isEmblem) itemBase = 0.82;

        let empDelta = lookupEmpDeltaForApi(api);
        if (isRadiant) {
          const baseNormalEmpDelta =
            baseNormalApi !== api ? lookupEmpDeltaForApi(baseNormalApi) : 0;
          // Radiant items strictly dominate their normal craftable counterpart (never penalized by small-sample noise)
          empDelta = Math.max(0, empDelta, baseNormalEmpDelta);
        }

        const empBonus = isComponent
          ? clamp(empDelta * 0.15, -0.06, 0.10)
          : clamp(empDelta * 0.48, -0.18, 0.52);

        const matchesSlotBis = Boolean(
          slotBisSet?.has(api) || slotBisSet?.has(baseNormalApi)
        );
        const matchesCompBis = Boolean(
          inferredComp &&
            (inferredComp.bisItemApis.has(api) || inferredComp.bisItemApis.has(baseNormalApi))
        );
        const matchesCompAlt = Boolean(
          inferredComp &&
            (inferredComp.altItemApis.has(api) || inferredComp.altItemApis.has(baseNormalApi))
        );

        let bisBonus = 0;
        if (!isComponent) {
          if (inferredComp && (matchesSlotBis || matchesCompBis)) {
            bisBonus = matchesSlotBis ? 0.16 : 0.12;
          } else if (matchesCompAlt) {
            bisBonus = 0.05;
          } else if (totalItemsOnUnit >= 2 && champProfiles.size > 0) {
            const nearCostBis = [...champProfiles.values()].some(
              (cp) =>
                Math.abs(cp.cost - slot.cost) <= 1.0 &&
                (cp.bisApis.has(api) || cp.bisApis.has(baseNormalApi))
            );
            if (nearCostBis) bisBonus = 0.11;
          }
        }

        rawUnitItemScore += Math.max(0.24, itemBase + empBonus + bisBonus);
      }

      rawUnitItemScore += unmatchedSlots * 0.64;

      const costStarItemMult = unitItemScale(slot.cost, u.star);
      const stackMult =
        totalItemsOnUnit >= 3 ? 1.20 : totalItemsOnUnit === 2 ? 1.09 : 1.0;

      itemsPower += rawUnitItemScore * costStarItemMult * stackMult;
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
      if (s >= 5) return 2.55;
      if (s === 4) return 1.68;
      if (s === 3) return 1.22;
      if (s === 2) return 0.94;
      return 0.46;
    }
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
  enemyUnits: NormalizedUnitObservation[];
  effectiveEnemyLevel: number;
  combatModel?: CombatModelWeights | null;
  catalogByApiLower: Map<string, UnifiedTraitEntry>;
}): number {
  const { enemyUnits, combatModel, catalogByApiLower } = params;
  const n = enemyUnits.length;
  if (n <= 1) return 0;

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

  const hasItemizedEnemyCarry = enemyUnits.some(
    (eu) => eu.star >= 2 && Math.max(eu.itemCount, eu.itemApis.length) >= 2
  );
  const compCoherenceBaseline = hasItemizedEnemyCarry ? 0.32 : 0.10;

  return Number((sizeBaseline + compCoherenceBaseline + emblemBonus).toFixed(3));
}

interface IndexedExplorerBoard {
  placement: number;
  level: number;
  unitCount: number;
  starSum: number;
  threeStarCount: number;
  itemCount: number;
  itemIdxs: number[];
  traitPairs: Array<[number, number]>;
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
 * Smooth kernel K-Nearest Real Boards calibration against `explorer_boards.json`.
 * Normalizes `threeStarCount` by `effectiveLevel` (and avoids end-of-game Lv5/6 elimination corpse bias)
 * so a Slow Roll Lv5 `1v 3★` is never artificially inflated like a late-game Lv8/9 `3★` board.
 */
function computeExplorerKnnOffset(params: {
  dataset: ExplorerDataset | null | undefined;
  effectiveLevel: number;
  units: NormalizedUnitObservation[];
  activeTraits?: Array<{ apiName: string; style: number }>;
}): number {
  const { dataset, effectiveLevel, units, activeTraits = [] } = params;
  if (
    !dataset ||
    !dataset.boards ||
    dataset.boards.length < 40 ||
    units.length === 0 ||
    effectiveLevel < 7
  ) {
    return 0;
  }

  const idx = getIndexedExplorer(dataset);
  const candidates: IndexedExplorerBoard[] = [];
  for (const lv of [effectiveLevel, effectiveLevel - 1, effectiveLevel + 1]) {
    if (lv < 7) continue;
    const b = idx.boardsByLevel.get(lv);
    if (b) candidates.push(...b);
  }
  if (candidates.length < 20) return 0;

  const targetUnits = units.length;
  const targetStars = units.reduce((s, u) => s + u.star, 0);
  // Discount 1v 3★ units or low-level 3★ units so only true mid/high-cost 3★ carries drive KNN 3★ affinity
  const effectiveThreeStars = units.reduce((acc, u) => {
    if (u.star < 3) return acc;
    if (typeof u.cost === 'number' && u.cost <= 1) return acc + 0.25;
    if (typeof u.cost === 'number' && u.cost === 2) return acc + 0.65;
    return acc + (effectiveLevel >= 8 ? 0.85 : 0.45);
  }, 0);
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

  const limit = Math.min(candidates.length, 2500);
  const stride = Math.max(1, Math.floor(candidates.length / limit));
  const threeStarDistScale = effectiveLevel >= 8 ? 0.45 : 0.20;

  for (let i = 0; i < candidates.length; i += stride) {
    const c = candidates[i];
    const dUnits = Math.abs(c.unitCount - targetUnits);
    if (dUnits > 3) continue;

    const dStars = Math.abs(c.starSum - targetStars) * 0.5;
    const d3Star = Math.abs(c.threeStarCount - effectiveThreeStars) * threeStarDistScale;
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
  const levelMean = idx.levelMeanPlacement.get(effectiveLevel) ?? 4.5;
  // Blend level mean with universal 4.5 lobby equilibrium so low-level elimination boards don't get positive corpse bias
  const anchorPlace = levelMean * 0.5 + 4.5 * 0.5;
  return clamp((anchorPlace - estPlace) * 0.16, -0.40, 0.40);
}

/**
 * Multi-Signal Live Combat & Board Evaluator.
 * Infers per-unit champion cost & identity via bipartite comp assignment + empirical posterior,
 * evaluates nonlinear empirical `unitBasePower(cost, star)` and `unitItemScale(cost, star)`,
 * merges OCR+CV active trait breakpoints, Meta Comp archetype coherence, and calibrated Bradley-Terry Win%.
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
  enemyLevel?: number | null;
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
    enemyLevel = null,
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

  const champProfiles = buildChampionProfilesFromComps(comps);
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
  const rawEnemyEffLevel = estimateEffectiveLevel(enemyLevel, stageTuple, enemyNorm.length);
  const effectiveEnemyLv =
    enemyLevel !== null
      ? rawEnemyEffLevel
      : level === null && friendlyNorm.length === enemyNorm.length
        ? myEffLevel
        : rawEnemyEffLevel;

  const myUnitItem = scoreSideUnitsAndItems({
    units: friendlyNorm,
    effectiveLevel: myEffLevel,
    inferredComp,
    champProfiles,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  });

  const enemyUnitItem = scoreSideUnitsAndItems({
    units: enemyNorm,
    effectiveLevel: effectiveEnemyLv,
    inferredComp: null,
    champProfiles,
    combatModel,
    itemStatsByApi,
    itemsCatalogByApi,
  });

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
    const coherenceBonus = inferredComp.coherenceRatio * (0.24 + compStrengthEdge * 0.42);
    myTraitsRaw += Math.max(0.05, coherenceBonus);
  }

  const enemyTraitsRaw = estimateEnemyTraitsMetaBaseline({
    enemyUnits: enemyNorm,
    effectiveEnemyLevel: effectiveEnemyLv,
    combatModel,
    catalogByApiLower: traitCatalogMap.byApiLower,
  });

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
    const k = clamp(rawK ? rawK * 1.08 : 0.27, 0.24, 0.30);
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
    friendlyUnits: toPublicTelemetryUnits(friendlyNorm),
    enemyUnits: toPublicTelemetryUnits(enemyNorm),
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
    stageTuple !== null &&
    (stageTuple.major < 2 || (stageTuple.major === 2 && stageTuple.round <= 1));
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
      cost: u.cost,
      championApi: u.championApi,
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
    comps: [...comps, ...(inferredComp ? [inferredComp] : [])],
  });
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
    let effectivePlacement = aug.avgPlacement - (aug.winRate - 12.5) * 0.005;
    let fitReason = 'Tỉ lệ thắng cao nhất đầu trận';

    if (!isContextualMidLate) {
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
        const deepBonus = boardTrait.numUnits >= 4 || boardTrait.style >= 2 ? -0.12 : 0;
        effectivePlacement += -0.45 + deepBonus;
        matchedTraitReason = `Hợp bài ${boardTrait.numUnits} ${boardTrait.name}`;
      } else if (compCoreTrait && inferredComp) {
        effectivePlacement -= 0.42;
        matchedTraitReason = `Hợp bài ${inferredComp.name}`;
      } else if (aug.category === 'trait') {
        effectivePlacement += isStage4Plus ? 0.62 : 0.55;
        penalizedOffTrait = true;
      }
    }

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
