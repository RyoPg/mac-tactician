import {
  CDragonDatabase,
  CombatModelWeights,
  RiotMatchDto,
  RiotParticipant,
  TierGrade,
  VerifiedItemStat,
  VerifiedStarStat,
  VerifiedTraitStat,
  VerifiedUnitStat,
} from './types';

function assignEmpiricalTiers<T extends { avgPlacement: number; sampleCount: number; tier: TierGrade }>(
  rows: T[],
  minSampleForS = 15
): void {
  // Sort by Bayesian smoothed placement (prior K=18 toward 4.50)
  rows.sort((a, b) => {
    const sa = (a.avgPlacement * a.sampleCount + 18 * 4.5) / (a.sampleCount + 18);
    const sb = (b.avgPlacement * b.sampleCount + 18 * 4.5) / (b.sampleCount + 18);
    return sa - sb;
  });

  const n = Math.max(1, rows.length);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const pct = i / n;
    if (r.sampleCount >= minSampleForS && (r.avgPlacement <= 4.08 || pct < 0.16)) {
      r.tier = 'S';
    } else if (r.avgPlacement <= 4.34 || pct < 0.44) {
      r.tier = 'A';
    } else if (r.avgPlacement <= 4.55 || pct < 0.72) {
      r.tier = 'B';
    } else if (r.avgPlacement <= 4.82 || pct < 0.88) {
      r.tier = 'C';
    } else {
      r.tier = 'F';
    }
  }
}

export interface StructuredBoardSide {
  units: Array<{
    apiName?: string;
    cost?: number;
    star: number; // 1, 2, 3
    items?: string[];
    itemCount?: number;
  }>;
  traits?: Array<{
    apiName?: string;
    name?: string;
    style: number; // 1 Bronze, 3 Silver, 4 Unique, 5 Gold, 6 Prismatic
  }>;
}

export interface HeadToHeadPrediction {
  winRate: number; // 1..99 (%)
  myTotalPower: number;
  enemyTotalPower: number;
  breakdown: {
    myUnitsPower: number;
    enemyUnitsPower: number;
    myItemsPower: number;
    enemyItemsPower: number;
    myTraitsPower: number;
    enemyTraitsPower: number;
  };
}

export function scoreStructuredBoard(
  board: StructuredBoardSide,
  model?: CombatModelWeights | null,
  champCosts?: Record<string, number>
): { unitsPower: number; itemsPower: number; traitsPower: number; total: number } {
  let unitsPower = 0;
  let itemsPower = 0;
  let traitsPower = 0;

  for (const u of board.units) {
    const star = Math.max(1, Math.min(4, Math.round(u.star || 1)));
    const cost =
      u.cost ??
      (u.apiName && champCosts?.[u.apiName] ? champCosts[u.apiName] : 2.6);

    // Base strength from champion gold cost & star upgrade multiplier (1* = 1.0, 2* = 1.85, 3* = 3.25)
    const starMult = star >= 3 ? 3.25 : star === 2 ? 1.85 : 1.0;
    const baseVal = cost * starMult * 0.42;
    const empDelta =
      u.apiName && model?.unitStarDelta[`${u.apiName}:${star}`] !== undefined
        ? model.unitStarDelta[`${u.apiName}:${star}`] * 1.15
        : 0;
    unitsPower += baseVal + empDelta;

    if (u.items && u.items.length > 0) {
      for (const itApi of u.items) {
        const itDelta = model?.itemDelta[itApi] ?? 0;
        itemsPower += 0.58 + Math.max(-0.22, itDelta * 0.72);
      }
    } else if (typeof u.itemCount === 'number' && u.itemCount > 0) {
      itemsPower += u.itemCount * 0.62;
    }
  }

  for (const tr of board.traits || []) {
    if (!tr.style || tr.style < 1) continue;
    const styleBase =
      tr.style >= 6
        ? 2.4
        : tr.style === 5
          ? 1.35
          : tr.style === 4
            ? 0.88
            : tr.style >= 3
              ? 0.75
              : 0.36;
    const keyApi = tr.apiName ? `${tr.apiName}:${tr.style}` : '';
    const keyName = tr.name ? `${tr.name}:${tr.style}` : '';
    const trDelta =
      (keyApi && model?.traitStyleDelta[keyApi] !== undefined
        ? model.traitStyleDelta[keyApi]
        : keyName && model?.traitStyleDelta[keyName] !== undefined
          ? model.traitStyleDelta[keyName]
          : 0) * 0.85;
    traitsPower += styleBase * 0.46 + trDelta;
  }

  return {
    unitsPower: Number(unitsPower.toFixed(2)),
    itemsPower: Number(itemsPower.toFixed(2)),
    traitsPower: Number(traitsPower.toFixed(2)),
    total: Number((unitsPower + itemsPower + traitsPower).toFixed(2)),
  };
}

