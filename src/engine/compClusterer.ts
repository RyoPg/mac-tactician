import { AugmentAnalyzer } from './augmentAnalyzer';
import { buildVerifiedAnalytics, enrichCDragonFromMatches } from './verifiedAnalytics';
import {
  CDragonDatabase,
  ChampionMeta,
  CompTrait,
  CompUnit,
  ItemStat,
  MetaComp,
  MetaSnapshot,
  PlaystyleTag,
  RiotMatchDto,
  RiotParticipant,
  ServerRegion,
  TierGrade,
} from './types';

interface ParsedBoard {
  placement: number;
  level: number;
  unitWeights: Map<string, number>;
  unitStars: Map<string, number>;
  unitItems: Map<string, string[]>;
  activeTraits: Map<string, { numUnits: number; style: number }>;
  primaryCarries: string[];
}

interface BoardCluster {
  seedWeights: Map<string, number>;
  boards: ParsedBoard[];
  coreUnits: Set<string>;
}

function isTankRole(role?: string | null): boolean {
  if (!role) return false;
  const r = role.toLowerCase();
  return r.includes('tank');
}

function computeUnitBoardWeight(
  champ: ChampionMeta | undefined,
  starTier: number,
  itemCount: number
): number {
  const cost = champ?.cost ?? 2;
  const starScore = starTier >= 3 ? 3.4 : starTier === 2 ? 1.8 : 0.9;
  return itemCount * 2.4 + cost * 0.75 + starScore;
}

function weightedJaccard(a: Map<string, number>, b: Map<string, number>): number {
  let intersection = 0;
  let union = 0;
  const keys = new Set<string>([...a.keys(), ...b.keys()]);
  for (const k of keys) {
    const wa = a.get(k) ?? 0;
    const wb = b.get(k) ?? 0;
    intersection += Math.min(wa, wb);
    union += Math.max(wa, wb);
  }
  return union > 0 ? intersection / union : 0;
}

function setOverlapRatio(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const x of a) {
    if (b.has(x)) shared++;
  }
  return shared / Math.min(a.size, b.size);
}

function encodeTeamPlannerCode(units: CompUnit[], db: CDragonDatabase): string | null {
  const codes = units
    .map((u) => db.champions[u.apiName]?.teamPlannerCode)
    .filter((c): c is number => typeof c === 'number' && c > 0);
  if (codes.length < 4) return null;
  const padded = [...codes.slice(0, 10)];
  while (padded.length < 10) padded.push(0);
  const hex = padded.map((c) => c.toString(16).padStart(3, '0').toUpperCase()).join('');
  return `02${hex}TFTSet${db.activeSetNumber}`;
}

export class CompClusterer {
  private augmentAnalyzer = new AugmentAnalyzer();

