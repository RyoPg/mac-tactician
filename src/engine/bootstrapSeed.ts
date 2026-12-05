import {
  CDragonDatabase,
  ChampionMeta,
  RiotMatchDto,
  RiotParticipant,
  RiotTrait,
  RiotUnit,
  TraitMeta,
} from './types';

const ITEM_CANDIDATES = {
  ad: [
    'DA_InfinityEdge',
    'DA_LastWhisper',
    'DA_GuinsoosRageblade',
    'DA_Deathblade',
    'DA_GiantSlayer',
    'DA_Bloodthirster',
    'TFT_Item_InfinityEdge',
    'TFT_Item_LastWhisper',
    'TFT_Item_GuinsoosRageblade',
  ],
  ap: [
    'DA_JeweledGauntlet',
    'DA_SpearOfShojin',
    'DA_BlueBuff',
    'DA_RabadonsDeathcap',
    'DA_ArchangelsStaff',
    'DA_AdaptiveHelm',
    'TFT_Item_JeweledGauntlet',
    'TFT_Item_SpearOfShojin',
    'TFT_Item_RabadonsDeathcap',
  ],
  tank: [
    'DA_WarmogsArmor',
    'DA_GargoyleStoneplate',
    'DA_DragonsClaw',
    'DA_BrambleVest',
    'DA_Crownguard',
    'DA_SunfireCape',
    'TFT_Item_WarmogsArmor',
    'TFT_Item_GargoyleStoneplate',
    'TFT_Item_DragonsClaw',
  ],
};

function pickAvailableItems(
  pool: string[],
  db: CDragonDatabase,
  count: number,
  seed: number
): string[] {
  const valid = pool.filter((id) => Boolean(db.items[id]));
  if (valid.length === 0) {
    const anyCraftable = Object.values(db.items)
      .filter((it) => it.isCraftable && !it.isEmblem)
      .map((it) => it.apiName);
    return anyCraftable.slice(0, count);
  }
  const chosen: string[] = [];
  for (let i = 0; i < count; i++) {
    chosen.push(valid[(seed + i * 2) % valid.length]);
  }
  return chosen;
}

interface ArchetypeTemplate {
  units: ChampionMeta[];
  carry: ChampionMeta;
  secondaryCarry: ChampionMeta;
  tank: ChampionMeta;
  traits: Array<{ meta: TraitMeta; numUnits: number; style: number }>;
  isReroll: boolean;
  strengthBias: number;
}

/**
 * Generates cohesive simulated lobbies from real active-set Data Dragon / CDragon champions,
 * traits, and items (e.g. Set 19: Prismatic Tour) so the UI works immediately before entering a Riot API Key.
 */