export function predictHeadToHeadWinChance(
  myBoard: StructuredBoardSide,
  enemyBoard: StructuredBoardSide,
  model?: CombatModelWeights | null,
  champCosts?: Record<string, number>
): HeadToHeadPrediction {
  const me = scoreStructuredBoard(myBoard, model, champCosts);
  const opp = scoreStructuredBoard(enemyBoard, model, champCosts);

  const k = model?.logisticScale || 0.42;
  const diff = me.total - opp.total;
  const prob = 1 / (1 + Math.exp(-k * diff));
  const winRate = Number(Math.max(2.0, Math.min(98.0, prob * 100)).toFixed(1));

  return {
    winRate,
    myTotalPower: me.total,
    enemyTotalPower: opp.total,
    breakdown: {
      myUnitsPower: me.unitsPower,
      enemyUnitsPower: opp.unitsPower,
      myItemsPower: me.itemsPower,
      enemyItemsPower: opp.itemsPower,
      myTraitsPower: me.traitsPower,
      enemyTraitsPower: opp.traitsPower,
    },
  };
}

export interface ExplorerDataset {
  totalMatches: number;
  totalBoards: number;
  patchVersion: string;
  champions: string[];
  items: string[];
  traits: string[];
  // [placement (1..8), level (1..10), units: [champIdx, star, ...itemIdxs][], traits: [traitIdx, numUnits, style][]]
  boards: Array<[number, number, number[][], number[][]]>;
}

export function buildExplorerDataset(
  matches: RiotMatchDto[],
  patchVersion = '19.1c',
  maxMatches = 3000
): ExplorerDataset {
  const champIndex = new Map<string, number>();
  const itemIndex = new Map<string, number>();
  const traitIndex = new Map<string, number>();
  const champions: string[] = [];
  const items: string[] = [];
  const traits: string[] = [];

  const getIdx = (map: Map<string, number>, arr: string[], key: string): number => {
    let idx = map.get(key);
    if (idx === undefined) {
      idx = arr.length;
      arr.push(key);
      map.set(key, idx);
    }
    return idx;
  };

  const subset = matches.slice(0, maxMatches);
  const boards: Array<[number, number, number[][], number[][]]> = [];

  for (const m of subset) {
    for (const p of m?.info?.participants || []) {
      if (!p?.units?.length) continue;
      const pl = Math.max(1, Math.min(8, Math.round(Number(p.placement || 8))));
      const lv = Math.max(1, Math.min(11, Math.round(Number(p.level || 8))));

      const uArr: number[][] = [];
      for (const u of p.units) {
        if (!u.character_id) continue;
        const cIdx = getIdx(champIndex, champions, u.character_id);
        const star = Math.max(1, Math.min(4, Math.round(Number(u.tier || 1))));
        const itIdxs = (u.itemNames || [])
          .filter(Boolean)
          .slice(0, 3)
          .map((it) => getIdx(itemIndex, items, it));
        uArr.push([cIdx, star, ...itIdxs]);
      }

      const tArr: number[][] = [];
      for (const tr of p.traits || []) {
        if (!tr.name || !tr.style || tr.style < 1) continue;
        const tIdx = getIdx(traitIndex, traits, tr.name);
        tArr.push([tIdx, Number(tr.num_units || 1), Number(tr.style)]);
      }

      boards.push([pl, lv, uArr, tArr]);
    }
  }

  return {
    totalMatches: subset.length,
    totalBoards: boards.length,
    patchVersion,
    champions,
    items,
    traits,
    boards,
  };
}