  public buildSnapshot(params: {
    matches: RiotMatchDto[];
    cdragon: CDragonDatabase;
    patchVersion: string;
    regions: ServerRegion[];
    dataSource: 'riot_live' | 'bootstrap_demo';
    previousSnapshot?: MetaSnapshot | null;
  }): MetaSnapshot {
    const { matches, cdragon, patchVersion, regions, dataSource, previousSnapshot } = params;

    enrichCDragonFromMatches(cdragon, matches);

    const allBoards: ParsedBoard[] = [];
    for (const match of matches) {
      const setNum = match?.info?.tft_set_number || cdragon.activeSetNumber;
      const champDict = cdragon.allSetsChampions[setNum] || cdragon.champions;

      for (const p of match?.info?.participants || []) {
        const parsed = this.parseParticipantBoard(p, champDict, cdragon);
        if (parsed && parsed.unitWeights.size >= 5) {
          allBoards.push(parsed);
        }
      }
    }

    const totalMatches = matches.length;
    const totalBoards = allBoards.length;

    if (totalBoards === 0) {
      return {
        generatedAt: new Date().toISOString(),
        dataSource,
        patchVersion,
        setNumber: cdragon.activeSetNumber,
        setName: cdragon.activeSetName,
        totalMatchesAnalyzed: 0,
        totalBoardsAnalyzed: 0,
        regions,
        comps: [],
      };
    }

    // Phase 1: Form archetype seeds using Top-4 boards (high-cohesion endgame comps)
    const top4Boards = allBoards
      .filter((b) => b.placement <= 4)
      .sort((a, b) => a.placement - b.placement);

    const rawClusters: BoardCluster[] = [];
    const SEED_SIM_THRESHOLD = 0.52;

    for (const board of top4Boards) {
      let bestIdx = -1;
      let bestSim = 0;

      for (let i = 0; i < rawClusters.length; i++) {
        const sim = weightedJaccard(board.unitWeights, rawClusters[i].seedWeights);
        if (sim > bestSim) {
          bestSim = sim;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0 && bestSim >= SEED_SIM_THRESHOLD) {
        const cluster = rawClusters[bestIdx];
        cluster.boards.push(board);
        // Smoothly update centroid weights for first 25 boards
        if (cluster.boards.length <= 25) {
          const n = cluster.boards.length;
          for (const [unitId, w] of board.unitWeights.entries()) {
            const prev = cluster.seedWeights.get(unitId) ?? 0;
            cluster.seedWeights.set(unitId, prev + (w - prev) / n);
          }
        }
      } else {
        rawClusters.push({
          seedWeights: new Map(board.unitWeights),
          boards: [board],
          coreUnits: new Set(),
        });
      }
    }

    // Compute core units for candidate clusters with enough Top-4 appearances
    const minTop4Count =
      totalMatches >= 300
        ? Math.max(12, Math.floor(totalMatches * 0.007))
        : Math.max(3, Math.floor(totalMatches * 0.015));
    let viableClusters = rawClusters.filter((c) => c.boards.length >= minTop4Count);
    if (viableClusters.length === 0) {
      viableClusters = rawClusters.slice(0, 12);
    }

    for (const c of viableClusters) {
      c.coreUnits = this.extractCoreUnitSet(c.boards, 0.5);
      // Rebuild clean centroid from core units
      const cleanCentroid = new Map<string, number>();
      for (const b of c.boards) {
        for (const [u, w] of b.unitWeights) {
          cleanCentroid.set(u, (cleanCentroid.get(u) ?? 0) + w / c.boards.length);
        }
      }
      c.seedWeights = cleanCentroid;
    }

    // Phase 2: Agglomerative merge of overlapping clusters (>= 68% core unit overlap)
    viableClusters.sort((a, b) => b.boards.length - a.boards.length);
    const mergedClusters: BoardCluster[] = [];
    for (const candidate of viableClusters) {
      let merged = false;
      for (const target of mergedClusters) {
        const overlap = setOverlapRatio(candidate.coreUnits, target.coreUnits);
        const centroidSim = weightedJaccard(candidate.seedWeights, target.seedWeights);
        if (overlap >= 0.68 || centroidSim >= 0.64) {
          target.boards.push(...candidate.boards);
          target.coreUnits = this.extractCoreUnitSet(target.boards, 0.48);
          merged = true;
          break;
        }
      }
      if (!merged) {
        mergedClusters.push({
          seedWeights: new Map(candidate.seedWeights),
          boards: [], // Reset before Phase 3 full assignment (1..8 placements!)
          coreUnits: candidate.coreUnits,
        });
      }
    }

    // Phase 3: Assign ALL boards (Placements 1..8) to nearest archetype for unbiased Avg Place / Win%
    const ASSIGN_THRESHOLD = 0.42;
    for (const board of allBoards) {
      let bestCluster: BoardCluster | null = null;
      let bestSim = 0;
      for (const cluster of mergedClusters) {
        const sim = weightedJaccard(board.unitWeights, cluster.seedWeights);
        if (sim > bestSim) {
          bestSim = sim;
          bestCluster = cluster;
        }
      }
      if (bestCluster && bestSim >= ASSIGN_THRESHOLD) {
        bestCluster.boards.push(board);
      }
    }

    // Filter clusters with meaningful sample sizes (eliminates 2-7 game flukes on large datasets!)
    const minSample =
      totalMatches >= 300
        ? Math.max(24, Math.floor(totalMatches * 0.011))
        : Math.max(4, Math.floor(totalMatches * 0.025));
    const finalClusters = mergedClusters.filter((c) => c.boards.length >= minSample);

    // Previous snapshot map for trend delta calculation
    const prevById = new Map<string, MetaComp>();
    for (const pc of previousSnapshot?.comps || []) {
      prevById.set(pc.id, pc);
    }

    // Build MetaComp metrics
    const rawComps: MetaComp[] = finalClusters.map((cluster) =>
      this.summarizeCluster(cluster, totalMatches, cdragon, prevById)
    );

    // Assign Tier S / A / B / C / F based on Bayesian MetaScore distribution
    rawComps.sort((a, b) => a.bayesianScore - b.bayesianScore);
    this.assignTiers(rawComps);

    const finalComps = rawComps.slice(0, 28);

    // Guarantee 100% unique comp.id (React key integrity!) and unique human-readable comp.name
    const usedIds = new Set<string>();
    const usedNames = new Set<string>();
    for (let idx = 0; idx < finalComps.length; idx++) {
      const comp = finalComps[idx];
      if (usedIds.has(comp.id)) {
        const altTrait = comp.traits[1]?.apiName || comp.playstyle.replace(/\s+/g, '');
        let candId = `${comp.id}__${altTrait}`;
        if (usedIds.has(candId)) candId = `${comp.id}__${idx + 1}`;
        comp.id = candId;
      }
      usedIds.add(comp.id);

      if (usedNames.has(comp.name)) {
        const secondTrait = comp.traits.find(
          (t) => !comp.name.includes(t.name) && !(t.style === 3 && t.numUnits === 1)
        );
        const carryNames = comp.units
          .filter((u) => u.isCarry)
          .slice(0, 2)
          .map((u) => u.name)
          .join(' & ');
        let candName = secondTrait
          ? `${secondTrait.apiName === 'DA_KDA19' ? secondTrait.name : `${secondTrait.numUnits} ${secondTrait.name}`} — ${carryNames}`
          : `${comp.name} (${comp.playstyle})`;
        if (usedNames.has(candName)) {
          candName = `${comp.name} (${comp.playstyle})`;
        }
        if (usedNames.has(candName)) {
          candName = `${comp.name} #${idx + 1}`;
        }
        comp.name = candName;
      }
      usedNames.add(comp.name);
    }
    const augments = this.augmentAnalyzer.buildAugmentStats({
      cdragon,
      comps: finalComps,
      matches,
    });
    const verified = buildVerifiedAnalytics({ matches, cdragon });

    return {
      generatedAt: new Date().toISOString(),
      dataSource,
      patchVersion,
      setNumber: cdragon.activeSetNumber,
      setName: cdragon.activeSetName,
      totalMatchesAnalyzed: totalMatches,
      totalBoardsAnalyzed: totalBoards,
      regions,
      comps: finalComps,
      augments,
      unitStats: verified.unitStats,
      itemStats: verified.itemStats,
      traitStats: verified.traitStats,
      combatModel: verified.combatModel,
    };
  }

  private parseParticipantBoard(
    p: RiotParticipant,
    champDict: Record<string, ChampionMeta>,
    cdragon: CDragonDatabase
  ): ParsedBoard | null {
    if (!p || !Array.isArray(p.units) || p.units.length === 0) return null;

    const unitWeights = new Map<string, number>();
    const unitStars = new Map<string, number>();
    const unitItems = new Map<string, string[]>();
    const carryScores: Array<{ id: string; score: number }> = [];

    for (const u of p.units) {
      const unitId = u.character_id;
      if (!unitId) continue;
      const meta = champDict[unitId];
      // Skip non-champion summons/dummies not in playable dictionary if dictionary is populated
      if (Object.keys(champDict).length > 20 && !meta) continue;

      const validItems = (u.itemNames || []).filter(
        (it) => Boolean(cdragon.items[it]) && !it.toLowerCase().startsWith('da_component_')
      );
      const weight = computeUnitBoardWeight(meta, u.tier || 1, validItems.length);

      const prevWeight = unitWeights.get(unitId) ?? 0;
      if (weight > prevWeight) {
        unitWeights.set(unitId, weight);
        unitStars.set(unitId, u.tier || 1);
        unitItems.set(unitId, validItems);
      }

      if (validItems.length >= 2 && !isTankRole(meta?.role)) {
        carryScores.push({ id: unitId, score: weight });
      }
    }

    carryScores.sort((a, b) => b.score - a.score);

    const activeTraits = new Map<string, { numUnits: number; style: number }>();
    for (const tr of p.traits || []) {
      if (tr.style && tr.style >= 1 && tr.name) {
        activeTraits.set(tr.name, {
          numUnits: Number(tr.num_units || 1),
          style: Number(tr.style),
        });
      }
    }

    return {
      placement: Number(p.placement || 8),
      level: Number(p.level || 8),
      unitWeights,
      unitStars,
      unitItems,
      activeTraits,
      primaryCarries: carryScores.slice(0, 2).map((c) => c.id),
    };
  }

  private extractCoreUnitSet(boards: ParsedBoard[], minFreq: number): Set<string> {
    const counts = new Map<string, number>();
    for (const b of boards) {
      for (const u of b.unitWeights.keys()) {
        counts.set(u, (counts.get(u) ?? 0) + 1);
      }
    }
    const core = new Set<string>();
    for (const [u, cnt] of counts.entries()) {
      if (cnt / boards.length >= minFreq) {
        core.add(u);
      }
    }
    if (core.size < 4) {
      const top = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([u]) => u);
      for (const u of top) core.add(u);
    }
    return core;
  }

