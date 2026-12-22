import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AugmentAnalyzer } from '../src/engine/augmentAnalyzer';
import {
  detectCombatPhaseFromOcr,
  estimateLiveCombatWinChance,
  matchAugmentsFromOcr,
} from '../src/engine/augmentMatcher';
import { CDragonService, resolveCDragonAssetUrl } from '../src/engine/cdragonService';
import { CompClusterer } from '../src/engine/compClusterer';
import { isCloudSnapshotNewer, MetaSyncOrchestrator } from '../src/engine/scheduler';
import {
  comparePatchVersions,
  extractPatchVersion,
  mapDDragonVersionToPatch,
  mapDDragonVersionToSet19Patch,
  MetaStorage,
  resolveSet19PatchFromDate,
  setLiveDDragonVersion,
} from '../src/engine/storage';
import { CDragonDatabase, MetaSnapshot, RiotMatchDto } from '../src/engine/types';
import {
  buildExplorerDataset,
  buildVerifiedAnalytics,
  predictHeadToHeadWinChance,
} from '../src/engine/verifiedAnalytics';

function createMockCDragonDb(): CDragonDatabase {
  const champions = {
    TFT17_Jhin: {
      apiName: 'TFT17_Jhin',
      name: 'Jhin',
      cost: 5,
      traits: ['Hắc Tinh', 'Bắn Tỉa'],
      iconUrl: 'https://example.com/jhin.png',
      role: 'ADCarry',
      teamPlannerCode: 101,
    },
    TFT17_Kaisa: {
      apiName: 'TFT17_Kaisa',
      name: "Kai'Sa",
      cost: 4,
      traits: ['Hắc Tinh'],
      iconUrl: 'https://example.com/kaisa.png',
      role: 'ADCarry',
      teamPlannerCode: 102,
    },
    TFT17_Mordekaiser: {
      apiName: 'TFT17_Mordekaiser',
      name: 'Mordekaiser',
      cost: 4,
      traits: ['Hắc Tinh', 'Đấu Sĩ'],
      iconUrl: 'https://example.com/morde.png',
      role: 'APTank',
      teamPlannerCode: 103,
    },
    TFT17_Jarvan: {
      apiName: 'TFT17_Jarvan',
      name: 'Jarvan IV',
      cost: 2,
      traits: ['Hắc Tinh'],
      iconUrl: 'https://example.com/j4.png',
      role: 'ADTank',
      teamPlannerCode: 104,
    },
    TFT17_Karma: {
      apiName: 'TFT17_Karma',
      name: 'Karma',
      cost: 3,
      traits: ['Hắc Tinh'],
      iconUrl: 'https://example.com/karma.png',
      role: 'APCarry',
      teamPlannerCode: 105,
    },
    TFT17_Shaco: {
      apiName: 'TFT17_Shaco',
      name: 'Shaco',
      cost: 2,
      traits: ['Hắc Tinh'],
      iconUrl: 'https://example.com/shaco.png',
      role: 'ADFighter',
      teamPlannerCode: 106,
    },
    // Second archetype: Reroll 2-cost Akali
    TFT17_Akali: {
      apiName: 'TFT17_Akali',
      name: 'Akali',
      cost: 2,
      traits: ['Vô Pháp'],
      iconUrl: 'https://example.com/akali.png',
      role: 'APFighter',
      teamPlannerCode: 201,
    },
    TFT17_Briar: {
      apiName: 'TFT17_Briar',
      name: 'Briar',
      cost: 1,
      traits: ['Vô Pháp', 'Đấu Sĩ'],
      iconUrl: 'https://example.com/briar.png',
      role: 'ADFighter',
      teamPlannerCode: 202,
    },
    TFT17_Shen: {
      apiName: 'TFT17_Shen',
      name: 'Shen',
      cost: 3,
      traits: ['Vô Pháp'],
      iconUrl: 'https://example.com/shen.png',
      role: 'APTank',
      teamPlannerCode: 203,
    },
    TFT17_Zed: {
      apiName: 'TFT17_Zed',
      name: 'Zed',
      cost: 4,
      traits: ['Vô Pháp'],
      iconUrl: 'https://example.com/zed.png',
      role: 'ADFighter',
      teamPlannerCode: 204,
    },
    TFT17_Kennen: {
      apiName: 'TFT17_Kennen',
      name: 'Kennen',
      cost: 2,
      traits: ['Vô Pháp'],
      iconUrl: 'https://example.com/kennen.png',
      role: 'APTank',
      teamPlannerCode: 205,
    },
  };

  const traits = {
    TFT17_DarkStar: {
      apiName: 'TFT17_DarkStar',
      name: 'Hắc Tinh',
      iconUrl: 'https://example.com/darkstar.png',
      effects: [
        { minUnits: 2, maxUnits: 3, style: 1 },
        { minUnits: 4, maxUnits: 5, style: 3 },
        { minUnits: 6, maxUnits: 9, style: 5 },
      ],
    },
    TFT17_Rogue: {
      apiName: 'TFT17_Rogue',
      name: 'Vô Pháp',
      iconUrl: 'https://example.com/rogue.png',
      effects: [
        { minUnits: 3, maxUnits: 4, style: 3 },
        { minUnits: 5, maxUnits: 9, style: 5 },
      ],
    },
  };

  const traitsByName = {
    'Hắc Tinh': traits.TFT17_DarkStar,
    'Vô Pháp': traits.TFT17_Rogue,
  };

  const items = {
    TFT_Item_InfinityEdge: {
      apiName: 'TFT_Item_InfinityEdge',
      name: 'Vô Cực Kiếm',
      iconUrl: 'https://example.com/ie.png',
      composition: ['BF', 'Glove'],
      isCraftable: true,
      isEmblem: false,
      isRadiant: false,
      isArtifact: false,
    },
    TFT_Item_LastWhisper: {
      apiName: 'TFT_Item_LastWhisper',
      name: 'Cung Xanh',
      iconUrl: 'https://example.com/lw.png',
      composition: ['Bow', 'Glove'],
      isCraftable: true,
      isEmblem: false,
      isRadiant: false,
      isArtifact: false,
    },
    TFT_Item_WarmogsArmor: {
      apiName: 'TFT_Item_WarmogsArmor',
      name: 'Giáp Máu Warmog',
      iconUrl: 'https://example.com/warmog.png',
      composition: ['Belt', 'Belt'],
      isCraftable: true,
      isEmblem: false,
      isRadiant: false,
      isArtifact: false,
    },
    TFT_Item_JeweledGauntlet: {
      apiName: 'TFT_Item_JeweledGauntlet',
      name: 'Găng Bảo Thạch',
      iconUrl: 'https://example.com/jg.png',
      composition: ['Rod', 'Glove'],
      isCraftable: true,
      isEmblem: false,
      isRadiant: false,
      isArtifact: false,
    },
  };

  return {
    activeSetNumber: 17,
    activeSetName: 'Mùa 17',
    activeMutator: 'TFTSet17',
    fetchedAt: new Date().toISOString(),
    champions,
    traits,
    traitsByName,
    items,
    allSetsChampions: { 17: champions },
    allSetsTraits: { 17: traits },
  };
}