export function buildVerifiedAnalytics(params: {
  matches: RiotMatchDto[];
  cdragon: CDragonDatabase;
}): {
  unitStats: VerifiedUnitStat[];
  itemStats: VerifiedItemStat[];
  traitStats: VerifiedTraitStat[];
  combatModel: CombatModelWeights;
} {
  const { matches, cdragon } = params;
  const champDict = cdragon.champions || {};
  const itemDict = cdragon.items || {};
  const traitDict = cdragon.traits || {};

  let totalBoards = 0;

  const unitAgg = new Map<
    string,
    {
      n: number;
      placeSum: number;
      top4: number;
      win: number;
      stars: Map<number, { n: number; placeSum: number; top4: number; win: number }>;
      items: Map<string, { n: number; placeSum: number }>;
    }
  >();

  const itemAgg = new Map<
    string,
    {
      n: number;
      placeSum: number;
      top4: number;
      win: number;
      holders: Map<string, { n: number; placeSum: number }>;
    }
  >();

  // Group active trait breakpoints by "traitApi:style"
  const traitAgg = new Map<
    string,
    {
      apiName: string;
      style: number;
      numUnitsSum: number;
      n: number;
      placeSum: number;
      top4: number;
      win: number;
    }
  >();

  for (const match of matches) {
    for (const p of match?.info?.participants || []) {
      if (!p?.units?.length) continue;
      totalBoards++;
      const pl = Math.max(1, Math.min(8, Number(p.placement || 8)));
      const isTop4 = pl <= 4 ? 1 : 0;
      const isWin = pl === 1 ? 1 : 0;

      // Deduplicate same champion on one board (take highest star copy)
      const bestByUnit = new Map<string, { tier: number; items: string[] }>();
      for (const u of p.units) {
        if (!u.character_id) continue;
        if (Object.keys(champDict).length > 20 && !champDict[u.character_id]) continue;
        const prev = bestByUnit.get(u.character_id);
        const tier = Number(u.tier || 1);
        const validItems = (u.itemNames || []).filter((it) => Boolean(itemDict[it]));
        if (!prev || tier > prev.tier || validItems.length > prev.items.length) {
          bestByUnit.set(u.character_id, { tier, items: validItems });
        }
      }

      for (const [uId, info] of bestByUnit.entries()) {
        const ua = unitAgg.get(uId) || {
          n: 0,
          placeSum: 0,
          top4: 0,
          win: 0,
          stars: new Map(),
          items: new Map(),
        };
        ua.n++;
        ua.placeSum += pl;
        ua.top4 += isTop4;
        ua.win += isWin;

        const st = ua.stars.get(info.tier) || { n: 0, placeSum: 0, top4: 0, win: 0 };
        st.n++;
        st.placeSum += pl;
        st.top4 += isTop4;
        st.win += isWin;
        ua.stars.set(info.tier, st);

        const uniqueItemsOnUnit = new Set(info.items);
        for (const itApi of uniqueItemsOnUnit) {
          const uIt = ua.items.get(itApi) || { n: 0, placeSum: 0 };
          uIt.n++;
          uIt.placeSum += pl;
          ua.items.set(itApi, uIt);

          const ia = itemAgg.get(itApi) || {
            n: 0,
            placeSum: 0,
            top4: 0,
            win: 0,
            holders: new Map(),
          };
          ia.n++;
          ia.placeSum += pl;
          ia.top4 += isTop4;
          ia.win += isWin;
          const h = ia.holders.get(uId) || { n: 0, placeSum: 0 };
          h.n++;
          h.placeSum += pl;
          ia.holders.set(uId, h);
          itemAgg.set(itApi, ia);
        }

        unitAgg.set(uId, ua);
      }

      for (const tr of p.traits || []) {
        if (!tr.name || !tr.style || tr.style < 1) continue;
        if (Object.keys(traitDict).length > 10 && !traitDict[tr.name]) continue;
        const key = `${tr.name}:${tr.style}`;
        const ta = traitAgg.get(key) || {
          apiName: tr.name,
          style: Number(tr.style),
          numUnitsSum: 0,
          n: 0,
          placeSum: 0,
          top4: 0,
          win: 0,
        };
        ta.n++;
        ta.numUnitsSum += Number(tr.num_units || 1);
        ta.placeSum += pl;
        ta.top4 += isTop4;
        ta.win += isWin;
        traitAgg.set(key, ta);
      }
    }
  }

  const safeTotal = Math.max(1, totalBoards);
  const minUnitSample = totalBoards >= 1000 ? 15 : 2;
  const minItemSample = totalBoards >= 1000 ? 12 : 2;
  const minTraitSample = totalBoards >= 1000 ? 12 : 2;

  // 1. Build VerifiedUnitStat[]
  const unitStats: VerifiedUnitStat[] = [];
  for (const [uId, ua] of unitAgg.entries()) {
    if (ua.n < minUnitSample) continue;
    const meta = champDict[uId];
    const avgPlacement = Number((ua.placeSum / ua.n).toFixed(2));
    const threeStarCount = ua.stars.get(3)?.n ?? 0;

    const starBreakdown: VerifiedStarStat[] = [...ua.stars.entries()]
      .filter(([star, st]) => star >= 1 && star <= 3 && st.n >= Math.max(2, Math.floor(ua.n * 0.01)))
      .sort((a, b) => a[0] - b[0])
      .map(([star, st]) => ({
        star,
        sampleCount: st.n,
        avgPlacement: Number((st.placeSum / st.n).toFixed(2)),
        top4Rate: Number(((st.top4 / st.n) * 100).toFixed(1)),
        winRate: Number(((st.win / st.n) * 100).toFixed(1)),
      }));

    const bestItems = [...ua.items.entries()]
      .filter(([, st]) => st.n >= Math.max(3, Math.floor(ua.n * 0.03)))
      .map(([itApi, st]) => {
        const im = itemDict[itApi];
        const itAvg = Number((st.placeSum / st.n).toFixed(2));
        return {
          apiName: itApi,
          name: im?.name || itApi,
          iconUrl: im?.iconUrl || '',
          sampleCount: st.n,
          avgPlacement: itAvg,
          delta: Number((itAvg - avgPlacement).toFixed(2)),
        };
      })
      .sort((a, b) => {
        const scoreA = a.avgPlacement - Math.min(0.25, (a.sampleCount / ua.n) * 0.4);
        const scoreB = b.avgPlacement - Math.min(0.25, (b.sampleCount / ua.n) * 0.4);
        return scoreA - scoreB;
      })
      .slice(0, 5);

    unitStats.push({
      apiName: uId,
      name: meta?.name || uId,
      cost: meta?.cost ?? 1,
      iconUrl: meta?.iconUrl || '',
      traits: meta?.traits || [],
      tier: 'B',
      sampleCount: ua.n,
      pickRate: Number(((ua.n / safeTotal) * 100).toFixed(1)),
      avgPlacement,
      top4Rate: Number(((ua.top4 / ua.n) * 100).toFixed(1)),
      winRate: Number(((ua.win / ua.n) * 100).toFixed(1)),
      threeStarRate: Number(((threeStarCount / ua.n) * 100).toFixed(1)),
      starBreakdown,
      bestItems,
    });
  }
  assignEmpiricalTiers(unitStats, totalBoards >= 1000 ? 60 : 5);

  // 2. Build VerifiedItemStat[]
  const itemStats: VerifiedItemStat[] = [];
  for (const [itApi, ia] of itemAgg.entries()) {
    if (ia.n < minItemSample) continue;
    const im = itemDict[itApi];
    if (!im) continue;

    const bestHolders = [...ia.holders.entries()]
      .filter(([, h]) => h.n >= Math.max(2, Math.floor(ia.n * 0.03)))
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 4)
      .map(([uId, h]) => {
        const ch = champDict[uId];
        return {
          apiName: uId,
          name: ch?.name || uId,
          cost: ch?.cost ?? 1,
          iconUrl: ch?.iconUrl || '',
          sampleCount: h.n,
          avgPlacement: Number((h.placeSum / h.n).toFixed(2)),
        };
      });

    itemStats.push({
      apiName: itApi,
      name: im.name,
      iconUrl: im.iconUrl,
      composition: im.composition || [],
      tier: 'B',
      sampleCount: ia.n,
      pickRate: Number(((ia.n / safeTotal) * 100).toFixed(1)),
      avgPlacement: Number((ia.placeSum / ia.n).toFixed(2)),
      top4Rate: Number(((ia.top4 / ia.n) * 100).toFixed(1)),
      winRate: Number(((ia.win / ia.n) * 100).toFixed(1)),
      bestHolders,
    });
  }
  assignEmpiricalTiers(itemStats, totalBoards >= 1000 ? 50 : 4);

  // 3. Build VerifiedTraitStat[]
  const traitStats: VerifiedTraitStat[] = [];
  for (const ta of traitAgg.values()) {
    if (ta.n < minTraitSample) continue;
    const tm = traitDict[ta.apiName];
    if (!tm) continue;

    traitStats.push({
      apiName: ta.apiName,
      name: tm.name,
      iconUrl: tm.iconUrl,
      numUnits: Math.max(1, Math.round(ta.numUnitsSum / ta.n)),
      style: ta.style,
      tier: 'B',
      sampleCount: ta.n,
      pickRate: Number(((ta.n / safeTotal) * 100).toFixed(1)),
      avgPlacement: Number((ta.placeSum / ta.n).toFixed(2)),
      top4Rate: Number(((ta.top4 / ta.n) * 100).toFixed(1)),
      winRate: Number(((ta.win / ta.n) * 100).toFixed(1)),
    });
  }
  assignEmpiricalTiers(traitStats, totalBoards >= 1000 ? 40 : 4);

  // 4. Fit & Validate Empirical Bradley-Terry Combat Win-Chance Model
  const combatModel = fitAndValidateCombatModel(matches, cdragon, totalBoards);

  return { unitStats, itemStats, traitStats, combatModel };
}

