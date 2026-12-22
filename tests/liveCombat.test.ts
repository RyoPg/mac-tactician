import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  detectCombatPhaseFromOcr,
  DetectedAugmentHit,
  estimateLiveCombatWinChance,
  evaluateLiveCombat,
  inferClosestMetaComp,
  mergeDetectedTraits,
  OcrTextBox,
  parseStageAndLevelFromOcr,
  rankContextualAugments,
} from '../src/engine/augmentMatcher';
import { AugmentStat, ItemMeta, MetaSnapshot, TraitMeta } from '../src/engine/types';
import { ExplorerDataset } from '../src/engine/verifiedAnalytics';

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const realSnapshot: MetaSnapshot = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'comps.json'), 'utf-8')
);
const realCatalog: { traits: TraitMeta[]; items: ItemMeta[]; components: ItemMeta[] } = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'catalog.json'), 'utf-8')
);
const realExplorer: ExplorerDataset = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'explorer_boards.json'), 'utf-8')
);

const allCatalogItems: ItemMeta[] = [
  ...(realCatalog.items || []),
  ...(realCatalog.components || []),
];

test('parseStageAndLevelFromOcr extracts top-bar Stage (2-1..7-6) and bottom-HUD Level (Cấp 3..10)', () => {
  const boxes: OcrTextBox[] = [
    { text: 'Ti le thang 68.4%', x: 0.45, y: 0.06, width: 0.12, height: 0.03 },
    { text: 'Vòng 4-2', x: 0.42, y: 0.03, width: 0.08, height: 0.03 },
    { text: 'Cấp 8', x: 0.12, y: 0.88, width: 0.07, height: 0.03 },
    { text: 'Mua XP', x: 0.14, y: 0.93, width: 0.08, height: 0.03 },
  ];
  const parsed = parseStageAndLevelFromOcr(boxes);
  assert.equal(parsed.stage, '4-2');
  assert.equal(parsed.level, 8);

  const earlyBoxes: OcrTextBox[] = [
    { text: '2-1', x: 0.44, y: 0.025, width: 0.05, height: 0.025 },
    { text: 'Cap 4', x: 0.10, y: 0.86, width: 0.06, height: 0.03 },
  ];
  const parsedEarly = parseStageAndLevelFromOcr(earlyBoxes);
  assert.equal(parsedEarly.stage, '2-1');
  assert.equal(parsedEarly.level, 4);
});

test('mergeDetectedTraits & detectCombatPhaseFromOcr capture collapsed CV traits and active combat without text traits', () => {
  // 1. Collapsed left-sidebar during combat: zero text trait boxes, CV icon templates matched 6 Vệ Sĩ (Gold style=4) + 2 EDM (style=4)
  const combatCollapsedBoxes: OcrTextBox[] = [
    { text: '4-5', x: 0.44, y: 0.03, width: 0.04, height: 0.02 },
    { text: 'Cấp 8', x: 0.11, y: 0.89, width: 0.06, height: 0.03 },
  ];

  const mergedCollapsed = mergeDetectedTraits({
    boxes: combatCollapsedBoxes,
    detectedTraits: [
      { apiName: 'DA_Bodyguard19', style: 4 },
      { apiName: 'DA_EDM19', style: 4, count: 2 },
    ],
    traitsCatalog: realCatalog.traits,
    traitStats: realSnapshot.traitStats,
    comps: realSnapshot.comps,
  });

  assert.equal(mergedCollapsed.length, 2);
  const bodyguard = mergedCollapsed.find((t) => t.apiName === 'DA_Bodyguard19');
  assert.ok(bodyguard);
  assert.equal(bodyguard.name, 'Vệ Sĩ');
  assert.equal(bodyguard.style, 4);
  assert.ok(bodyguard.numUnits >= 6);

  // 2. Separate row count box ("6" + "Ve Si") merged with CV badge + inactive fraction ("1/2 Phap Su") ignored
  const mixedBoxes: OcrTextBox[] = [
    { text: '6', x: 0.02, y: 0.28, width: 0.02, height: 0.02 },
    { text: 'Ve Si', x: 0.05, y: 0.282, width: 0.07, height: 0.02 },
    { text: '1/2 Pháp Sư', x: 0.04, y: 0.42, width: 0.09, height: 0.02 },
  ];
  const mergedMixed = mergeDetectedTraits({
    boxes: mixedBoxes,
    detectedTraits: [{ apiName: 'DA_Bodyguard19', style: 2 }],
    traitsCatalog: realCatalog.traits,
    comps: realSnapshot.comps,
  });
  assert.equal(mergedMixed.length, 1);
  assert.equal(mergedMixed[0].apiName, 'DA_Bodyguard19');
  assert.equal(mergedMixed[0].numUnits, 6);
  assert.equal(mergedMixed[0].style, 4);

  // 3. Combat phase detection works even when traits=[] (collapsed sidebar) if friendly >= 1, enemy >= 2, shop HUD visible, enemyHpStripes >= 9
  const inCombatWhenCollapsed = detectCombatPhaseFromOcr(combatCollapsedBoxes, {
    hasMatchedTraits: false,
    friendlyUnitsCount: 6,
    enemyUnitsCount: 6,
    enemyHpStripes: 10,
  });
  assert.equal(inCombatWhenCollapsed, true);
});

