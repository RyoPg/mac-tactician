export type TierGrade = 'S' | 'A' | 'B' | 'C' | 'F';

export type AugmentRarity = 'silver' | 'gold' | 'prismatic';
export type AugmentCategory = 'trait' | 'econ' | 'combat' | 'item' | 'reroll';

export interface AugmentMeta {
  apiName: string;
  name: string;
  description: string;
  iconUrl: string;
  rarity: AugmentRarity;
  category: AugmentCategory;
  associatedTraitApi?: string | null;
  associatedTraitName?: string | null;
}

export interface AugmentStat {
  apiName: string;
  name: string;
  description: string;
  iconUrl: string;
  rarity: AugmentRarity;
  /** Hidden canonical rarity tag used strictly for filtering; never rendered as text on screen. */
  rarityTag?: AugmentRarity;
  category: AugmentCategory;
  tier: TierGrade;
  avgPlacement: number;
  top4Rate: number; // 0..100
  winRate: number; // 0..100 (Top 1%)
  pickRate: number; // %
  sampleCount: number;
  dataBasis: 'live_trait_meta' | 'meta_model' | 'riot_api_hidden';
  associatedTraitName?: string | null;
  bestCompIds: string[];
  bestCompNames: string[];
}

export type PlaystyleTag =
  | 'Slow Roll Lv5'
  | 'Slow Roll Lv6'
  | 'Slow Roll Lv7'
  | 'Fast 8'
  | 'Fast 9'
  | 'Standard Lv8';

export type ServerRegion = 'vn2' | 'kr' | 'na1' | 'euw1';

export interface ChampionMeta {
  apiName: string;
  name: string;
  cost: number;
  traits: string[];
  iconUrl: string;
  role: string | null;
  teamPlannerCode: number | null;
}

export interface TraitBreakpoint {
  minUnits: number;
  maxUnits: number;
  style: number; // 1: Bronze, 3: Silver, 4: Unique/Chromatic, 5: Gold, 6: Prismatic
}

export interface TraitMeta {
  apiName: string;
  name: string;
  iconUrl: string;
  effects: TraitBreakpoint[];
}

export interface ItemMeta {
  apiName: string;
  name: string;
  iconUrl: string;
  composition: string[];
  isCraftable: boolean;
  isEmblem: boolean;
  isRadiant: boolean;
  isArtifact: boolean;
}

export interface CDragonDatabase {
  activeSetNumber: number;
  activeSetName: string;
  activeMutator: string;
  ddragonVersion?: string;
  fetchedAt: string;
  // Active set dictionaries
  champions: Record<string, ChampionMeta>;
  traits: Record<string, TraitMeta>;
  traitsByName: Record<string, TraitMeta>;
  items: Record<string, ItemMeta>;
  augments?: Record<string, AugmentMeta>;
  // Multi-set dictionaries so matches from any set resolve cleanly
  allSetsChampions: Record<number, Record<string, ChampionMeta>>;
  allSetsTraits: Record<number, Record<string, TraitMeta>>;
}

// Raw Riot Match V1 structures (subset used by engine)
export interface RiotUnit {
  character_id: string;
  itemNames: string[];
  name?: string;
  rarity: number;
  tier: number; // Star level: 1, 2, 3, 4
}

export interface RiotTrait {
  name: string;
  num_units: number;
  style: number; // 0 = inactive, >=1 = active
  tier_current: number;
  tier_total: number;
}

export interface RiotParticipant {
  puuid: string;
  placement: number; // 1..8
  level: number;
  last_round: number;
  gold_left: number;
  players_eliminated: number;
  traits: RiotTrait[];
  units: RiotUnit[];
}

export interface RiotMatchInfo {
  game_datetime: number;
  game_length: number;
  game_version: string;
  queue_id: number;
  tft_game_type?: string;
  tft_set_core_name?: string;
  tft_set_number: number;
  participants: RiotParticipant[];
}

export interface RiotMatchDto {
  metadata: {
    data_version: string;
    match_id: string;
    participants: string[];
  };
  info: RiotMatchInfo;
}

// Clustered Output Schema (Frontend & Overlay consume this)
export interface ItemStat {
  apiName: string;
  name: string;
  iconUrl: string;
  frequency: number; // 0..1 on this unit
  avgPlacement: number;
  count: number;
}