  private summarizeCluster(
    cluster: BoardCluster,
    totalMatches: number,
    cdragon: CDragonDatabase,
    prevById: Map<string, MetaComp>
  ): MetaComp {
    const boards = cluster.boards;
    const n = boards.length;

    let sumPlace = 0;
    let top4Count = 0;
    let winCount = 0;
    let sumLevel = 0;
    const dist = [0, 0, 0, 0, 0, 0, 0, 0];

    const unitPresence = new Map<string, number>();
    const unitTop4Count = new Map<string, number>();
    const unitTop4ThreeStar = new Map<string, number>();
    const unitItemTotalCount = new Map<string, number>();
    const perUnitItems = new Map<string, Map<string, { count: number; placeSum: number }>>();

    for (const b of boards) {
      const place = Math.min(8, Math.max(1, Math.round(b.placement)));
      sumPlace += place;
      sumLevel += b.level;
      dist[place - 1]++;
      if (place <= 4) top4Count++;
      if (place === 1) winCount++;

      for (const u of b.unitWeights.keys()) {
        unitPresence.set(u, (unitPresence.get(u) ?? 0) + 1);
        if (place <= 4) {
          unitTop4Count.set(u, (unitTop4Count.get(u) ?? 0) + 1);
          if ((b.unitStars.get(u) ?? 1) >= 3) {
            unitTop4ThreeStar.set(u, (unitTop4ThreeStar.get(u) ?? 0) + 1);
          }
        }

        const items = b.unitItems.get(u) || [];
        unitItemTotalCount.set(u, (unitItemTotalCount.get(u) ?? 0) + items.length);
        if (!perUnitItems.has(u)) perUnitItems.set(u, new Map());
        const itemMap = perUnitItems.get(u)!;
        const uniqueOnBoard = new Set(items);
        for (const it of uniqueOnBoard) {
          const stat = itemMap.get(it) || { count: 0, placeSum: 0 };
          stat.count += 1;
          stat.placeSum += place;
          itemMap.set(it, stat);
        }
      }
    }

    const avgPlacement = Number((sumPlace / n).toFixed(2));
    const avgLevel = Number((sumLevel / n).toFixed(1));
    const top4Rate = Number(((top4Count / n) * 100).toFixed(1));
    const winRate = Number(((winCount / n) * 100).toFixed(1));
    // Pick rate = average number of players playing this comp per 8-player lobby
    const pickRate = Number((n / Math.max(1, totalMatches)).toFixed(2));

    // Empirical Bayes smoothed placement toward global mean 4.50 (stronger prior K=28 on large datasets prevents small-sample outliers)
    const priorK = totalMatches >= 400 ? 28 : 14;
    const smoothedPlace = (sumPlace + priorK * 4.5) / (n + priorK);
    const bayesianScore = Number(
      (smoothedPlace - Math.min(0.18, pickRate * 0.12)).toFixed(4)
    );

    // Target board size (8 or 9 based on avgLevel)
    const targetUnitCount = avgLevel >= 8.6 ? 9 : 8;
    const sortedUnits = [...unitPresence.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, targetUnitCount);

    // Rank units by average items equipped to identify primary carries & main tank
    const itemizedRanking = sortedUnits
      .map(([uId, pres]) => {
        const meta = cdragon.champions[uId];
        const avgItems = (unitItemTotalCount.get(uId) ?? 0) / pres;
        return { uId, meta, pres, avgItems };
      })
      .sort((a, b) => b.avgItems - a.avgItems);

    const tankCandidates = itemizedRanking.filter((x) => isTankRole(x.meta?.role));
    const damageCandidates = itemizedRanking.filter((x) => !isTankRole(x.meta?.role));

    const carrySet = new Set<string>(damageCandidates.slice(0, 2).map((x) => x.uId));
    if (carrySet.size === 0 && itemizedRanking[0]) {
      carrySet.add(itemizedRanking[0].uId);
    }
    const mainTankId =
      tankCandidates[0]?.uId ||
      itemizedRanking.find((x) => !carrySet.has(x.uId))?.uId ||
      '';

    const compUnits: CompUnit[] = sortedUnits.map(([uId, pres]) => {
      const meta = cdragon.champions[uId] || {
        apiName: uId,
        name: uId.replace(/^TFT\d+_/, ''),
        cost: 1,
        traits: [],
        iconUrl: '',
        role: null,
        teamPlannerCode: null,
      };
      const top4Pres = Math.max(1, unitTop4Count.get(uId) ?? 1);
      const threeStars = unitTop4ThreeStar.get(uId) ?? 0;
      const threeStarRate = Number((threeStars / top4Pres).toFixed(2));
      const prioritizeThreeStar = meta.cost <= 3 && threeStarRate >= 0.35;

      const isCarry = carrySet.has(uId);
      const isMainTank = uId === mainTankId && !isCarry;

      const itemStatsMap = perUnitItems.get(uId) || new Map();
      const rankedItems: ItemStat[] = [...itemStatsMap.entries()]
        .filter(([, st]) => st.count >= Math.max(2, Math.floor(pres * 0.06)))
        .map(([itemApi, st]) => {
          const im = cdragon.items[itemApi];
          return {
            apiName: itemApi,
            name: im?.name || itemApi,
            iconUrl: im?.iconUrl || '',
            frequency: Number((st.count / pres).toFixed(2)),
            avgPlacement: Number((st.placeSum / st.count).toFixed(2)),
            count: st.count,
          };
        })
        .sort((a, b) => {
          // Balance popularity with placement performance
          const scoreA = a.frequency * 2.2 - a.avgPlacement * 0.12;
          const scoreB = b.frequency * 2.2 - b.avgPlacement * 0.12;
          return scoreB - scoreA;
        });

      return {
        apiName: uId,
        name: meta.name,
        cost: meta.cost,
        iconUrl: meta.iconUrl,
        traits: meta.traits,
        frequency: Number((pres / n).toFixed(2)),
        threeStarRate,
        prioritizeThreeStar,
        isCarry,
        isMainTank,
        bisItems: isCarry || isMainTank ? rankedItems.slice(0, 3) : [],
        altItems: isCarry || isMainTank ? rankedItems.slice(3, 7) : [],
      };
    });

    // Sort compUnits visually: Carries first, Main Tank next, then by cost descending
    compUnits.sort((a, b) => {
      if (a.isCarry !== b.isCarry) return a.isCarry ? -1 : 1;
      if (a.isMainTank !== b.isMainTank) return a.isMainTank ? -1 : 1;
      if (b.cost !== a.cost) return b.cost - a.cost;
      return b.frequency - a.frequency;
    });

    // Compute active traits: first from participant.traits across cluster boards (works even when DDragon omits champ.traits!),
    // falling back to standardized compUnits traits if needed.
    const traitBoardStats = new Map<
      string,
      { count: number; numUnitsSum: number; styleSum: number }
    >();
    for (const b of boards) {
      for (const [trApi, trInfo] of b.activeTraits.entries()) {
        const st = traitBoardStats.get(trApi) || { count: 0, numUnitsSum: 0, styleSum: 0 };
        st.count += 1;
        st.numUnitsSum += trInfo.numUnits;
        st.styleSum += trInfo.style;
        traitBoardStats.set(trApi, st);
      }
    }

    const compTraits: CompTrait[] = [];
    for (const [trApi, st] of traitBoardStats.entries()) {
      if (st.count / n < 0.4) continue;
      const trMeta = cdragon.traits[trApi];
      if (!trMeta) continue;
      const avgUnits = Math.max(1, Math.round(st.numUnitsSum / st.count));
      // For stack-based K/DA, count actual K/DA units in compUnits so badge shows real team size (e.g. 4 or 7 K/DA) instead of 16 fan stacks!
      const displayUnits =
        trApi === 'DA_KDA19'
          ? Math.max(
              3,
              compUnits.filter((u) => u.traits.includes(trMeta.name)).length
            )
          : avgUnits;
      compTraits.push({
        apiName: trMeta.apiName,
        name: trMeta.name,
        iconUrl: trMeta.iconUrl,
        numUnits: displayUnits,
        style: Math.max(1, Math.round(st.styleSum / st.count)),
      });
    }

    if (compTraits.length === 0) {
      const traitUnitCounts = new Map<string, number>();
      for (const u of compUnits) {
        for (const trName of u.traits) {
          traitUnitCounts.set(trName, (traitUnitCounts.get(trName) ?? 0) + 1);
        }
      }
      for (const [trName, count] of traitUnitCounts.entries()) {
        const trMeta = cdragon.traitsByName[trName];
        if (!trMeta) continue;
        let activeStyle = 0;
        let reachedMin = 0;
        for (const bp of trMeta.effects) {
          if (count >= bp.minUnits) {
            activeStyle = bp.style;
            reachedMin = bp.minUnits;
          }
        }
        if (activeStyle > 0) {
          compTraits.push({
            apiName: trMeta.apiName,
            name: trMeta.name,
            iconUrl: trMeta.iconUrl,
            numUnits: reachedMin || count,
            style: activeStyle,
          });
        }
      }
    }

    compTraits.sort((a, b) => {
      if (b.style !== a.style) return b.style - a.style;
      return b.numUnits - a.numUnits;
    });

    const playstyle = this.detectPlaystyle(compUnits, avgLevel);
    const carries = compUnits.filter((u) => u.isCarry).map((u) => u.apiName);

    // Deterministic comp ID from sorted top carries + top trait so trend tracking matches across syncs
    const topTraitSlug = compTraits[0]?.apiName || 'Flex';
    const carrySlug = [...carries].sort().join('_') || compUnits[0]?.apiName || 'Comp';
    const id = `${topTraitSlug}__${carrySlug}`;

    const headTrait =
      [...compTraits]
        .filter((t) => t.numUnits >= 2 && !(t.style === 3 && t.numUnits === 1))
        .sort((a, b) => {
          if (b.style !== a.style) return b.style - a.style;
          return b.numUnits - a.numUnits;
        })[0] || compTraits[0];
    const carryNames = compUnits
      .filter((u) => u.isCarry)
      .slice(0, 2)
      .map((u) => u.name)
      .join(' & ');
    const name = headTrait
      ? `${headTrait.numUnits} ${headTrait.name} — ${carryNames}`
      : `Đội hình ${carryNames}`;

    const prev = prevById.get(id);
    const trendDelta = prev
      ? Number((avgPlacement - prev.avgPlacement).toFixed(2))
      : undefined;

    return {
      id,
      name,
      tier: 'B',
      playstyle,
      avgPlacement,
      bayesianScore,
      top4Rate,
      winRate,
      pickRate,
      sampleCount: n,
      avgLevel,
      placementDistribution: dist,
      units: compUnits,
      traits: compTraits.slice(0, 7),
      carries,
      trendDelta,
      isNew: prevById.size > 0 && !prev,
      teamPlannerString: encodeTeamPlannerCode(compUnits, cdragon),
    };
  }