test('resolveCDragonAssetUrl converts .tex/.dds to lowercase game CDN .png and ignores invalid hashes', () => {
  assert.equal(
    resolveCDragonAssetUrl('ASSETS/Maps/TFT/Icons/Items/Hexcore/TFT_Item_InfinityEdge.tex'),
    'https://raw.communitydragon.org/latest/game/assets/maps/tft/icons/items/hexcore/tft_item_infinityedge.png'
  );
  assert.equal(resolveCDragonAssetUrl('{f3b734c3102f71ed}'), '');
  assert.equal(resolveCDragonAssetUrl('None'), '');
});

test('MetaStorage deduplicates match IDs and filters latest patch ranked matches', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'metatft-test-'));
  const storage = new MetaStorage(tmpDir);

  assert.equal(extractPatchVersion('Linux Version 17.4.651.8912 (Dec 2026)'), '17.4');

  const sampleMatch = (id: string, version: string): RiotMatchDto => ({
    metadata: { data_version: '6', match_id: id, participants: ['p1'] },
    info: {
      game_datetime: Date.now(),
      game_length: 2000,
      game_version: version,
      queue_id: 1100,
      tft_set_number: 17,
      participants: [],
    },
  });

  storage.saveMatch('vn2', sampleMatch('VN2_100', 'Version 17.3.100'));
  storage.saveMatch('vn2', sampleMatch('VN2_101', 'Version 17.4.200'));

  const missing = storage.filterMissingMatchIds(['VN2_100', 'VN2_101', 'VN2_102']);
  assert.deepEqual(missing, ['VN2_102']);

  const { matches, latestPatch } = storage.getRecentRankedMatches(['vn2'], 72);
  assert.equal(latestPatch, '17.4');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].metadata.match_id, 'VN2_101');

  storage.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CompClusterer separates Fast 9 High-Cost comp vs Slow Roll Lv6 2-Cost 3-star comp and computes BIS', () => {
  const db = createMockCDragonDb();
  const clusterer = new CompClusterer();

  const matches: RiotMatchDto[] = [];
  for (let i = 0; i < 20; i++) {
    matches.push({
      metadata: { data_version: '6', match_id: `M_${i}`, participants: [] },
      info: {
        game_datetime: Date.now(),
        game_length: 2100,
        game_version: 'Version 17.4.1',
        queue_id: 1100,
        tft_set_number: 17,
        participants: [
          // Archetype 1: 6 Dark Star Fast 9 Jhin carry winning (#1)
          {
            puuid: `p1_${i}`,
            placement: 1,
            level: 9,
            last_round: 40,
            gold_left: 10,
            players_eliminated: 4,
            traits: [{ name: 'TFT17_DarkStar', num_units: 6, style: 5, tier_current: 3, tier_total: 3 }],
            units: [
              {
                character_id: 'TFT17_Jhin',
                tier: 2,
                rarity: 4,
                itemNames: ['TFT_Item_InfinityEdge', 'TFT_Item_LastWhisper'],
              },
              {
                character_id: 'TFT17_Kaisa',
                tier: 2,
                rarity: 3,
                itemNames: ['TFT_Item_InfinityEdge'],
              },
              {
                character_id: 'TFT17_Mordekaiser',
                tier: 2,
                rarity: 3,
                itemNames: ['TFT_Item_WarmogsArmor'],
              },
              { character_id: 'TFT17_Jarvan', tier: 2, rarity: 1, itemNames: [] },
              { character_id: 'TFT17_Karma', tier: 2, rarity: 2, itemNames: [] },
              { character_id: 'TFT17_Shaco', tier: 2, rarity: 1, itemNames: [] },
            ],
          },
          // Archetype 2: 5 Rogue Reroll Akali 3-star (#2 or #5 alternating)
          {
            puuid: `p2_${i}`,
            placement: i % 2 === 0 ? 2 : 5,
            level: 7,
            last_round: 35,
            gold_left: 4,
            players_eliminated: 2,
            traits: [{ name: 'TFT17_Rogue', num_units: 5, style: 5, tier_current: 2, tier_total: 2 }],
            units: [
              {
                character_id: 'TFT17_Akali',
                tier: 3,
                rarity: 1,
                itemNames: ['TFT_Item_JeweledGauntlet', 'TFT_Item_InfinityEdge'],
              },
              {
                character_id: 'TFT17_Shen',
                tier: 2,
                rarity: 2,
                itemNames: ['TFT_Item_WarmogsArmor'],
              },
              { character_id: 'TFT17_Briar', tier: 2, rarity: 0, itemNames: [] },
              { character_id: 'TFT17_Zed', tier: 2, rarity: 3, itemNames: [] },
              { character_id: 'TFT17_Kennen', tier: 2, rarity: 1, itemNames: [] },
            ],
          },
        ],
      },
    });
  }

  const snapshot = clusterer.buildSnapshot({
    matches,
    cdragon: db,
    patchVersion: '17.4',
    regions: ['vn2', 'kr'],
    dataSource: 'riot_live',
  });

  assert.equal(snapshot.comps.length, 2);

  const darkStarComp = snapshot.comps.find((c) => c.carries.includes('TFT17_Jhin'));
  const rogueComp = snapshot.comps.find((c) => c.carries.includes('TFT17_Akali'));

  assert.ok(darkStarComp, 'Should detect Jhin Dark Star comp');
  assert.ok(rogueComp, 'Should detect Akali Rogue reroll comp');

  assert.equal(darkStarComp.tier, 'S');
  assert.equal(darkStarComp.playstyle, 'Fast 9');
  assert.equal(darkStarComp.avgPlacement, 1);

  const jhinUnit = darkStarComp.units.find((u) => u.apiName === 'TFT17_Jhin');
  assert.ok(jhinUnit && jhinUnit.bisItems.length >= 2);

  assert.equal(rogueComp.playstyle, 'Slow Roll Lv6');
  const akaliUnit = rogueComp.units.find((u) => u.apiName === 'TFT17_Akali');
  assert.equal(akaliUnit?.prioritizeThreeStar, true);
});