test('Multi-signal Win% increases strictly and monotonically with star upgrades, BIS items, carry item stacking, trait breakpoints, and Meta Comp synergy', () => {
  const combatHudBoxes: OcrTextBox[] = [
    { text: '4-3', x: 0.44, y: 0.03, width: 0.05, height: 0.025 },
    { text: 'Cấp 8', x: 0.12, y: 0.88, width: 0.06, height: 0.03 },
  ];

  const fixedEnemy = [
    { star: 2, itemCount: 2, itemApis: ['DA_InfinityEdge', 'DA_BrambleVest'] },
    { star: 2, itemCount: 1, itemApis: ['DA_WarmogsArmor'] },
    { star: 2, itemCount: 0, itemApis: [] },
    { star: 1, itemCount: 0, itemApis: [] },
    { star: 1, itemCount: 0, itemApis: [] },
    { star: 1, itemCount: 0, itemApis: [] },
  ];

  // Test both WITH Explorer KNN calibration (22,745 real Set 19 boards) and WITHOUT (pure Bradley-Terry fallback)
  for (const explorer of [null, realExplorer]) {
    const evalBoard = (params: {
      friendlyUnits: Array<{ star: number; itemCount: number; itemApis?: string[] }>;
      enemyUnits?: Array<{ star: number; itemCount: number; itemApis?: string[] }>;
      detectedTraits?: Array<{ apiName: string; style: number; count?: number }>;
    }) =>
      evaluateLiveCombat({
        boxes: combatHudBoxes,
        friendlyUnits: params.friendlyUnits,
        enemyUnits: params.enemyUnits ?? fixedEnemy,
        detectedTraits: params.detectedTraits ?? [{ apiName: 'DA_Bodyguard19', style: 2, count: 4 }],
        comps: realSnapshot.comps,
        traitsCatalog: realCatalog.traits,
        itemsCatalog: allCatalogItems,
        itemStats: realSnapshot.itemStats,
        traitStats: realSnapshot.traitStats,
        combatModel: realSnapshot.combatModel,
        explorerDataset: explorer,
      });

    // 1. Star Upgrades: all 1★ < mixed 2★ < primary carry 3★
    const star1 = evalBoard({
      friendlyUnits: [
        { star: 1, itemCount: 2, itemApis: ['DA_GargoyleStoneplate', 'DA_WarmogsArmor'] },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
      ],
    });
    const star2 = evalBoard({
      friendlyUnits: [
        { star: 2, itemCount: 2, itemApis: ['DA_GargoyleStoneplate', 'DA_WarmogsArmor'] },
        { star: 2, itemCount: 0 },
        { star: 2, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
      ],
    });
    const star3 = evalBoard({
      friendlyUnits: [
        { star: 3, itemCount: 2, itemApis: ['DA_GargoyleStoneplate', 'DA_WarmogsArmor'] },
        { star: 2, itemCount: 0 },
        { star: 2, itemCount: 0 },
        { star: 2, itemCount: 0 },
        { star: 1, itemCount: 0 },
        { star: 1, itemCount: 0 },
      ],
    });

    assert.ok(
      star1.winRate! < star2.winRate! && star2.winRate! < star3.winRate!,
      `Expected monotonic star Win%: 1★(${star1.winRate}) < 2★(${star2.winRate}) < 3★(${star3.winRate})`
    );

    // 2. Item Quality & BIS Synergy: 0 items < raw components < off-comp completed < exact BIS < Radiant BIS
    const bodyguardComp = realSnapshot.comps.find((c) => c.id.startsWith('DA_Bodyguard19'));
    assert.ok(bodyguardComp, 'Real snapshot should contain 6 Vệ Sĩ comp');
    const compBis = bodyguardComp.units
      .filter((u) => u.isCarry || u.isMainTank)
      .flatMap((u) => u.bisItems.map((b) => b.apiName))
      .slice(0, 3);
    assert.ok(compBis.length >= 2);

    const traits6Bodyguard = [
      { apiName: 'DA_Bodyguard19', style: 4, count: 6 },
      { apiName: 'DA_EDM19', style: 4, count: 2 },
    ];

    const noItems = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });
    const rawComponents = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        {
          star: 2,
          itemCount: 3,
          itemApis: ['DA_Component_BFSword', 'DA_Component_Spatula', 'DA_Component_NeedlesslyLargeRod'],
        },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });
    const exactBisItems = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        { star: 2, itemCount: compBis.length, itemApis: compBis },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });
    const radiantCarryItems = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        {
          star: 2,
          itemCount: 3,
          itemApis: ['DA_TitansResolve_Radiant', 'DA_SteraksGageRadiant', compBis[0]],
        },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 2, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });

    assert.equal(exactBisItems.inferredComp?.comp.id, bodyguardComp.id);
    assert.ok(
      noItems.winRate! < rawComponents.winRate! &&
        rawComponents.winRate! < exactBisItems.winRate! &&
        exactBisItems.winRate! < radiantCarryItems.winRate!,
      `Expected monotonic item Win%: none(${noItems.winRate}) < components(${rawComponents.winRate}) < BIS(${exactBisItems.winRate}) < Radiant(${radiantCarryItems.winRate})`
    );

    // 3. Multiplicative Carry Star + Stack Scaling:
    // 3 BIS items stacked on a 3★ carry beats scattering those exact same 3 items across three 1★ trait bots!
    const threeItemsToTest = compBis.length >= 3 ? compBis : ['DA_InfinityEdge', 'DA_Bloodthirster', 'DA_GargoyleStoneplate'];
    const scatteredOnOneStars = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        { star: 3, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 1, itemApis: [threeItemsToTest[0]] },
        { star: 1, itemCount: 1, itemApis: [threeItemsToTest[1]] },
        { star: 1, itemCount: 1, itemApis: [threeItemsToTest[2]] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });
    const stackedOnThreeStarCarry = evalBoard({
      detectedTraits: traits6Bodyguard,
      friendlyUnits: [
        { star: 3, itemCount: 3, itemApis: threeItemsToTest },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
        { star: 1, itemCount: 0, itemApis: [] },
      ],
    });

    assert.ok(
      stackedOnThreeStarCarry.breakdown.myItemsPower >
        scatteredOnOneStars.breakdown.myItemsPower * 1.5,
      `Expected stacked 3★ carry itemsPower (${stackedOnThreeStarCarry.breakdown.myItemsPower}) >> scattered 1★ itemsPower (${scatteredOnOneStars.breakdown.myItemsPower})`
    );
    assert.ok(stackedOnThreeStarCarry.winRate! > scatteredOnOneStars.winRate!);

    // 4. Active Trait Breakpoints strictly monotonic (even when end-of-game traitStyleDelta has negative Silver delta!)
    const baseUnits = [
      { star: 2, itemCount: 2, itemApis: ['DA_GargoyleStoneplate', 'DA_Bloodthirster'] },
      { star: 2, itemCount: 1, itemApis: ['DA_WarmogsArmor'] },
      { star: 2, itemCount: 0 },
      { star: 1, itemCount: 0 },
      { star: 1, itemCount: 0 },
      { star: 1, itemCount: 0 },
    ];
    const trNone = evalBoard({ friendlyUnits: baseUnits, detectedTraits: [] });
    const trBronze = evalBoard({
      friendlyUnits: baseUnits,
      detectedTraits: [{ apiName: 'DA_Bodyguard19', style: 1, count: 2 }],
    });
    const trSilver = evalBoard({
      friendlyUnits: baseUnits,
      detectedTraits: [{ apiName: 'DA_Bodyguard19', style: 2, count: 4 }],
    });
    const trGold = evalBoard({
      friendlyUnits: baseUnits,
      detectedTraits: [{ apiName: 'DA_Bodyguard19', style: 4, count: 6 }],
    });
    const trGoldWithMetaComp = evalBoard({
      friendlyUnits: baseUnits,
      detectedTraits: [
        { apiName: 'DA_Bodyguard19', style: 4, count: 6 },
        { apiName: 'DA_EDM19', style: 4, count: 2 },
        { apiName: 'DA_Seraphine19_SuperstarTrait', style: 3, count: 1 },
      ],
    });

    assert.ok(
      trNone.winRate! < trBronze.winRate! &&
        trBronze.winRate! < trSilver.winRate! &&
        trSilver.winRate! < trGold.winRate! &&
        trGold.winRate! < trGoldWithMetaComp.winRate!,
      `Expected monotonic trait & comp Win%: 0(${trNone.winRate}) < Bronze(${trBronze.winRate}) < Silver(${trSilver.winRate}) < Gold(${trGold.winRate}) < Full S-Comp(${trGoldWithMetaComp.winRate})`
    );

    // 5. Spotting an Emblem on an enemy unit increases enemyTraitsMetaPower and lowers our Win%
    const vsEnemyWithEmblem = evalBoard({
      friendlyUnits: baseUnits,
      detectedTraits: [{ apiName: 'DA_Bodyguard19', style: 4, count: 6 }],
      enemyUnits: [
        {
          star: 2,
          itemCount: 3,
          itemApis: ['DA_InfinityEdge', 'DA_BrambleVest', 'DA_Manager19_Emblem'],
        },
        ...fixedEnemy.slice(1),
      ],
    });
    assert.ok(
      vsEnemyWithEmblem.breakdown.enemyTraitsMetaPower > trGold.breakdown.enemyTraitsMetaPower
    );
    assert.ok(vsEnemyWithEmblem.winRate! < trGold.winRate!);
  }

  // Also verify backward-compatible wrapper estimateLiveCombatWinChance populates matchedCompName
  const legacyWrapper = estimateLiveCombatWinChance({
    boxes: combatHudBoxes,
    friendlyUnits: [
      { star: 3, itemCount: 3, itemApis: ['DA_Bloodthirster', 'DA_TitansResolve_Radiant', 'DA_SteraksGageRadiant'] },
      { star: 2, itemCount: 1, itemApis: ['DA_WarmogsArmor'] },
    ],
    enemyUnits: [
      { star: 1, itemCount: 0 },
      { star: 1, itemCount: 0 },
    ],
    detectedTraits: [
      { apiName: 'DA_Bodyguard19', style: 4, count: 6 },
      { apiName: 'DA_EDM19', style: 4, count: 2 },
    ],
    comps: realSnapshot.comps,
    traitsCatalog: realCatalog.traits,
    combatModel: realSnapshot.combatModel,
  });
  assert.ok(legacyWrapper);
  assert.ok(legacyWrapper.matchedCompName?.includes('Vệ Sĩ'));
  assert.ok(legacyWrapper.winRate > 80);
});