  private detectPlaystyle(units: CompUnit[], avgLevel: number): PlaystyleTag {
    const coreRerollUnits = units.filter(
      (u) => u.prioritizeThreeStar && (u.isCarry || u.isMainTank)
    );
    const hasHighCostPrimaryCarry = units.some((u) => u.isCarry && u.cost >= 4 && !u.prioritizeThreeStar);
    if (!hasHighCostPrimaryCarry && coreRerollUnits.length > 0) {
      if (coreRerollUnits.some((u) => u.cost === 1)) return 'Slow Roll Lv5';
      if (coreRerollUnits.some((u) => u.cost === 2)) return 'Slow Roll Lv6';
      if (coreRerollUnits.some((u) => u.cost === 3)) return 'Slow Roll Lv7';
    }
    const fiveCosts = units.filter((u) => u.cost >= 5 && u.frequency >= 0.45);
    if (avgLevel >= 8.65 || fiveCosts.length >= 3) return 'Fast 9';
    if (avgLevel >= 7.85) return 'Fast 8';
    return 'Standard Lv8';
  }

  private assignTiers(sortedComps: MetaComp[]): void {
    const total = sortedComps.length;
    if (total === 0) return;

    const maxSMinSamples =
      sortedComps.length > 0 && sortedComps[0].sampleCount >= 60 ? 80 : 8;
    for (let i = 0; i < total; i++) {
      const c = sortedComps[i];
      const pct = i / total;
      let tier: TierGrade;
      if (c.sampleCount >= maxSMinSamples && (c.bayesianScore <= 3.80 || pct < 0.20)) {
        tier = 'S';
      } else if (c.bayesianScore <= 4.15 || pct < 0.48) {
        tier = 'A';
      } else if (c.bayesianScore <= 4.48 || pct < 0.76) {
        tier = 'B';
      } else if (c.bayesianScore <= 4.78 || pct < 0.90 || total < 6) {
        tier = 'C';
      } else {
        tier = 'F';
      }
      c.tier = tier;
    }
  }
}