test('AugmentAnalyzer assigns S/A/B/C/F tiers and live trait win rates', () => {
  const db = createMockCDragonDb();
  db.augments = {
    DA_19_DarkStarCrown: {
      apiName: 'DA_19_DarkStarCrown',
      name: 'Vương Miện Hắc Tinh',
      description: 'Nhận 1 Ấn Hắc Tinh và 1 trang bị ánh sáng.',
      iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-augment/crown.png',
      rarity: 'prismatic',
      category: 'trait',
      associatedTraitApi: 'TFT17_DarkStar',
      associatedTraitName: 'Hắc Tinh',
    },
    DA_19_RandomWeak: {
      apiName: 'DA_19_RandomWeak',
      name: 'Lõi Ngẫu Nhiên',
      description: 'Nhận 1 tướng ngẫu nhiên.',
      iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-augment/weak.png',
      rarity: 'silver',
      category: 'combat',
      associatedTraitApi: null,
      associatedTraitName: null,
    },
  };

  const analyzer = new AugmentAnalyzer();
  const matches: RiotMatchDto[] = Array.from({ length: 10 }, (_, i) => ({
    metadata: { data_version: '6', match_id: `A_${i}`, participants: [] },
    info: {
      game_datetime: Date.now(),
      game_length: 2000,
      game_version: '17.4',
      queue_id: 1100,
      tft_set_number: 17,
      participants: [
        {
          puuid: `p_${i}`,
          placement: 1,
          level: 9,
          last_round: 38,
          gold_left: 5,
          players_eliminated: 3,
          traits: [{ name: 'TFT17_DarkStar', num_units: 6, style: 5, tier_current: 3, tier_total: 3 }],
          units: [],
        },
      ],
    },
  }));

  const stats = analyzer.buildAugmentStats({ cdragon: db, comps: [], matches });
  assert.equal(stats.length, 2);
  const crown = stats.find((a) => a.apiName === 'DA_19_DarkStarCrown');
  assert.ok(crown);
  assert.equal(crown.dataBasis, 'live_trait_meta');
  assert.equal(crown.tier, 'S');
  assert.ok(crown.winRate > 20);

  // Also test fuzzy Vietnamese OCR matching + 2-line merge on "Chọn Một" screen
  const hits = matchAugmentsFromOcr(
    [
      { text: 'Chon Mot', x: 0.46, y: 0.20, width: 0.10, height: 0.03 },
      { text: 'Vuong Mien', x: 0.25, y: 0.50, width: 0.14, height: 0.02 },
      { text: 'Hac Tinh', x: 0.25, y: 0.525, width: 0.14, height: 0.02 },
      { text: 'Loi Ngau Nhien', x: 0.70, y: 0.50, width: 0.14, height: 0.03 },
    ],
    stats
  );
  assert.equal(hits.length, 2);
  assert.equal(hits[0].augment.apiName, 'DA_19_DarkStarCrown');
  assert.equal(hits[1].augment.apiName, 'DA_19_RandomWeak');

  // Verify non-trait augment does NOT fabricate fake random sample counts
  const randomWeak = stats.find((a) => a.apiName === 'DA_19_RandomWeak');
  assert.ok(randomWeak);
  assert.equal(randomWeak.dataBasis, 'riot_api_hidden');
  assert.equal(randomWeak.sampleCount, 0);
});