test('Contextual Augment Ranker picks best global augment at 2-1, but recommends Vương Miện Vệ Sĩ over higher-global Vương Miện Pentakill at 4-2 when playing 6 Vệ Sĩ', () => {
  const makeHit = (aug: AugmentStat, slotIndex: number): DetectedAugmentHit => ({
    augment: aug,
    score: 0.96,
    x: [0.28, 0.5, 0.72][slotIndex],
    y: 0.855,
    slotIndex,
  });

  const pentakillCrown: AugmentStat = {
    apiName: 'DA_19_PentakillCrown',
    name: 'Vương Miện Pentakill',
    description: 'Nhận 1 Ấn Pentakill, 1 Quyền Năng Khổng Lồ và 1 Yorick.',
    iconUrl: 'https://example.com/pk.png',
    rarity: 'prismatic',
    category: 'trait',
    tier: 'S',
    // Intentionally give Pentakill BETTER global avgPlacement & winRate than Bodyguard!
    avgPlacement: 3.88,
    top4Rate: 64.5,
    winRate: 21.0,
    pickRate: 1.4,
    sampleCount: 220,
    dataBasis: 'live_trait_meta',
    associatedTraitName: 'Pentakill',
    bestCompIds: [],
    bestCompNames: ['6 Pentakill'],
  };

  const bodyguardCrown: AugmentStat = {
    apiName: 'DA_19_BodyguardCrown',
    name: 'Vương Miện Vệ Sĩ',
    description: 'Nhận 1 Ấn Vệ Sĩ, 1 Thú Tượng Thạch Giáp và 1 Leona.',
    iconUrl: 'https://example.com/bg.png',
    rarity: 'prismatic',
    category: 'trait',
    tier: 'A',
    // Slightly worse global avgPlacement than Pentakill Crown
    avgPlacement: 4.12,
    top4Rate: 58.0,
    winRate: 16.5,
    pickRate: 1.1,
    sampleCount: 180,
    dataBasis: 'live_trait_meta',
    associatedTraitName: 'Vệ Sĩ',
    bestCompIds: ['DA_Bodyguard19__DA_Jax19_DA_Seraphine19_Indie'],
    bestCompNames: ['6 Vệ Sĩ — Jax & Seraphine'],
  };

  const genericEconAug: AugmentStat = {
    apiName: 'DA_19_LevelUp',
    name: 'Khuyến Mãi Kinh Nghiệm',
    description: 'Khi mua XP, nhận thêm 3 XP. Nhận ngay 12 vàng.',
    iconUrl: 'https://example.com/econ.png',
    rarity: 'prismatic',
    category: 'econ',
    tier: 'A',
    avgPlacement: 4.18,
    top4Rate: 56.2,
    winRate: 18.4,
    pickRate: 2.1,
    sampleCount: 0,
    dataBasis: 'riot_api_hidden',
    associatedTraitName: null,
    bestCompIds: ['DA_IonicSpark19__DA_Jinx19_DA_Shyvana19'],
    bestCompNames: ['6 Ionic Spark — Shyvana & Jinx'],
  };

  const rawHits = [
    makeHit(pentakillCrown, 0),
    makeHit(bodyguardCrown, 1),
    makeHit(genericEconAug, 2),
  ];

  // 1. At Stage 2-1 (blank early board): picks Pentakill Crown because it has the best global avgPlacement (3.88) & winRate (21.0%)!
  const rankedAt2_1 = rankContextualAugments(
    rawHits,
    {
      stage: '2-1',
      level: 4,
      activeTraits: [],
      friendlyUnits: [{ star: 1, itemCount: 0 }],
    },
    realSnapshot.comps,
    realCatalog.traits
  );

  assert.equal(rankedAt2_1[0].augment.apiName, 'DA_19_PentakillCrown');
  assert.equal(rankedAt2_1[0].isRecommended, true);
  assert.equal(rankedAt2_1[1].isRecommended, false);
  assert.equal(rankedAt2_1[2].isRecommended, false);
  assert.ok(rankedAt2_1[0].fitReason?.includes('đầu trận'));

  // 2. At Stage 4-2 while playing 6 Vệ Sĩ: recommends Vương Miện Vệ Sĩ (#1) and heavily penalizes off-trait Vương Miện Pentakill (#3)!
  const bodyguardComp = inferClosestMetaComp({
    comps: realSnapshot.comps,
    activeTraits: [
      { apiName: 'DA_Bodyguard19', name: 'Vệ Sĩ', numUnits: 6, style: 4 },
      { apiName: 'DA_EDM19', name: 'EDM', numUnits: 2, style: 4 },
    ],
    friendlyUnits: [
      { star: 3, itemCount: 3, itemApis: ['DA_GargoyleStoneplate', 'DA_Bloodthirster', 'DA_WarmogsArmor'] },
      { star: 2, itemCount: 2, itemApis: ['DA_BrambleVest', 'DA_SunfireCape'] },
      { star: 2, itemCount: 0, itemApis: [] },
      { star: 2, itemCount: 0, itemApis: [] },
      { star: 1, itemCount: 0, itemApis: [] },
      { star: 1, itemCount: 0, itemApis: [] },
    ],
    level: 7,
    stage: '4-2',
  });

  const rankedAt4_2 = rankContextualAugments(
    rawHits,
    {
      stage: '4-2',
      level: 7,
      activeTraits: [
        { apiName: 'DA_Bodyguard19', name: 'Vệ Sĩ', numUnits: 6, style: 4 },
        { apiName: 'DA_EDM19', name: 'EDM', numUnits: 2, style: 4 },
      ],
      friendlyUnits: [
        { star: 3, itemCount: 3, itemApis: ['DA_GargoyleStoneplate', 'DA_Bloodthirster', 'DA_WarmogsArmor'] },
        { star: 2, itemCount: 2, itemApis: ['DA_BrambleVest', 'DA_SunfireCape'] },
      ],
      inferredComp: bodyguardComp?.comp ?? null,
    },
    realSnapshot.comps,
    realCatalog.traits
  );

  assert.equal(rankedAt4_2[0].augment.apiName, 'DA_19_BodyguardCrown');
  assert.equal(rankedAt4_2[0].isRecommended, true);
  assert.equal(rankedAt4_2[0].fitReason, 'Hợp bài 6 Vệ Sĩ');

  const offTraitPentakill = rankedAt4_2.find(
    (h) => h.augment.apiName === 'DA_19_PentakillCrown'
  );
  assert.ok(offTraitPentakill);
  assert.equal(offTraitPentakill.isRecommended, false);
  assert.equal(rankedAt4_2[rankedAt4_2.length - 1].augment.apiName, 'DA_19_PentakillCrown');
  assert.ok(
    rankedAt4_2[0].contextualScore! > offTraitPentakill.contextualScore! + 20,
    `Expected Bodyguard contextualScore (${rankedAt4_2[0].contextualScore}) >> off-trait Pentakill (${offTraitPentakill.contextualScore})`
  );

  // 3. Playstyle synergy at 3-2: Fast 9 comp prefers Econ augment over Reroll augment of equal global placement
  const rerollAug: AugmentStat = {
    apiName: 'DA_19_PrismaticTicket',
    name: 'Vé Kim Cương',
    description: 'Mỗi khi Đổi lại cửa hàng, có 45% tỉ lệ nhận 1 lượt đổi miễn phí tướng bậc 2.',
    iconUrl: 'https://example.com/ticket.png',
    rarity: 'prismatic',
    category: 'reroll',
    tier: 'A',
    avgPlacement: 4.15,
    top4Rate: 57.0,
    winRate: 17.5,
    pickRate: 1.8,
    sampleCount: 0,
    dataBasis: 'riot_api_hidden',
    associatedTraitName: null,
    bestCompIds: [],
    bestCompNames: [],
  };

  const fast9Comp = realSnapshot.comps.find((c) => c.playstyle === 'Fast 9')!;
  const rankedForFast9 = rankContextualAugments(
    [makeHit(rerollAug, 0), makeHit(genericEconAug, 1)],
    {
      stage: '3-2',
      level: 7,
      activeTraits: fast9Comp.traits.slice(0, 3).map((t) => ({
        apiName: t.apiName,
        name: t.name,
        numUnits: t.numUnits,
        style: Math.max(1, t.style),
      })),
      inferredComp: fast9Comp,
    },
    realSnapshot.comps,
    realCatalog.traits
  );
  assert.equal(rankedForFast9[0].augment.apiName, 'DA_19_LevelUp');
  assert.equal(rankedForFast9[0].isRecommended, true);
  assert.equal(rankedForFast9[0].fitReason, 'Chuẩn lối chơi Fast 9');
});
