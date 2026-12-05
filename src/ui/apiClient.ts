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

declare global {
  interface Window {
    macMetaTft?: {
      isElectron: boolean;
      pinCompToOverlay: (comp: MetaComp) => Promise<void>;
      closeOverlay: () => Promise<void>;
      toggleClickThrough: () => Promise<boolean>;
      onPinnedCompUpdated: (cb: (comp: MetaComp) => void) => () => void;
      onClickThroughChanged: (cb: (enabled: boolean) => void) => () => void;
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