test('VerifiedAnalytics & Bradley-Terry Head-to-Head win chance depend strictly on units, stars, items and traits', () => {
  const db = createMockCDragonDb();
  const matches: RiotMatchDto[] = Array.from({ length: 30 }, (_, i) => ({
    metadata: { data_version: '6', match_id: `V_${i}`, participants: [] },
    info: {
      game_datetime: Date.now(),
      game_length: 2050,
      game_version: '19.1c',
      queue_id: 1100,
      tft_set_number: 19,
      participants: [
        {
          puuid: `w_${i}`,
          placement: 1,
          level: 9,
          last_round: 40,
          gold_left: 20,
          players_eliminated: 4,
          traits: [{ name: 'TFT17_DarkStar', num_units: 6, style: 5, tier_current: 3, tier_total: 3 }],
          units: [
            {
              character_id: 'TFT17_Jhin',
              tier: 2,
              rarity: 4,
              itemNames: ['TFT_Item_InfinityEdge', 'TFT_Item_LastWhisper'],
            },
            {
              character_id: 'TFT17_Mordekaiser',
              tier: 2,
              rarity: 3,
              itemNames: ['TFT_Item_WarmogsArmor'],
            },
          ],
        },
        {
          puuid: `l_${i}`,
          placement: 8,
          level: 7,
          last_round: 28,
          gold_left: 0,
          players_eliminated: 0,
          traits: [{ name: 'TFT17_Rogue', num_units: 3, style: 3, tier_current: 1, tier_total: 2 }],
          units: [
            { character_id: 'TFT17_Briar', tier: 1, rarity: 0, itemNames: [] },
            { character_id: 'TFT17_Kennen', tier: 1, rarity: 1, itemNames: [] },
          ],
        },
      ],
    },
  }));

  const analytics = buildVerifiedAnalytics({ matches, cdragon: db });
  assert.ok(analytics.unitStats.length >= 2);
  assert.ok(analytics.itemStats.length >= 2);
  assert.ok(analytics.traitStats.length >= 2);
  assert.equal(analytics.combatModel.trainedBoards, 60);
  assert.ok(analytics.combatModel.validationAccuracy >= 90);

  const explorer = buildExplorerDataset(matches, '19.1c');
  assert.equal(explorer.totalBoards, 60);

  // Equal boards -> ~50%
  const baseBoard = {
    units: [
      { apiName: 'TFT17_Jhin', cost: 5, star: 1, items: [] },
      { apiName: 'TFT17_Mordekaiser', cost: 4, star: 1, items: [] },
    ],
    traits: [{ apiName: 'TFT17_DarkStar', style: 1 }],
  };
  const evenPred = predictHeadToHeadWinChance(baseBoard, baseBoard, analytics.combatModel);
  assert.equal(evenPred.winRate, 50.0);

  // Upgrading stars (1★ -> 2★) increases win rate
  const starUpBoard = {
    ...baseBoard,
    units: [
      { apiName: 'TFT17_Jhin', cost: 5, star: 2, items: [] },
      { apiName: 'TFT17_Mordekaiser', cost: 4, star: 2, items: [] },
    ],
  };
  const starPred = predictHeadToHeadWinChance(starUpBoard, baseBoard, analytics.combatModel);
  assert.ok(starPred.winRate > 65, `Expected star upgrade winRate > 65, got ${starPred.winRate}`);

  // Adding items + higher trait tier increases win rate even further
  const fullBoard = {
    units: [
      {
        apiName: 'TFT17_Jhin',
        cost: 5,
        star: 2,
        items: ['TFT_Item_InfinityEdge', 'TFT_Item_LastWhisper'],
      },
      {
        apiName: 'TFT17_Mordekaiser',
        cost: 4,
        star: 2,
        items: ['TFT_Item_WarmogsArmor'],
      },
    ],
    traits: [{ apiName: 'TFT17_DarkStar', style: 5 }],
  };
  const fullPred = predictHeadToHeadWinChance(fullBoard, starUpBoard, analytics.combatModel);
  assert.ok(fullPred.winRate > 65, `Expected item+trait upgrade winRate > 65, got ${fullPred.winRate}`);

  // Live CV head-to-head combat estimator uses friendly vs enemy unit/star/item observations
  const cvPred = estimateLiveCombatWinChance({
    boxes: [
      { text: 'Cap 8', x: 0.14, y: 0.85, width: 0.06, height: 0.03 },
      { text: 'Hac Tinh', x: 0.05, y: 0.35, width: 0.08, height: 0.02 },
      { text: '6', x: 0.02, y: 0.35, width: 0.02, height: 0.02 },
    ],
    comps: [],
    combatModel: analytics.combatModel,
    friendlyUnits: [
      { star: 2, itemCount: 3 },
      { star: 2, itemCount: 2 },
      { star: 2, itemCount: 0 },
    ],
    enemyUnits: [
      { star: 1, itemCount: 0 },
      { star: 1, itemCount: 1 },
    ],
  });
  assert.ok(cvPred);
  assert.equal(cvPred.source, 'cv_head_to_head');
  assert.ok(cvPred.winRate > 65);

  // Own overlay pill text must NOT self-trigger combat phase when enemyHpStripes === 0
  const selfPillBoxes = [
    { text: 'Cap 8', x: 0.14, y: 0.85, width: 0.06, height: 0.03 },
    { text: 'Ti le thang 72.4%', x: 0.45, y: 0.07, width: 0.1, height: 0.02 },
    { text: cvPred.summaryLabel, x: 0.42, y: 0.09, width: 0.16, height: 0.02 },
  ];
  assert.equal(
    detectCombatPhaseFromOcr(selfPillBoxes, { hasMatchedTraits: true, enemyHpStripes: 0 }),
    false
  );
});

