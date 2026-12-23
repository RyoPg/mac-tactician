import fs from 'node:fs';
import path from 'node:path';
import { setLiveDDragonVersion } from './storage';
import {
  AugmentCategory,
  AugmentMeta,
  AugmentRarity,
  CDragonDatabase,
  ChampionMeta,
  ItemMeta,
  TraitBreakpoint,
  TraitMeta,
} from './types';

const DDRAGON_VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
const CDRAGON_VI_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json';
const CDRAGON_EN_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/en_us.json';
const CDRAGON_ASSET_BASE = 'https://raw.communitydragon.org/latest/game/';

const CACHE_TTL_MS = 4 * 60 * 60 * 1000; // Refresh static game data every 4 hours

function isAugmentRarity(val: unknown): val is AugmentRarity {
  return val === 'silver' || val === 'gold' || val === 'prismatic';
}

export function loadAugmentRarityTags(dataDir?: string): Record<string, AugmentRarity> {
  const candidates = [
    dataDir ? path.join(dataDir, 'augment_rarity_tags.json') : null,
    path.resolve(__dirname, '../../data/augment_rarity_tags.json'),
    path.resolve(__dirname, '../../../data/augment_rarity_tags.json'),
    path.resolve(process.cwd(), 'data/augment_rarity_tags.json'),
  ].filter((p): p is string => Boolean(p));

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
      const valid: Record<string, AugmentRarity> = {};
      for (const [k, v] of Object.entries(raw || {})) {
        if (isAugmentRarity(v)) valid[k] = v;
      }
      if (Object.keys(valid).length > 0) {
        return valid;
      }
    } catch {
      // Try next candidate path
    }
  }
  return {};
}