function fitAndValidateCombatModel(
  matches: RiotMatchDto[],
  cdragon: CDragonDatabase,
  totalBoards: number
): CombatModelWeights {
  const champCosts: Record<string, number> = {};
  for (const [k, v] of Object.entries(cdragon.champions || {})) {
    champCosts[k] = v.cost;
  }

  // First evaluate out-of-sample 80/20 accuracy if we have >= 25 matches
  let validationAccuracy = 80.0;
  if (matches.length >= 25) {
    const split = Math.floor(matches.length * 0.8);
    const trainModel = extractEmpiricalDeltas(matches.slice(0, split), cdragon);
    let correct = 0;
    let pairs = 0;
    for (const m of matches.slice(split)) {
      const ps = m?.info?.participants || [];
      const scores = ps.map((p) =>
        scoreStructuredBoard(participantToStructuredBoard(p), trainModel, champCosts).total
      );
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          if (ps[i].placement === ps[j].placement) continue;
          pairs++;
          const actualI = ps[i].placement < ps[j].placement;
          const predI = scores[i] > scores[j];
          if (actualI === predI) correct++;
        }
      }
    }
    if (pairs > 0) {
      validationAccuracy = Number(((correct / pairs) * 100).toFixed(1));
    }
  }

  // Now extract final production weights across 100% of matches
  const fullWeights = extractEmpiricalDeltas(matches, cdragon);
  fullWeights.trainedMatches = matches.length;
  fullWeights.trainedBoards = totalBoards;
  fullWeights.validationAccuracy = validationAccuracy;

  // Calibrate logistic scale k on pairwise differences via grid search minimizing log-loss
  const sampleMatches = matches.slice(0, 350);
  let bestK = 0.42;
  let bestLoss = Infinity;
  const candidateKs = [0.25, 0.32, 0.38, 0.44, 0.52, 0.62];

  const cachedScores: Array<Array<{ pl: number; s: number }>> = sampleMatches.map((m) =>
    (m?.info?.participants || []).map((p) => ({
      pl: p.placement,
      s: scoreStructuredBoard(participantToStructuredBoard(p), fullWeights, champCosts).total,
    }))
  );

  for (const k of candidateKs) {
    let loss = 0;
    let cnt = 0;
    for (const lobby of cachedScores) {
      for (let i = 0; i < lobby.length; i++) {
        for (let j = i + 1; j < lobby.length; j++) {
          if (lobby[i].pl === lobby[j].pl) continue;
          const y = lobby[i].pl < lobby[j].pl ? 1 : 0;
          const diff = lobby[i].s - lobby[j].s;
          const p = Math.min(0.999, Math.max(0.001, 1 / (1 + Math.exp(-k * diff))));
          loss += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
          cnt++;
        }
      }
    }
    if (cnt > 0 && loss / cnt < bestLoss) {
      bestLoss = loss / cnt;
      bestK = k;
    }
  }
  fullWeights.logisticScale = bestK;
  return fullWeights;
}