test('Set 19 dynamic patch detection resolves live patches without hardcoded 19.1c lock', () => {
  const prevOverride = process.env.TFT_PATCH_LABEL;
  delete process.env.TFT_PATCH_LABEL;
  try {
    assert.equal(mapDDragonVersionToSet19Patch('16.23.1'), '19.1');
    assert.equal(mapDDragonVersionToSet19Patch('16.24.1'), '19.2');
    assert.equal(mapDDragonVersionToSet19Patch('16.25.1'), '19.3');

    assert.equal(resolveSet19PatchFromDate(Date.UTC(2026, 11, 10)), '19.1');
    assert.equal(resolveSet19PatchFromDate(Date.UTC(2026, 11, 16)), '19.2');
    assert.equal(resolveSet19PatchFromDate(Date.UTC(2026, 11, 21)), '19.2');
    assert.equal(resolveSet19PatchFromDate(Date.UTC(2026, 11, 30)), '19.3');

    // Masked Unreal game_version resolves from match timestamp
    assert.equal(
      extractPatchVersion('TFT Unreal Version ?.?.?.?', 19, Date.UTC(2026, 11, 20)),
      '19.2'
    );
    assert.equal(
      extractPatchVersion('TFT Unreal Version ?.?.?.?', 19, Date.UTC(2026, 11, 10)),
      '19.1'
    );
    // DDragon hint used when no timestamp is supplied
    setLiveDDragonVersion('16.24.1');
    assert.equal(extractPatchVersion('', 19), '19.2');
    setLiveDDragonVersion(null);

    // Real numeric game_version is preserved cleanly (never rewritten to 19.1c)
    assert.equal(extractPatchVersion('Version 19.1.999', 19, Date.UTC(2026, 11, 10)), '19.1');
    assert.equal(extractPatchVersion('Version 19.2b.100', 19, Date.UTC(2026, 11, 20)), '19.2b');

    // Explicit TFT_PATCH_LABEL env var works when set
    process.env.TFT_PATCH_LABEL = '19.2b';
    assert.equal(
      extractPatchVersion('TFT Unreal Version ?.?.?.?', 19, Date.UTC(2026, 11, 20)),
      '19.2b'
    );
    // Non-Set-19 real game_version is untouched
    assert.equal(extractPatchVersion('Linux Version 17.4.651.8912 (Dec 2026)', 17), '17.4');

    // Future Set 19 patches across DDragon year rollover (16.24 -> 17.1 = 19.3, 17.2 = 19.4)
    assert.equal(mapDDragonVersionToSet19Patch('17.1.1'), '19.3');
    assert.equal(mapDDragonVersionToSet19Patch('17.2.1'), '19.4');
    assert.equal(resolveSet19PatchFromDate(Date.UTC(2027, 0, 13)), '19.4');
    assert.equal(comparePatchVersions('19.3', '19.2'), 1);
    assert.equal(comparePatchVersions('20.1', '19.9'), 1);

    // Future Set 20+ detection works seamlessly without locking to Set 19 (even if a stale Set 19 TFT_PATCH_LABEL is set)
    assert.equal(extractPatchVersion('Version 20.1.500', 20, Date.UTC(2027, 3, 1)), '20.1');
    assert.equal(extractPatchVersion('Version 20.3b.100', 20), '20.3b');
    setLiveDDragonVersion('20.2.1');
    assert.equal(mapDDragonVersionToPatch('20.2.1', 20), '20.2');
    assert.equal(extractPatchVersion('TFT Unreal Version ?.?.?.?', 20), '20.2');
    setLiveDDragonVersion(null);
    delete process.env.TFT_PATCH_LABEL;
    assert.equal(extractPatchVersion('TFT Unreal Version ?.?.?.?', 20), '20.1');
  } finally {
    if (prevOverride === undefined) {
      delete process.env.TFT_PATCH_LABEL;
    } else {
      process.env.TFT_PATCH_LABEL = prevOverride;
    }
    setLiveDDragonVersion(null);
  }
});

