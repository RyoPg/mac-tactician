import {
  AugmentStat,
  ChampionMeta,
  ItemMeta,
  MetaComp,
  MetaSnapshot,
  SyncConfig,
  SyncProgress,
  TraitMeta,
} from '../engine/types';
import { ExplorerDataset } from '../engine/verifiedAnalytics';

export interface CatalogResponse {
  setNumber: number;
  setName: string;
  champions: ChampionMeta[];
  traits: TraitMeta[];
  items: ItemMeta[];
  components?: ItemMeta[];
}

export interface ConfigResponse extends SyncConfig {
  hasApiKey: boolean;
  maskedApiKey: string;
}

export interface GameStatusInfo {
  inGame: boolean;
  autoScanEnabled: boolean;
  screenPermission: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown';
  isScanning: boolean;
  lastScanAt: string | null;
  lastDetectedCount: number;
}

export interface LiveDetectedAugmentHit {
  augment: AugmentStat;
  score: number;
  x: number;
  y: number;
  slotIndex: number;
  isRecommended?: boolean;
  contextualScore?: number;
  fitReason?: string;
}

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

declare global {
  interface Window {
    macMetaTft?: {
      isElectron: boolean;
      pinCompToOverlay: (comp: MetaComp) => Promise<void>;
      closeOverlay: () => Promise<void>;
      setOverlayExpanded?: (expanded: boolean) => Promise<void>;
      toggleClickThrough: () => Promise<boolean>;
      scanAugmentsNow?: () => Promise<{
        detected: AugmentStat[];
        hits?: LiveDetectedAugmentHit[];
        permissionDenied?: boolean;
        error?: string;
      }>;
      getGameStatus?: () => Promise<GameStatusInfo>;
      getLiveTelemetry?: () => Promise<LiveMatchTelemetry | null>;
      setAutoScan?: (enabled: boolean) => Promise<GameStatusInfo>;
      openScreenPermissionSettings?: () => Promise<void>;
      onPinnedCompUpdated: (cb: (comp: MetaComp) => void) => () => void;
      onClickThroughChanged: (cb: (enabled: boolean) => void) => () => void;
      onGameStatusChanged?: (cb: (status: GameStatusInfo) => void) => () => void;
      onAugmentsDetected?: (cb: (augments: LiveDetectedAugmentHit[]) => void) => () => void;
      onCombatChanged?: (
        cb: (combat: {
          inCombat: boolean;
          winRate: number | null;
          summaryLabel?: string;
          matchedTraits: string[];
          telemetry?: LiveMatchTelemetry | null;
        }) => void
      ) => () => void;
      onLiveTelemetryChanged?: (cb: (telemetry: LiveMatchTelemetry) => void) => () => void;
    };
  }
}

const CLOUD_RAW_BASE = 'https://raw.githubusercontent.com/RyoPg/mac-tactician/main/data';

export function isLocalBackendEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.macMetaTft?.isElectron) return true;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || window.location.protocol === 'file:';
}

const API_BASE =
  typeof window !== 'undefined' && window.location.protocol === 'file:'
    ? 'http://127.0.0.1:4577'
    : '';