export function generateBootstrapMatches(
  db: CDragonDatabase,
  matchCount = 90
): RiotMatchDto[] {
  const allChamps = Object.values(db.champions).filter(
    (c) => c.cost >= 1 && c.cost <= 5 && !c.apiName.toLowerCase().includes('dummy')
  );
  if (allChamps.length < 16) return [];

  const nonUniqueTraits = Object.values(db.traits).filter(
    (t) => !t.apiName.toLowerCase().includes('unique')
  );

  // Build templates from traits (either champion.traits if available, or real active-set trait buckets)
  const templates: ArchetypeTemplate[] = [];
  const highCost = allChamps.filter((c) => c.cost >= 4);
  const midCost = allChamps.filter((c) => c.cost === 2 || c.cost === 3);
  const lowCost = allChamps.filter((c) => c.cost <= 2);

  const traitPool = nonUniqueTraits.slice(0, 12);
  traitPool.forEach((mainTrait, idx) => {
    const isReroll = idx % 3 === 1;
    const secondaryTrait = traitPool[(idx + 3) % traitPool.length];
    const thirdTrait = traitPool[(idx + 6) % traitPool.length];

    const carryPool = isReroll ? midCost : highCost;
    const carry = carryPool[(idx * 3) % carryPool.length] || allChamps[idx % allChamps.length];
    const tank =
      allChamps.find(
        (c) =>
          c.apiName !== carry.apiName &&
          (c.cost === 3 || c.cost === 4) &&
          (allChamps.indexOf(c) % 4 === idx % 4)
      ) || allChamps[(idx * 5 + 2) % allChamps.length];

    const secondaryCarry =
      highCost[(idx * 2 + 1) % highCost.length] || allChamps[(idx * 4 + 3) % allChamps.length];

    const chosen = new Map<string, ChampionMeta>();
    chosen.set(carry.apiName, carry);
    chosen.set(tank.apiName, tank);
    chosen.set(secondaryCarry.apiName, secondaryCarry);

    const targetSize = isReroll ? 8 : 9;
    let cursor = idx * 7;
    while (chosen.size < targetSize && cursor < idx * 7 + allChamps.length * 2) {
      const candidate =
        (chosen.size % 3 === 0 ? lowCost : allChamps)[cursor % (chosen.size % 3 === 0 ? lowCost.length : allChamps.length)];
      if (candidate) chosen.set(candidate.apiName, candidate);
      cursor += 3;
    }

    templates.push({
      units: [...chosen.values()],
      carry,
      secondaryCarry,
      tank,
      traits: [
        { meta: mainTrait, numUnits: isReroll ? 4 : 6, style: isReroll ? 3 : 5 },
        ...(secondaryTrait && secondaryTrait.apiName !== mainTrait.apiName
          ? [{ meta: secondaryTrait, numUnits: 3, style: 3 }]
          : []),
        ...(thirdTrait && thirdTrait.apiName !== mainTrait.apiName
          ? [{ meta: thirdTrait, numUnits: 2, style: 1 }]
          : []),
      ],
      isReroll,
      strengthBias: (idx % 5) * 0.36 - 0.65,
    });
  });

  const matches: RiotMatchDto[] = [];
  const now = Date.now();

  for (let m = 0; m < matchCount; m++) {
    const lobbyEntries: Array<{ tpl: ArchetypeTemplate; rawScore: number }> = [];
    for (let p = 0; p < 8; p++) {
      const tpl = templates[(m * 5 + p * 3 + (p % 2)) % templates.length];
      const pseudoRand = ((m * 31 + p * 17) % 100) / 25 - 2.0;
      lobbyEntries.push({ tpl, rawScore: tpl.strengthBias + pseudoRand });
    }
    lobbyEntries.sort((a, b) => a.rawScore - b.rawScore);

    const participants: RiotParticipant[] = lobbyEntries.map((entry, rankIdx) => {
      const placement = rankIdx + 1;
      const { tpl } = entry;
      const hitThreeStar = tpl.isReroll && (placement <= 3 || (m + rankIdx) % 3 === 0);
      const boardUnits = tpl.units.slice(
        0,
        placement <= 4 ? tpl.units.length : Math.max(6, tpl.units.length - 1)
      );

      const riotUnits: RiotUnit[] = boardUnits.map((u, uIdx) => {
        let tier = 2;
        if (u.apiName === tpl.carry.apiName && hitThreeStar) tier = 3;
        else if (u.cost === 5 && placement > 3) tier = 1;

        let itemNames: string[] = [];
        if (u.apiName === tpl.carry.apiName) {
          itemNames = pickAvailableItems(
            uIdx % 2 === 0 ? ITEM_CANDIDATES.ad : ITEM_CANDIDATES.ap,
            db,
            3,
            m + uIdx
          );
        } else if (u.apiName === tpl.tank.apiName) {
          itemNames = pickAvailableItems(ITEM_CANDIDATES.tank, db, 3, m + uIdx + 1);
        } else if (u.apiName === tpl.secondaryCarry.apiName && placement <= 5) {
          itemNames = pickAvailableItems(ITEM_CANDIDATES.ap, db, 2, m + uIdx + 3);
        }

        return {
          character_id: u.apiName,
          itemNames,
          rarity: Math.max(0, u.cost - 1),
          tier,
        };
      });

      const riotTraits: RiotTrait[] = tpl.traits.map((t) => ({
        name: t.meta.apiName,
        num_units: t.numUnits,
        style: t.style,
        tier_current: t.style >= 5 ? 3 : t.style >= 3 ? 2 : 1,
        tier_total: 3,
      }));

      const level = tpl.isReroll ? (tpl.carry.cost <= 2 ? 7 : 8) : placement <= 2 ? 9 : 8;

      return {
        puuid: `demo-puuid-${m}-${rankIdx}`,
        placement,
        level,
        last_round: 38 - placement * 2,
        gold_left: (m + rankIdx) % 30,
        players_eliminated: Math.max(0, 4 - Math.floor(placement / 2)),
        traits: riotTraits,
        units: riotUnits,
      };
    });

    matches.push({
      metadata: {
        data_version: '6',
        match_id: `DEMO_${db.activeSetNumber}_${m + 1}`,
        participants: participants.map((p) => p.puuid),
      },
      info: {
        game_datetime: now - m * 600_000,
        game_length: 2150,
        game_version: `Version ${db.activeSetNumber}.1`,
        queue_id: 1100,
        tft_set_number: db.activeSetNumber,
        participants,
      },
    });
  }

  return matches;
}