export interface CompUnit {
  apiName: string;
  name: string;
  cost: number;
  iconUrl: string;
  traits: string[];
  frequency: number; // 0..1 presence in cluster
  threeStarRate: number; // 0..1 rate of 3* in top-4 boards
  prioritizeThreeStar: boolean;
  isCarry: boolean;
  isMainTank: boolean;
  bisItems: ItemStat[]; // Top 3 recommended items
  altItems: ItemStat[]; // Up to 4 flex items
}

export interface CompTrait {
  apiName: string;
  name: string;
  iconUrl: string;
  numUnits: number;
  style: number;
}

export interface MetaComp {
  id: string;
  name: string;
  tier: TierGrade;
  playstyle: PlaystyleTag;
  avgPlacement: number;
  bayesianScore: number;
  top4Rate: number; // 0..100
  winRate: number; // 0..100 (Top 1%)
  pickRate: number; // avg appearances per lobby (0..8) or % of boards
  sampleCount: number;
  avgLevel: number;
  placementDistribution: number[]; // length 8: counts for #1..#8
  units: CompUnit[];
  traits: CompTrait[];
  carries: string[]; // apiNames of primary carries
  trendDelta?: number; // Change in avgPlacement vs previous snapshot (negative = improved!)
  isNew?: boolean;
  teamPlannerString?: string | null;
}

export interface VerifiedStarStat {
  star: number; // 1, 2, 3
  sampleCount: number;
  avgPlacement: number;
  winRate: number;
  top4Rate: number;
}

export interface VerifiedUnitStat {
  apiName: string;
  name: string;
  cost: number;
  iconUrl: string;
  traits: string[];
  tier: TierGrade;
  sampleCount: number;
  pickRate: number; // % of all boards
  avgPlacement: number;
  top4Rate: number;
  winRate: number;
  threeStarRate: number; // % among appearances
  starBreakdown: VerifiedStarStat[];
  bestItems: Array<{
    apiName: string;
    name: string;
    iconUrl: string;
    sampleCount: number;
    avgPlacement: number;
    delta: number; // negative = improves placement vs unit average!
  }>;
}

export interface VerifiedItemStat {
  apiName: string;
  name: string;
  iconUrl: string;
  composition: string[];
  tier: TierGrade;
  sampleCount: number;
  pickRate: number; // % of all boards
  avgPlacement: number;
  top4Rate: number;
  winRate: number;
  bestHolders: Array<{
    apiName: string;
    name: string;
    cost: number;
    iconUrl: string;
    sampleCount: number;
    avgPlacement: number;
    delta?: number;
  }>;
}

export interface VerifiedTraitStat {
  apiName: string;
  name: string;
  iconUrl: string;
  numUnits: number;
  style: number;
  tier: TierGrade;
  sampleCount: number;
  pickRate: number; // % of all boards
  avgPlacement: number;
  top4Rate: number;
  winRate: number;
}

export interface CombatModelWeights {
  trainedMatches: number;
  trainedBoards: number;
  validationAccuracy: number; // e.g. 81.7
  logisticScale: number; // Bradley-Terry k parameter
  // "unitApi:star" -> empirical placement delta (4.50 - smoothedAvgPlace)
  unitStarDelta: Record<string, number>;
  // "itemApi" -> empirical placement delta
  itemDelta: Record<string, number>;
  // "traitName:style" or "traitApi:style" -> empirical placement delta
  traitStyleDelta: Record<string, number>;
}

export interface MetaSnapshot {
  generatedAt: string;
  dataSource: 'riot_live' | 'bootstrap_demo';
  patchVersion: string;
  setNumber: number;
  setName: string;
  totalMatchesAnalyzed: number;
  totalBoardsAnalyzed: number;
  regions: ServerRegion[];
  comps: MetaComp[];
  augments?: AugmentStat[];
  unitStats?: VerifiedUnitStat[];
  itemStats?: VerifiedItemStat[];
  traitStats?: VerifiedTraitStat[];
  combatModel?: CombatModelWeights;
}

export interface SyncConfig {
  riotApiKey: string;
  regions: ServerRegion[];
  syncIntervalMinutes: number; // 15, 30, 60, 180, 0 (manual)
  matchesPerRegionCycle: number; // e.g. 60 new matches per cycle
  rollingHoursWindow: number; // e.g. 72h
  remoteSnapshotUrl: string; // Optional GitHub Actions raw comps.json URL
}

export interface SyncProgress {
  status: 'idle' | 'syncing_cdragon' | 'harvesting_riot' | 'clustering' | 'error';
  message: string;
  fetchedMatchesThisRun: number;
  targetMatchesThisRun: number;
  totalMatchesInDb: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  nextScheduledAt: string | null;
}
