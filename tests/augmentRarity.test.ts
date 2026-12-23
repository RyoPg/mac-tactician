import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AugmentAnalyzer } from '../src/engine/augmentAnalyzer';
import { loadAugmentRarityTags } from '../src/engine/cdragonService';
import { AugmentRarity, AugmentStat, CDragonDatabase, MetaSnapshot } from '../src/engine/types';
import { normalizeSnapshot } from '../src/ui/apiClient';

const VALID_RARITIES = new Set<AugmentRarity>(['silver', 'gold', 'prismatic']);

function loadCompsSnapshot(): MetaSnapshot {
  const compsPath = path.resolve(__dirname, '../data/comps.json');
  return JSON.parse(fs.readFileSync(compsPath, 'utf-8')) as MetaSnapshot;
}

test('data/augment_rarity_tags.json covers all 342 augments with valid canonical rarities', () => {
  const tags = loadAugmentRarityTags();
  const snap = loadCompsSnapshot();
  const augments = snap.augments || [];

  assert.equal(augments.length, 342, 'Expected 342 augments in data/comps.json');
  assert.equal(Object.keys(tags).length, 342, 'Expected 342 entries in data/augment_rarity_tags.json');

  const seenApiNames = new Set<string>();
  for (const aug of augments) {
    assert.ok(!seenApiNames.has(aug.apiName), `Duplicate augment apiName: ${aug.apiName}`);
    seenApiNames.add(aug.apiName);

    assert.ok(VALID_RARITIES.has(aug.rarity), `Invalid rarity on ${aug.apiName}: ${aug.rarity}`);
    assert.ok(
      aug.rarityTag && VALID_RARITIES.has(aug.rarityTag),
      `Missing or invalid rarityTag on ${aug.apiName}: ${aug.rarityTag}`
    );
    assert.equal(
      aug.rarityTag,
      aug.rarity,
      `rarityTag (${aug.rarityTag}) must match rarity (${aug.rarity}) on ${aug.apiName}`
    );
    assert.equal(
      tags[aug.apiName],
      aug.rarityTag,
      `augment_rarity_tags.json mismatch for ${aug.apiName}`
    );
  }
});

test('known tricky augments have exact verified rarityTag', () => {
  const snap = loadCompsSnapshot();
  const byId = new Map((snap.augments || []).map((a) => [a.apiName, a]));

  const expected: Record<string, AugmentRarity> = {
    DA_ShoppingSpree: 'prismatic',
    DA_InvestedPlus: 'prismatic',
    DA_InvestedPlusPlus: 'prismatic',
    DA_PrismaticTicket: 'prismatic',
    DA_BandOfThievesII: 'prismatic',
    DA_19_RenegadeCrown: 'prismatic',
    DA_19_MosherCirclet: 'prismatic',
    DA_CookingPot: 'gold',
    DA_WovenMagic: 'gold',
    DA_JeweledLotus_I: 'gold',
    DA_GlassCannon_Silver: 'silver',
    DA_PatienceIsAVirtue: 'silver',
    DA_PandorasBench: 'silver',
    DA_ForgeAFriend: 'silver',
  };

  for (const [apiName, expectedRarity] of Object.entries(expected)) {
    const aug = byId.get(apiName);
    assert.ok(aug, `Expected augment ${apiName} to exist in data/comps.json`);
    assert.equal(
      aug.rarityTag,
      expectedRarity,
      `${apiName} (${aug.name}) expected rarityTag=${expectedRarity}, got ${aug.rarityTag}`
    );
    assert.equal(
      aug.rarity,
      expectedRarity,
      `${apiName} (${aug.name}) expected rarity=${expectedRarity}, got ${aug.rarity}`
    );
  }
});

test('filtering by silver / gold / prismatic partitions all 342 augments with zero overlap', () => {
  const snap = normalizeSnapshot(loadCompsSnapshot());
  const augments = snap.augments || [];

  const filterByRarity = (r: AugmentRarity) =>
    augments.filter((a) => (a.rarityTag ?? a.rarity) === r);

  const silver = filterByRarity('silver');
  const gold = filterByRarity('gold');
  const prismatic = filterByRarity('prismatic');

  assert.ok(silver.length > 0, 'Expected silver augments');
  assert.ok(gold.length > 0, 'Expected gold augments');
  assert.ok(prismatic.length > 0, 'Expected prismatic augments');

  for (const a of silver) assert.equal(a.rarityTag, 'silver');
  for (const a of gold) assert.equal(a.rarityTag, 'gold');
  for (const a of prismatic) assert.equal(a.rarityTag, 'prismatic');

  const union = new Set([
    ...silver.map((a) => a.apiName),
    ...gold.map((a) => a.apiName),
    ...prismatic.map((a) => a.apiName),
  ]);
  assert.equal(
    silver.length + gold.length + prismatic.length,
    augments.length,
    'Partition counts must sum to total augments (zero overlap, zero missing)'
  );
  assert.equal(union.size, augments.length, 'Union of all rarity buckets must equal all 342 augments');
});

test('AugmentAnalyzer sets both rarity and hidden rarityTag identically', () => {
  const analyzer = new AugmentAnalyzer();
  const mockDb: CDragonDatabase = {
    activeSetNumber: 19,
    activeSetName: 'Mùa 19',
    activeMutator: 'TFTSet19',
    fetchedAt: new Date().toISOString(),
    champions: {},
    traits: {},
    traitsByName: {},
    items: {},
    allSetsChampions: {},
    allSetsTraits: {},
    augments: {
      DA_ShoppingSpree: {
        apiName: 'DA_ShoppingSpree',
        name: 'Tín Đồ Mua Sắm',
        description: 'Nhận lượt đổi lại miễn phí.',
        iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-augment/DA_ShoppingSpree.png',
        rarity: 'prismatic',
        category: 'reroll',
        associatedTraitApi: null,
        associatedTraitName: null,
      },
      DA_GlassCannon_Silver: {
        apiName: 'DA_GlassCannon_Silver',
        name: 'Lấy Công Bù Thủ',
        description: 'Tăng sát thương.',
        iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-augment/DA_GlassCannon_Silver.png',
        rarity: 'silver',
        category: 'combat',
        associatedTraitApi: null,
        associatedTraitName: null,
      },
    },
  };

  const stats: AugmentStat[] = analyzer.buildAugmentStats({
    cdragon: mockDb,
    comps: [],
    matches: [],
  });

  assert.equal(stats.length, 2);
  for (const s of stats) {
    assert.equal(s.rarityTag, s.rarity);
  }
});

test('normalizeSnapshot prioritizes rarityTag over stale rarity', () => {
  const snap = loadCompsSnapshot();
  const tampered: MetaSnapshot = {
    ...snap,
    augments: [
      {
        ...(snap.augments![0]),
        apiName: 'DA_ShoppingSpree',
        rarity: 'silver',
        rarityTag: 'prismatic',
      },
    ],
  };

  const normalized = normalizeSnapshot(tampered);
  assert.equal(normalized.augments?.[0]?.rarityTag, 'prismatic');
  assert.equal(normalized.augments?.[0]?.rarity, 'prismatic');
});