const DA_CRAFTABLE_RECIPES: Record<string, [string, string]> = {
  DA_Deathblade: ['DA_Component_BFSword', 'DA_Component_BFSword'],
  DA_GiantSlayer: ['DA_Component_BFSword', 'DA_Component_RecurveBow'],
  DA_EdgeOfNight: ['DA_Component_BFSword', 'DA_Component_ChainVest'],
  DA_Bloodthirster: ['DA_Component_BFSword', 'DA_Component_NegatronCloak'],
  DA_HextechGunblade: ['DA_Component_BFSword', 'DA_Component_NeedlesslyLargeRod'],
  DA_SpearOfShojin: ['DA_Component_BFSword', 'DA_Component_TearOfTheGoddess'],
  DA_SteraksGage: ['DA_Component_BFSword', 'DA_Component_GiantsBelt'],
  DA_InfinityEdge: ['DA_Component_BFSword', 'DA_Component_SparringGloves'],
  DA_RedBuff: ['DA_Component_RecurveBow', 'DA_Component_RecurveBow'],
  DA_TitansResolve: ['DA_Component_RecurveBow', 'DA_Component_ChainVest'],
  DA_RunaansHurricane: ['DA_Component_RecurveBow', 'DA_Component_NegatronCloak'],
  DA_KrakenSlayer: ['DA_Component_RecurveBow', 'DA_Component_NegatronCloak'],
  DA_GuinsoosRageblade: ['DA_Component_RecurveBow', 'DA_Component_NeedlesslyLargeRod'],
  DA_VoidStaff: ['DA_Component_RecurveBow', 'DA_Component_TearOfTheGoddess'],
  DA_StatikkShiv: ['DA_Component_RecurveBow', 'DA_Component_TearOfTheGoddess'],
  DA_NashorsTooth: ['DA_Component_RecurveBow', 'DA_Component_GiantsBelt'],
  DA_LastWhisper: ['DA_Component_RecurveBow', 'DA_Component_SparringGloves'],
  DA_BrambleVest: ['DA_Component_ChainVest', 'DA_Component_ChainVest'],
  DA_GargoyleStoneplate: ['DA_Component_ChainVest', 'DA_Component_NegatronCloak'],
  DA_Crownguard: ['DA_Component_ChainVest', 'DA_Component_NeedlesslyLargeRod'],
  DA_ProtectorsVow: ['DA_Component_ChainVest', 'DA_Component_TearOfTheGoddess'],
  DA_SunfireCape: ['DA_Component_ChainVest', 'DA_Component_GiantsBelt'],
  DA_SteadfastHeart: ['DA_Component_ChainVest', 'DA_Component_SparringGloves'],
  DA_DragonsClaw: ['DA_Component_NegatronCloak', 'DA_Component_NegatronCloak'],
  DA_IonicSpark: ['DA_Component_NegatronCloak', 'DA_Component_NeedlesslyLargeRod'],
  DA_ChaliceOfPower: ['DA_Component_NegatronCloak', 'DA_Component_TearOfTheGoddess'],
  DA_AdaptiveHelm: ['DA_Component_NegatronCloak', 'DA_Component_TearOfTheGoddess'],
  DA_Evenshroud: ['DA_Component_NegatronCloak', 'DA_Component_GiantsBelt'],
  DA_Quicksilver: ['DA_Component_NegatronCloak', 'DA_Component_SparringGloves'],
  DA_RabadonsDeathcap: ['DA_Component_NeedlesslyLargeRod', 'DA_Component_NeedlesslyLargeRod'],
  DA_ArchangelsStaff: ['DA_Component_NeedlesslyLargeRod', 'DA_Component_TearOfTheGoddess'],
  DA_Morellonomicon: ['DA_Component_NeedlesslyLargeRod', 'DA_Component_GiantsBelt'],
  DA_JeweledGauntlet: ['DA_Component_NeedlesslyLargeRod', 'DA_Component_SparringGloves'],
  DA_BlueBuff: ['DA_Component_TearOfTheGoddess', 'DA_Component_TearOfTheGoddess'],
  DA_SpiritVisage: ['DA_Component_TearOfTheGoddess', 'DA_Component_GiantsBelt'],
  DA_Redemption: ['DA_Component_TearOfTheGoddess', 'DA_Component_GiantsBelt'],
  DA_HandOfJustice: ['DA_Component_TearOfTheGoddess', 'DA_Component_SparringGloves'],
  DA_WarmogsArmor: ['DA_Component_GiantsBelt', 'DA_Component_GiantsBelt'],
  DA_StrikersFlail: ['DA_Component_GiantsBelt', 'DA_Component_SparringGloves'],
  DA_Guardbreaker: ['DA_Component_GiantsBelt', 'DA_Component_SparringGloves'],
  DA_ThiefsGloves: ['DA_Component_SparringGloves', 'DA_Component_SparringGloves'],
  DA_TacticiansCrown: ['DA_Component_Spatula', 'DA_Component_Spatula'],
  DA_TacticiansCape: ['DA_Component_Spatula', 'DA_Component_FryingPan'],
  DA_TacticiansShield: ['DA_Component_FryingPan', 'DA_Component_FryingPan'],
};

export function resolveCDragonAssetUrl(rawPath?: string | null): string {
  if (!rawPath || typeof rawPath !== 'string') return '';
  if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) return rawPath;
  if (rawPath.startsWith('{') || rawPath === 'None') return '';
  const normalized = rawPath
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase()
    .replace(/\.(tex|dds)$/i, '.png');
  return `${CDRAGON_ASSET_BASE}${normalized}`;
}

function pickBestChampionIcon(rawChamp: any): string {
  const candidates = [rawChamp.tileIcon, rawChamp.squareIcon, rawChamp.icon];
  for (const candidate of candidates) {
    const url = resolveCDragonAssetUrl(candidate);
    if (url) return url;
  }
  return '';
}

function detectSetNumberFromDDragonIds(ids: string[]): number {
  const counts = new Map<number, number>();
  for (const id of ids) {
    // Matches DA_19_Ahri, DA_Alistar19, TFT19_Ahri, etc.
    const m =
      id.match(/TFT(\d+)_/i) ||
      id.match(/DA_(\d+)_/i) ||
      id.match(/(\d{2})(?:$|_)/);
    if (m) {
      const n = Number(m[1]);
      if (n >= 10 && n <= 40) {
        counts.set(n, (counts.get(n) ?? 0) + 1);
      }
    }
  }
  let bestSet = 0;
  let bestCount = 0;
  for (const [setNum, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestSet = setNum;
    }
  }
  return bestSet;
}