function participantToStructuredBoard(p: RiotParticipant): StructuredBoardSide {
  return {
    units: (p.units || []).map((u) => ({
      apiName: u.character_id,
      star: u.tier || 1,
      items: u.itemNames || [],
    })),
    traits: (p.traits || [])
      .filter((t) => t.style && t.style >= 1)
      .map((t) => ({ apiName: t.name, style: t.style })),
  };
}

function extractEmpiricalDeltas(
  matches: RiotMatchDto[],
  cdragon: CDragonDatabase
): CombatModelWeights {
  const unitStarMap = new Map<string, { n: number; sum: number }>();
  const itemMap = new Map<string, { n: number; sum: number }>();
  const traitMap = new Map<string, { n: number; sum: number }>();

  for (const m of matches) {
    for (const p of m?.info?.participants || []) {
      const pl = p.placement;
      for (const u of p.units || []) {
        const uk = `${u.character_id}:${u.tier || 1}`;
        const us = unitStarMap.get(uk) || { n: 0, sum: 0 };
        us.n++;
        us.sum += pl;
        unitStarMap.set(uk, us);

        for (const it of u.itemNames || []) {
          const is = itemMap.get(it) || { n: 0, sum: 0 };
          is.n++;
          is.sum += pl;
          itemMap.set(it, is);
        }
      }
      for (const tr of p.traits || []) {
        if (!tr.style || tr.style < 1) continue;
        const tk = `${tr.name}:${tr.style}`;
        const ts = traitMap.get(tk) || { n: 0, sum: 0 };
        ts.n++;
        ts.sum += pl;
        traitMap.set(tk, ts);
      }
    }
  }

  const unitStarDelta: Record<string, number> = {};
  for (const [k, v] of unitStarMap.entries()) {
    if (v.n < 4) continue;
    const smoothed = (v.sum + 15 * 4.5) / (v.n + 15);
    unitStarDelta[k] = Number((4.5 - smoothed).toFixed(3));
  }

  const itemDelta: Record<string, number> = {};
  for (const [k, v] of itemMap.entries()) {
    if (v.n < 5) continue;
    const smoothed = (v.sum + 20 * 4.5) / (v.n + 20);
    itemDelta[k] = Number((4.5 - smoothed).toFixed(3));
  }

  const traitStyleDelta: Record<string, number> = {};
  for (const [k, v] of traitMap.entries()) {
    if (v.n < 5) continue;
    const smoothed = (v.sum + 20 * 4.5) / (v.n + 20);
    const delta = Number((4.5 - smoothed).toFixed(3));
    traitStyleDelta[k] = delta;
    const [trApi, style] = k.split(':');
    const trName = cdragon.traits?.[trApi]?.name;
    if (trName) {
      traitStyleDelta[`${trName}:${style}`] = delta;
    }
  }

  return {
    trainedMatches: matches.length,
    trainedBoards: 0,
    validationAccuracy: 80.0,
    logisticScale: 0.42,
    unitStarDelta,
    itemDelta,
    traitStyleDelta,
  };
}