test('syncFromCloudMirror upgrades stale local snapshot, writes companion files, updates SQLite and emits snapshot', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'metatft-cloud-sync-'));
  const origFetch = globalThis.fetch;

  const makeSnap = (overrides: Partial<MetaSnapshot>): MetaSnapshot => ({
    generatedAt: '2026-12-20T00:00:00.000Z',
    dataSource: 'riot_live',
    patchVersion: '19.2',
    setNumber: 19,
    setName: 'Mùa 19',
    totalMatchesAnalyzed: 500,
    totalBoardsAnalyzed: 4000,
    regions: ['vn2', 'kr'],
    comps: [
      {
        id: 'comp-1',
        name: 'Test Comp',
        tier: 'S',
        playstyle: 'Fast 8',
        avgPlacement: 3.5,
        bayesianScore: 3.6,
        top4Rate: 62,
        winRate: 18,
        pickRate: 1.2,
        sampleCount: 120,
        avgLevel: 8.5,
        placementDistribution: [20, 20, 20, 20, 10, 10, 10, 10],
        units: [],
        traits: [],
        carries: [],
      },
    ],
    ...overrides,
  });

  const staleLocal = makeSnap({
    generatedAt: '2026-12-20T00:00:00.000Z',
    patchVersion: '19.2',
    setNumber: 19,
  });
  const newerCloud = makeSnap({
    generatedAt: '2026-12-30T12:00:00.000Z',
    patchVersion: '19.3',
    setNumber: 19,
    totalMatchesAnalyzed: 900,
  });
  const set20Cloud = makeSnap({
    generatedAt: '2027-04-01T00:00:00.000Z',
    patchVersion: '20.1',
    setNumber: 20,
    setName: 'Mùa 20',
  });

  assert.equal(isCloudSnapshotNewer(newerCloud, staleLocal), true);
  assert.equal(isCloudSnapshotNewer(staleLocal, newerCloud), false);
  assert.equal(isCloudSnapshotNewer(set20Cloud, newerCloud), true);

  const orchestrator = new MetaSyncOrchestrator(tmpDir);
  orchestrator.getStorage().saveSnapshot(staleLocal);

  let emittedSnap: MetaSnapshot | null = null;
  orchestrator.on('snapshot', (s: MetaSnapshot) => {
    emittedSnap = s;
  });

  let currentCloudSnap = newerCloud;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('comps.json')) {
      return new Response(JSON.stringify(currentCloudSnap), { status: 200 });
    }
    if (url.includes('catalog.json')) {
      return new Response(
        JSON.stringify({ setNumber: currentCloudSnap.setNumber, setName: currentCloudSnap.setName, champions: [{ apiName: 'DA_19_Ahri', name: 'Ahri' }], traits: [], items: [] }),
        { status: 200 }
      );
    }
    if (url.includes('explorer_boards.json')) {
      return new Response(
        JSON.stringify({ patchVersion: currentCloudSnap.patchVersion, totalBoards: 123, boards: [] }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await orchestrator.syncFromCloudMirror({
      remoteUrl: 'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data/comps.json',
    });
    assert.equal(res.updated, true);
    assert.equal(res.snapshot?.patchVersion, '19.3');
    assert.equal(emittedSnap?.patchVersion, '19.3');

    // Verify atomic files & SQLite snapshot updated
    const savedComps = JSON.parse(fs.readFileSync(path.join(tmpDir, 'comps.json'), 'utf-8')) as MetaSnapshot;
    assert.equal(savedComps.patchVersion, '19.3');
    assert.equal(savedComps.totalMatchesAnalyzed, 900);

    const savedCatalog = JSON.parse(fs.readFileSync(path.join(tmpDir, 'catalog.json'), 'utf-8'));
    assert.equal(savedCatalog.champions.length, 1);

    const savedExplorer = JSON.parse(fs.readFileSync(path.join(tmpDir, 'explorer_boards.json'), 'utf-8'));
    assert.equal(savedExplorer.patchVersion, '19.3');

    // Second sync with same cloud snapshot is a no-op
    emittedSnap = null;
    const res2 = await orchestrator.syncFromCloudMirror({
      remoteUrl: 'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data/comps.json',
    });
    assert.equal(res2.updated, false);
    assert.equal(emittedSnap, null);

    // Cloud upgrades to Set 20 -> triggers immediate upgrade
    currentCloudSnap = set20Cloud;
    const res3 = await orchestrator.syncFromCloudMirror({
      remoteUrl: 'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data/comps.json',
    });
    assert.equal(res3.updated, true);
    assert.equal(res3.snapshot?.setNumber, 20);
    assert.equal(emittedSnap?.setNumber, 20);
  } finally {
    globalThis.fetch = origFetch;
    orchestrator.stopSchedule();
    orchestrator.getStorage().close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CDragonService force-refreshes cached database immediately when live DDragon version changes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'metatft-cdragon-ver-'));
  const origFetch = globalThis.fetch;

  // Seed a fresh (within TTL) cache file pinned to old DDragon version 16.24.1
  const oldChamps: Record<string, any> = {};
  for (let i = 0; i < 25; i++) {
    oldChamps[`DA_19_Champ${i}`] = {
      apiName: `DA_19_Champ${i}`,
      name: `Champ ${i}`,
      cost: 1,
      traits: [],
      iconUrl: 'https://example.com/c.png',
      role: null,
      teamPlannerCode: null,
    };
  }
  const oldCache: CDragonDatabase = {
    activeSetNumber: 19,
    activeSetName: 'Mùa 19',
    activeMutator: 'TFTSet19',
    ddragonVersion: '16.24.1',
    fetchedAt: new Date().toISOString(),
    champions: oldChamps,
    traits: {},
    traitsByName: {},
    items: {},
    allSetsChampions: { 19: oldChamps },
    allSetsTraits: { 19: {} },
  };
  fs.writeFileSync(
    path.join(tmpDir, 'cdragon_cache_parsed_v3.json'),
    JSON.stringify(oldCache),
    'utf-8'
  );

  let fetchedNewData = false;
  const newChampsData: Record<string, any> = {};
  for (let i = 0; i < 32; i++) {
    newChampsData[`DA_20_Unit${i}`] = {
      id: `DA_20_Unit${i}`,
      name: `Set20 Unit ${i}`,
      tier: 1,
      image: { full: `DA_20_Unit${i}.png` },
    };
  }
  const newItemsData: Record<string, any> = {};
  for (let i = 0; i < 20; i++) {
    newItemsData[`DA_Item${i}`] = {
      id: `DA_Item${i}`,
      name: `Item ${i}`,
      image: { full: `DA_Item${i}.png` },
    };
  }

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('api/versions.json')) {
      return new Response(JSON.stringify(['17.1.1', '16.24.1']), { status: 200 });
    }
    if (url.includes('/cdn/17.1.1/data/vi_VN/tft-champion.json')) {
      fetchedNewData = true;
      return new Response(JSON.stringify({ data: newChampsData }), { status: 200 });
    }
    if (url.includes('/cdn/17.1.1/data/vi_VN/tft-trait.json')) {
      return new Response(
        JSON.stringify({ data: { DA_20_Trait: { id: 'DA_20_Trait', name: 'Tộc 20', image: { full: 't.png' } } } }),
        { status: 200 }
      );
    }
    if (url.includes('/cdn/17.1.1/data/vi_VN/tft-item.json')) {
      return new Response(JSON.stringify({ data: newItemsData }), { status: 200 });
    }
    if (url.includes('/cdn/17.1.1/data/vi_VN/tft-augments.json')) {
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    }
    // Fail CDragon so only DDragon path is exercised quickly
    return new Response('Offline', { status: 503 });
  }) as typeof fetch;

  try {
    const service = new CDragonService(tmpDir);
    const db = await service.getDatabase(false);
    assert.equal(fetchedNewData, true, 'Should immediately force-refresh when DDragon version changes');
    assert.equal(db.ddragonVersion, '17.1.1');
    assert.equal(db.activeSetNumber, 20);
    assert.equal(db.activeSetName, 'Mùa 20');
  } finally {
    globalThis.fetch = origFetch;
    setLiveDDragonVersion(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