export async function checkLatestDDragonVersion(timeoutMs = 5_000): Promise<string | null> {
  try {
    const res = await fetch(DDRAGON_VERSIONS_URL, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const versions = (await res.json()) as string[];
    const latest = Array.isArray(versions) ? String(versions[0] || '').trim() : '';
    if (!latest) return null;
    setLiveDDragonVersion(latest);
    return latest;
  } catch {
    return null;
  }
}

export class CDragonService {
  private dataDir: string;
  private cachedDb: CDragonDatabase | null = null;
  private augmentRarityTags: Record<string, AugmentRarity>;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.augmentRarityTags = loadAugmentRarityTags(this.dataDir);
  }

  private getCacheFilePath(): string {
    return path.join(this.dataDir, 'cdragon_cache_parsed_v3.json');
  }

  public async checkLatestDDragonVersion(timeoutMs = 5_000): Promise<string | null> {
    return checkLatestDDragonVersion(timeoutMs);
  }

  public async getDatabase(
    forceRefresh = false,
    preferredSetNumber?: number
  ): Promise<CDragonDatabase> {
    const liveDDragonVersion = await this.checkLatestDDragonVersion();
    const versionMismatch = (db?: CDragonDatabase | null): boolean =>
      Boolean(liveDDragonVersion && db?.ddragonVersion !== liveDDragonVersion);

    const needsRefresh = forceRefresh || versionMismatch(this.cachedDb);

    if (
      this.cachedDb &&
      !needsRefresh &&
      (!preferredSetNumber || this.cachedDb.activeSetNumber === preferredSetNumber)
    ) {
      return this.cachedDb;
    }

    const cacheFile = this.getCacheFilePath();
    let staleCached: CDragonDatabase | null = null;
    if (fs.existsSync(cacheFile)) {
      try {
        const stat = fs.statSync(cacheFile);
        const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as CDragonDatabase;
        if (Object.keys(parsed.champions || {}).length >= 20) {
          staleCached = parsed;
          const fileVersionMatches = !versionMismatch(parsed);
          if (!forceRefresh && fileVersionMatches && Date.now() - stat.mtimeMs < CACHE_TTL_MS) {
            if (preferredSetNumber && parsed.allSetsChampions[preferredSetNumber]) {
              this.switchActiveSet(parsed, preferredSetNumber);
            }
            this.cachedDb = parsed;
            return parsed;
          }
        }
      } catch {
        // Refetch on corrupted cache
      }
    }

    const db = await this.fetchAndMergeStaticData(preferredSetNumber, liveDDragonVersion);
    if (Object.keys(db.champions || {}).length < 20 || Object.keys(db.items || {}).length < 15) {
      if (staleCached) {
        if (preferredSetNumber && staleCached.allSetsChampions[preferredSetNumber]) {
          this.switchActiveSet(staleCached, preferredSetNumber);
        }
        this.cachedDb = staleCached;
        return staleCached;
      }
    } else {
      try {
        const tmpPath = `${cacheFile}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(db), 'utf-8');
        fs.renameSync(tmpPath, cacheFile);
      } catch {
        // Non-fatal
      }
    }
    this.cachedDb = db;
    return db;
  }

  public switchActiveSet(db: CDragonDatabase, setNumber: number): CDragonDatabase {
    const champs = db.allSetsChampions[setNumber];
    const traits = db.allSetsTraits[setNumber];
    if (champs && Object.keys(champs).length > 0 && traits) {
      db.activeSetNumber = setNumber;
      db.activeMutator = `TFTSet${setNumber}`;
      db.activeSetName = `Mùa ${setNumber}`;
      db.champions = champs;
      db.traits = traits;
      const byName: Record<string, TraitMeta> = {};
      for (const t of Object.values(traits)) {
        byName[t.name] = t;
      }
      db.traitsByName = byName;
    }
    return db;
  }

  private async fetchAndMergeStaticData(
    preferredSetNumber?: number,
    knownDDragonVersion?: string | null
  ): Promise<CDragonDatabase> {
    const allSetsChampions: Record<number, Record<string, ChampionMeta>> = {};
    const allSetsTraits: Record<number, Record<string, TraitMeta>> = {};
    const items: Record<string, ItemMeta> = {};
    const augments: Record<string, AugmentMeta> = {};

    // 1. Load CommunityDragon first (provides rich historical sets + trait breakpoints)
    try {
      const rawCDragon = await this.fetchRawCDragonJson();
      this.mergeCDragonData(rawCDragon, allSetsChampions, allSetsTraits, items, augments);
    } catch {
      // Continue with Riot Data Dragon even if CDragon is slow/unavailable
    }

    // 2. Load Riot Official Data Dragon (ALWAYS up-to-date on Day 1 of live Set 19 / Patch 19.1+ / Set 20+)
    let ddragonSetNumber = 0;
    let resolvedDDragonVersion = knownDDragonVersion || undefined;
    try {
      const ddResult = await this.mergeDDragonLiveSet(
        allSetsChampions,
        allSetsTraits,
        items,
        augments,
        knownDDragonVersion
      );
      ddragonSetNumber = ddResult.setNumber;
      if (ddResult.ddragonVersion) {
        resolvedDDragonVersion = ddResult.ddragonVersion;
      }
    } catch {
      // Fallback to CDragon sets if DDragon unreachable
    }

    const availableSets = Object.keys(allSetsChampions)
      .map(Number)
      .filter((n) => n > 0 && Object.keys(allSetsChampions[n]).length >= 30)
      .sort((a, b) => b - a);

    let activeSetNumber = ddragonSetNumber || availableSets[0] || 19;
    if (preferredSetNumber && allSetsChampions[preferredSetNumber]) {
      activeSetNumber = preferredSetNumber;
    }

    const activeChamps = allSetsChampions[activeSetNumber] || {};
    const activeTraits = allSetsTraits[activeSetNumber] || {};
    const traitsByName: Record<string, TraitMeta> = {};
    for (const t of Object.values(activeTraits)) {
      traitsByName[t.name] = t;
    }

    return {
      activeSetNumber,
      activeSetName: `Mùa ${activeSetNumber}`,
      activeMutator: `TFTSet${activeSetNumber}`,
      ...(resolvedDDragonVersion ? { ddragonVersion: resolvedDDragonVersion } : {}),
      fetchedAt: new Date().toISOString(),
      champions: activeChamps,
      traits: activeTraits,
      traitsByName,
      items,
      augments,
      allSetsChampions,
      allSetsTraits,
    };
  }

  private detectAugmentRarity(apiName: string, name: string, desc: string): AugmentRarity {
    const tagged = this.augmentRarityTags[apiName];
    if (tagged) return tagged;

    const id = apiName.toLowerCase();
    const nm = name.toLowerCase();
    const ds = desc.toLowerCase();
    if (
      id.endsWith('_prismatic') ||
      id.includes('prismatic') ||
      id.includes('crown') ||
      id.includes('circlet') ||
      id.includes('soul') ||
      id.includes('radiant') ||
      /[_-]iii(\b|_|$)/.test(id) ||
      id.endsWith('_3') ||
      nm.includes('vương miện') ||
      nm.includes('kim cương') ||
      nm.includes('linh hồn') ||
      nm.includes('ánh sáng') ||
      ds.includes('kim cương') ||
      ds.includes('vương miện chiến thuật') ||
      ds.includes('trang bị ánh sáng')
    ) {
      return 'prismatic';
    }
    if (
      id.endsWith('_silver') ||
      id.includes('heart') ||
      id.includes('silver') ||
      id.includes('minor') ||
      id.endsWith('_1') ||
      /[_-]i(\b|$)/.test(id) ||
      nm.includes('trái tim') ||
      nm.includes('cỡ nhỏ')
    ) {
      return 'silver';
    }
    return 'gold';
  }

  private detectAugmentCategory(
    apiName: string,
    name: string,
    desc: string,
    activeTraits: Record<string, TraitMeta>
  ): {
    category: AugmentCategory;
    associatedTraitApi: string | null;
    associatedTraitName: string | null;
  } {
    const idLower = apiName.toLowerCase();
    const nmLower = name.toLowerCase();
    const dsLower = desc.toLowerCase();

    // Try matching active set traits first
    for (const tr of Object.values(activeTraits)) {
      const trToken = tr.apiName
        .replace(/^TFT\d+_/i, '')
        .replace(/^DA_\d+_/i, '')
        .replace(/^DA_/i, '')
        .toLowerCase();
      const trNameLower = tr.name.toLowerCase();
      if (
        (trToken.length >= 4 && idLower.includes(trToken)) ||
        (trNameLower.length >= 3 && (nmLower.includes(trNameLower) || dsLower.includes(`ấn ${trNameLower}`)))
      ) {
        return {
          category: 'trait',
          associatedTraitApi: tr.apiName,
          associatedTraitName: tr.name,
        };
      }
    }

    if (
      idLower.includes('circlet') ||
      idLower.includes('crown') ||
      idLower.includes('crest') ||
      idLower.includes('emblem') ||
      nmLower.includes('vòng tròn') ||
      nmLower.includes('vương miện') ||
      nmLower.includes('huy hiệu')
    ) {
      return { category: 'trait', associatedTraitApi: null, associatedTraitName: null };
    }

    if (
      dsLower.includes('đổi lại') ||
      dsLower.includes('reroll') ||
      dsLower.includes('3 sao') ||
      dsLower.includes('cửa hàng') ||
      dsLower.includes('bản sao')
    ) {
      return { category: 'reroll', associatedTraitApi: null, associatedTraitName: null };
    }

    if (
      dsLower.includes('kinh nghiệm') ||
      dsLower.includes('lợi tức') ||
      dsLower.includes('vàng mỗi') ||
      dsLower.includes('nhận ngay') && dsLower.includes('vàng') ||
      dsLower.includes('lên cấp')
    ) {
      return { category: 'econ', associatedTraitApi: null, associatedTraitName: null };
    }

    if (
      dsLower.includes('trang bị') ||
      dsLower.includes('gói trang bị') ||
      dsLower.includes('tạo tác') ||
      dsLower.includes('ánh sáng') ||
      dsLower.includes('rèn')
    ) {
      return { category: 'item', associatedTraitApi: null, associatedTraitName: null };
    }

    return { category: 'combat', associatedTraitApi: null, associatedTraitName: null };
  }

  private async mergeDDragonLiveSet(
    allSetsChampions: Record<number, Record<string, ChampionMeta>>,
    allSetsTraits: Record<number, Record<string, TraitMeta>>,
    items: Record<string, ItemMeta>,
    augments: Record<string, AugmentMeta>,
    knownLatestVersion?: string | null
  ): Promise<{ setNumber: number; ddragonVersion: string | null }> {
    let latestVersion = knownLatestVersion?.trim() || '';
    if (!latestVersion) {
      const vRes = await fetch(DDRAGON_VERSIONS_URL, { signal: AbortSignal.timeout(12_000) });
      if (!vRes.ok) throw new Error(`DDragon versions HTTP ${vRes.status}`);
      const versions = (await vRes.json()) as string[];
      latestVersion = versions[0] || '';
    }
    if (!latestVersion) return { setNumber: 0, ddragonVersion: null };
    setLiveDDragonVersion(latestVersion);

    const base = `https://ddragon.leagueoflegends.com/cdn/${latestVersion}`;
    const [champRes, traitRes, itemRes, augRes] = await Promise.all([
      fetch(`${base}/data/vi_VN/tft-champion.json`, { signal: AbortSignal.timeout(15_000) }),
      fetch(`${base}/data/vi_VN/tft-trait.json`, { signal: AbortSignal.timeout(15_000) }),
      fetch(`${base}/data/vi_VN/tft-item.json`, { signal: AbortSignal.timeout(15_000) }),
      fetch(`${base}/data/vi_VN/tft-augments.json`, { signal: AbortSignal.timeout(15_000) }).catch(
        () => null
      ),
    ]);

    if (!champRes.ok || !traitRes.ok || !itemRes.ok) {
      throw new Error('DDragon TFT data fetch failed');
    }

    const champJson = (await champRes.json()) as { data: Record<string, any> };
    const traitJson = (await traitRes.json()) as { data: Record<string, any> };
    const itemJson = (await itemRes.json()) as { data: Record<string, any> };

    const champEntries = Object.entries(champJson.data || {});
    const setNum = detectSetNumberFromDDragonIds(champEntries.map(([k, v]) => String(v?.id || k)));
    if (setNum <= 0) return { setNumber: 0, ddragonVersion: latestVersion };

    if (!allSetsChampions[setNum]) allSetsChampions[setNum] = {};
    if (!allSetsTraits[setNum]) allSetsTraits[setNum] = {};

    // Traits from DDragon
    for (const [key, rt] of Object.entries(traitJson.data || {})) {
      const apiName = String(rt?.id || key);
      const name = String(rt?.name || '');
      if (!apiName || !name) continue;
      const imgFile = rt?.image?.full || `${apiName}.png`;
      const existing = allSetsTraits[setNum][apiName];
      const isUnique = apiName.toLowerCase().includes('unique');
      allSetsTraits[setNum][apiName] = {
        apiName,
        name,
        iconUrl: `${base}/img/tft-trait/${encodeURIComponent(imgFile)}`,
        effects:
          existing?.effects?.length
            ? existing.effects
            : isUnique
              ? [{ minUnits: 1, maxUnits: 1, style: 4 }]
              : [
                  { minUnits: 2, maxUnits: 3, style: 1 },
                  { minUnits: 4, maxUnits: 5, style: 3 },
                  { minUnits: 6, maxUnits: 9, style: 5 },
                ],
      };
    }

    // Champions from DDragon
    for (const [key, rc] of champEntries) {
      const apiName = String(rc?.id || key);
      let name = String(rc?.name || '').trim();
      if (!apiName || !name) continue;
      // Disambiguate multi-form champions sharing the same base name (e.g. Set 19 Akali K/DA vs True Damage)
      if (apiName === 'DA_AkaliKDA19') name = 'Akali (K/DA)';
      else if (apiName === 'DA_Akali_TrueDamage19') name = 'Akali (True Damage)';

      const cost = Number(rc?.cost ?? rc?.tier ?? 1);
      const imgFile = rc?.image?.icon || rc?.image?.full || `${apiName}.png`;
      const existing = allSetsChampions[setNum][apiName];
      allSetsChampions[setNum][apiName] = {
        apiName,
        name,
        cost: cost >= 1 && cost <= 7 ? cost : 1,
        traits: existing?.traits || [],
        iconUrl: `${base}/img/tft-champion/${encodeURIComponent(imgFile)}`,
        role: existing?.role || null,
        teamPlannerCode: existing?.teamPlannerCode || null,
      };
    }

    // When live DDragon Set 19+ (`DA_*`) is active, purge stale historical set items (`TFT3_`..`TFT17_`, older `DA_<prevSet>_`)
    const ddragonItemIds = Object.entries(itemJson.data || {}).map(([k, v]) => String(v?.id || k));
    const usesDaItems = ddragonItemIds.some((id) => id.startsWith('DA_'));
    const isStaleDaSetItem = (key: string): boolean => {
      const m = key.match(/^DA_(\d+)_/);
      return Boolean(m && Number(m[1]) > 0 && Number(m[1]) < setNum);
    };
    if (setNum >= 19 && usesDaItems) {
      for (const existingKey of Object.keys(items)) {
        if (!existingKey.startsWith('DA_') || isStaleDaSetItem(existingKey)) {
          delete items[existingKey];
        }
      }
    }

    // Items from DDragon (includes DA_* Set 19+ items + DA_Component_* base components)
    for (const [key, ri] of Object.entries(itemJson.data || {})) {
      const apiName = String(ri?.id || key);
      const name = String(ri?.name || '').trim();
      if (!apiName || !name || name.startsWith('tft_item_name_')) continue;
      const lower = apiName.toLowerCase();
      if (lower.includes('consumable')) continue;
      if (setNum >= 19 && usesDaItems && (!apiName.startsWith('DA_') || isStaleDaSetItem(apiName))) {
        continue;
      }

      const isComponent = lower.startsWith('da_component_') || lower.includes('component_');
      const imgFile = ri?.image?.full || `${apiName}.png`;
      const isEmblem = !isComponent && (lower.includes('emblem') || name.toLowerCase().includes('ấn '));
      const isRadiant = lower.includes('radiant');
      const isArtifact = lower.includes('artifact') || lower.includes('ornn');
      const isUnique = lower.includes('uniqueitem');
      const isCraftable =
        !isComponent &&
        !isRadiant &&
        !isArtifact &&
        !isUnique &&
        (apiName.startsWith('DA_') || apiName.startsWith('TFT_Item_'));

      const recipe =
        DA_CRAFTABLE_RECIPES[apiName] ||
        (isEmblem && apiName.startsWith('DA_') ? ['DA_Component_Spatula'] : items[apiName]?.composition || []);

      items[apiName] = {
        apiName,
        name,
        iconUrl: `${base}/img/tft-item/${encodeURIComponent(imgFile)}`,
        composition: recipe,
        isCraftable,
        isEmblem,
        isRadiant,
        isArtifact,
      };
    }

    // Augments from DDragon (live active pool in Vietnamese!)
    if (augRes && augRes.ok) {
      try {
        const augJson = (await augRes.json()) as { data: Record<string, any> };
        const activeTraits = allSetsTraits[setNum] || {};
        for (const [key, ra] of Object.entries(augJson.data || {})) {
          const apiName = String(ra?.id || key);
          const name = String(ra?.name || '').trim();
          if (!apiName || !name) continue;
          const desc = String(ra?.description || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const imgFile = ra?.image?.full || `${apiName}.png`;
          const existing = augments[apiName];
          const detected = this.detectAugmentCategory(apiName, name, desc, activeTraits);
          const canonicalRarity =
            this.augmentRarityTags[apiName] ||
            existing?.rarity ||
            this.detectAugmentRarity(apiName, name, desc);
          augments[apiName] = {
            apiName,
            name,
            description: desc || existing?.description || '',
            iconUrl: `${base}/img/tft-augment/${encodeURIComponent(imgFile)}`,
            rarity: canonicalRarity,
            category: detected.category,
            associatedTraitApi: detected.associatedTraitApi,
            associatedTraitName: detected.associatedTraitName,
          };
        }
      } catch {
        // Non-fatal
      }
    }

    return { setNumber: setNum, ddragonVersion: latestVersion };
  }

  private async fetchRawCDragonJson(): Promise<any> {
    const urls = [CDRAGON_VI_URL, CDRAGON_EN_URL];
    let lastErr: unknown = null;
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'MacTactician/1.3' },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  private mergeCDragonData(
    raw: any,
    allSetsChampions: Record<number, Record<string, ChampionMeta>>,
    allSetsTraits: Record<number, Record<string, TraitMeta>>,
    items: Record<string, ItemMeta>,
    augments: Record<string, AugmentMeta>
  ): void {
    const setDataList: any[] = Array.isArray(raw?.setData) ? raw.setData : [];
    const sortedSets = [...setDataList].sort((a, b) => {
      const aMain = a.mutator === `TFTSet${a.number}` ? 1 : 0;
      const bMain = b.mutator === `TFTSet${b.number}` ? 1 : 0;
      return aMain - bMain;
    });

    for (const s of sortedSets) {
      const setNum = Number(s?.number || 0);
      if (setNum <= 0) continue;
      if (!allSetsChampions[setNum]) allSetsChampions[setNum] = {};
      if (!allSetsTraits[setNum]) allSetsTraits[setNum] = {};

      for (const rt of Array.isArray(s.traits) ? s.traits : []) {
        if (!rt?.apiName || !rt?.name) continue;
        const effects: TraitBreakpoint[] = Array.isArray(rt.effects)
          ? rt.effects.map((e: any) => ({
              minUnits: Number(e.minUnits || 1),
              maxUnits: Number(e.maxUnits || 99),
              style: Number(e.style || 1),
            }))
          : [];
        allSetsTraits[setNum][rt.apiName] = {
          apiName: String(rt.apiName),
          name: String(rt.name),
          iconUrl: resolveCDragonAssetUrl(rt.icon),
          effects,
        };
      }

      for (const rc of Array.isArray(s.champions) ? s.champions : []) {
        const apiName = String(rc?.apiName || rc?.characterName || '');
        if (!apiName || !rc?.name) continue;
        const cost = Number(rc.cost ?? 0);
        const traits: string[] = Array.isArray(rc.traits) ? rc.traits.map(String) : [];
        if (traits.length === 0 && allSetsChampions[setNum][apiName]) continue;
        allSetsChampions[setNum][apiName] = {
          apiName,
          name: String(rc.name),
          cost: cost >= 1 && cost <= 7 ? cost : 1,
          traits,
          iconUrl: pickBestChampionIcon(rc),
          role: rc.role ? String(rc.role) : null,
          teamPlannerCode: typeof rc.teamPlannerCode === 'number' ? rc.teamPlannerCode : null,
        };
      }
    }

    for (const ri of Array.isArray(raw?.items) ? raw.items : []) {
      const apiName = String(ri?.apiName || '');
      if (!apiName || !ri?.name) continue;
      if (ri?.isAugment || apiName.toLowerCase().includes('augment')) {
        const iconUrl = resolveCDragonAssetUrl(ri.icon);
        const iconLower = String(ri.icon || '').toLowerCase();
        let rarity: AugmentRarity = this.augmentRarityTags[apiName] || 'gold';
        if (!this.augmentRarityTags[apiName]) {
          if (
            /[_-]iii(\.|_|-|$)/.test(iconLower) ||
            /3\.(tex|png|dds)$/.test(iconLower) ||
            iconLower.includes('prismatic')
          ) {
            rarity = 'prismatic';
          } else if (
            /[_-]ii(\.|_|-|$)/.test(iconLower) ||
            /2\.(tex|png|dds)$/.test(iconLower)
          ) {
            rarity = 'gold';
          } else if (
            /[_-]i(\.|_|-|$)/.test(iconLower) ||
            /1\.(tex|png|dds)$/.test(iconLower) ||
            iconLower.includes('silver')
          ) {
            rarity = 'silver';
          }
        }
        augments[apiName] = {
          apiName,
          name: String(ri.name),
          description: String(ri.desc || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
          iconUrl,
          rarity,
          category: 'combat',
          associatedTraitApi: null,
          associatedTraitName: null,
        };
        continue;
      }
      const iconUrl = resolveCDragonAssetUrl(ri.icon);
      if (!iconUrl) continue;
      const composition: string[] = Array.isArray(ri.composition)
        ? ri.composition.map(String)
        : [];
      const lower = apiName.toLowerCase();
      const isEmblem = lower.includes('emblemitem') || ri.name.toLowerCase().includes('ấn ');
      const isRadiant = lower.includes('radiant');
      const isArtifact = lower.includes('artifact') || lower.includes('ornn');
      const isCraftable = composition.length === 2 && (apiName.startsWith('TFT_Item_') || isEmblem);

      items[apiName] = {
        apiName,
        name: String(ri.name),
        iconUrl,
        composition,
        isCraftable,
        isEmblem,
        isRadiant,
        isArtifact,
      };
    }
  }
}
