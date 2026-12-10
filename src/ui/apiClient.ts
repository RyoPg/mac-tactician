import {
  ChampionMeta,
  ItemMeta,
  MetaComp,
  MetaSnapshot,
  SyncConfig,
  SyncProgress,
  TraitMeta,
} from '../engine/types';

export interface CatalogResponse {
  setNumber: number;
  setName: string;
  champions: ChampionMeta[];
  traits: TraitMeta[];
  items: ItemMeta[];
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

declare global {
  interface Window {
    macMetaTft?: {
      isElectron: boolean;
      pinCompToOverlay: (comp: MetaComp) => Promise<void>;
      closeOverlay: () => Promise<void>;
      setOverlayExpanded?: (expanded: boolean) => Promise<void>;
      toggleClickThrough: () => Promise<boolean>;
      scanAugmentsNow?: () => Promise<{
        detected: any[];
        permissionDenied?: boolean;
        error?: string;
      }>;
      getGameStatus?: () => Promise<GameStatusInfo>;
      setAutoScan?: (enabled: boolean) => Promise<GameStatusInfo>;
      openScreenPermissionSettings?: () => Promise<void>;
      onPinnedCompUpdated: (cb: (comp: MetaComp) => void) => () => void;
      onClickThroughChanged: (cb: (enabled: boolean) => void) => () => void;
      onGameStatusChanged?: (cb: (status: GameStatusInfo) => void) => () => void;
      onAugmentsDetected?: (cb: (augments: any[]) => void) => () => void;
      onWinRateUpdated?: (
        cb: (estimate: {
          winRate: number;
          matchedCompName: string | null;
          matchedTraits: string[];
          source: string;
        }) => void
      ) => () => void;
    };
  }
}

const API_BASE =
  typeof window !== 'undefined' && window.location.protocol === 'file:'
    ? 'http://127.0.0.1:4577'
    : '';

export async function fetchMetaSnapshot(): Promise<MetaSnapshot> {
  const res = await fetch(`${API_BASE}/api/comps`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function fetchCatalog(): Promise<CatalogResponse> {
  const res = await fetch(`${API_BASE}/api/catalog`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function fetchSyncConfig(): Promise<ConfigResponse> {
  const res = await fetch(`${API_BASE}/api/config`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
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
      handlers.onSnapshot?.(data);
    } catch {}
  });

  return () => {
    es.close();
  };
}