async function fetchWithCloudFallback<T>(
  localApiPath: string,
  cloudFileName: string
): Promise<T> {
  // 1. In Electron or localhost dev/preview, prefer local Node/SQLite backend,
  //    then local bundled ./data/ BEFORE falling back to remote GitHub raw JSON.
  if (isLocalBackendEnvironment()) {
    try {
      const res = await fetch(`${API_BASE}${localApiPath}`);
      if (res.ok) return (await res.json()) as T;
    } catch {
      // Fallback to local bundled asset below
    }

    try {
      const bundledRes = await fetch(`./data/${cloudFileName}`);
      if (bundledRes.ok) return (await bundledRes.json()) as T;
    } catch {
      // Fallback to cloud raw JSON below
    }
  }

  // 2. On Public Web (GitHub Pages / Vercel), fetch latest live data from GitHub main branch (cache-busted per 5 min)
  const cacheBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  try {
    const cloudRes = await fetch(`${CLOUD_RAW_BASE}/${cloudFileName}?v=${cacheBucket}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (cloudRes.ok) return (await cloudRes.json()) as T;
  } catch {
    // Fallback to bundled static asset in ./data/
  }

  // 3. Bundled static fallback in public/data/
  const bundledRes = await fetch(`./data/${cloudFileName}`);
  if (!bundledRes.ok) throw new Error(`HTTP ${bundledRes.status}`);
  return (await bundledRes.json()) as T;
}

/** Synthesize catalog from snapshot if catalog.json isn't available yet */
function synthesizeCatalogFromSnapshot(snap: MetaSnapshot): CatalogResponse {
  const champMap = new Map<string, ChampionMeta>();
  const traitMap = new Map<string, TraitMeta>();
  const itemMap = new Map<string, ItemMeta>();

  for (const c of snap.comps || []) {
    for (const t of c.traits) {
      if (!traitMap.has(t.apiName)) {
        traitMap.set(t.apiName, {
          apiName: t.apiName,
          name: t.name,
          iconUrl: t.iconUrl,
          effects: [{ minUnits: Math.max(1, t.numUnits), maxUnits: 99, style: t.style || 3 }],
        });
      }
    }
    for (const u of c.units) {
      if (!champMap.has(u.apiName)) {
        champMap.set(u.apiName, {
          apiName: u.apiName,
          name: u.name,
          cost: u.cost,
          traits: u.traits,
          iconUrl: u.iconUrl,
          role: u.isMainTank ? 'Tank' : u.isCarry ? 'Carry' : null,
          teamPlannerCode: null,
        });
      }
      for (const it of [...u.bisItems, ...u.altItems]) {
        if (!itemMap.has(it.apiName)) {
          itemMap.set(it.apiName, {
            apiName: it.apiName,
            name: it.name,
            iconUrl: it.iconUrl,
            composition: [],
            isCraftable: true,
            isEmblem: false,
            isRadiant: false,
            isArtifact: false,
          });
        }
      }
    }
  }

  return {
    setNumber: snap.setNumber,
    setName: snap.setName,
    champions: [...champMap.values()].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name)),
    traits: [...traitMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    items: [...itemMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    components: [],
  };
}

function dedupeByKey<T>(items: T[] | undefined, getKey: (item: T) => string): T[] {
  if (!Array.isArray(items)) return [];
  const map = new Map<string, T>();
  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) {
      map.set(key, item);
    }
  }
  return [...map.values()];
}

function isValidAugmentRarity(val: unknown): val is 'silver' | 'gold' | 'prismatic' {
  return val === 'silver' || val === 'gold' || val === 'prismatic';
}

export function normalizeSnapshot(snap: MetaSnapshot): MetaSnapshot {
  const dedupedAugments = dedupeByKey(snap.augments, (a) => a.apiName).map((a) => {
    const canonicalRarity = isValidAugmentRarity(a.rarityTag)
      ? a.rarityTag
      : isValidAugmentRarity(a.rarity)
        ? a.rarity
        : 'gold';
    return {
      ...a,
      rarity: canonicalRarity,
      rarityTag: canonicalRarity,
    };
  });

  return {
    ...snap,
    comps: dedupeByKey(snap.comps, (c) => c.id),
    unitStats: dedupeByKey(snap.unitStats, (u) => u.apiName),
    itemStats: dedupeByKey(snap.itemStats, (it) => it.apiName),
    traitStats: dedupeByKey(snap.traitStats, (t) => `${t.apiName}:${t.numUnits}:${t.style}`),
    augments: dedupedAugments,
  };
}

export async function fetchMetaSnapshot(): Promise<MetaSnapshot> {
  const snap = await fetchWithCloudFallback<MetaSnapshot>('/api/comps', 'comps.json');
  return normalizeSnapshot(snap);
}

export async function fetchCatalog(fallbackSnap?: MetaSnapshot | null): Promise<CatalogResponse> {
  try {
    return await fetchWithCloudFallback<CatalogResponse>('/api/catalog', 'catalog.json');
  } catch {
    if (fallbackSnap) return synthesizeCatalogFromSnapshot(fallbackSnap);
    const snap = await fetchMetaSnapshot();
    return synthesizeCatalogFromSnapshot(snap);
  }
}

export async function fetchExplorerDataset(): Promise<ExplorerDataset | null> {
  try {
    return await fetchWithCloudFallback<ExplorerDataset>('/api/explorer', 'explorer_boards.json');
  } catch {
    return null;
  }
}

export async function fetchSyncConfig(): Promise<ConfigResponse | null> {
  if (!isLocalBackendEnvironment()) return null;
  try {
    const res = await fetch(`${API_BASE}/api/config`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function updateSyncConfig(
  patch: Partial<SyncConfig> & { triggerSync?: boolean }
): Promise<ConfigResponse> {
  const res = await fetch(`${API_BASE}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function triggerSyncNow(forceRefreshCDragon = false): Promise<void> {
  if (!isLocalBackendEnvironment()) return;
  await fetch(`${API_BASE}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forceRefreshCDragon }),
  });
}

export function subscribeLiveEvents(handlers: {
  onProgress?: (p: SyncProgress) => void;
  onSnapshot?: (s: MetaSnapshot) => void;
}): () => void {
  // Static Web hosting (GitHub Pages / Vercel) does not have an SSE /api/events endpoint
  if (!isLocalBackendEnvironment()) {
    return () => {};
  }

  const es = new EventSource(`${API_BASE}/api/events`);

  es.addEventListener('progress', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data) as SyncProgress;
      handlers.onProgress?.(data);
    } catch {}
  });

  es.addEventListener('snapshot', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data) as MetaSnapshot;
      handlers.onSnapshot?.(normalizeSnapshot(data));
    } catch {}
  });

  return () => {
    es.close();
  };
}
