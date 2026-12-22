import React, { useEffect, useMemo, useState } from 'react';
import { MetaComp, MetaSnapshot, SyncProgress } from '../engine/types';
import {
  CatalogResponse,
  ConfigResponse,
  fetchCatalog,
  fetchMetaSnapshot,
  fetchSyncConfig,
  GameStatusInfo,
  isLocalBackendEnvironment,
  LiveDetectedAugmentHit,
  LiveMatchTelemetry,
  subscribeLiveEvents,
  triggerSyncNow,
} from './apiClient';
import { FilterBar, FilterState } from './components/FilterBar';
import { CompCard } from './components/CompCard';
import { AugmentTierView } from './components/AugmentTierView';
import { ItemsUnitsTierView } from './components/ItemsUnitsTierView';
import { TeamBuilderView } from './components/TeamBuilderView';
import { DataExplorerView } from './components/DataExplorerView';
import { LiveMatchView } from './components/LiveMatchView';
import { OverlayPinView } from './components/OverlayPinView';
import { SyncStatusModal } from './components/SyncStatusModal';
import {
  RefreshCw,
  Settings2,
  Database,
  Sparkles,
  Activity,
  LayoutGrid,
  Swords,
  Hammer,
  Filter,
  Download,
} from 'lucide-react';

type ActiveTab = 'comps' | 'items' | 'builder' | 'explorer' | 'augments' | 'live';

function getInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'comps';
  const params = new URLSearchParams(window.location.search);
  if (params.get('build')) return 'builder';
  const t = params.get('tab');
  if (t === 'live' && Boolean(window.macMetaTft?.isElectron)) {
    return 'live';
  }
  if (
    t === 'augments' ||
    t === 'items' ||
    t === 'builder' ||
    t === 'explorer'
  ) {
    return t;
  }
  return 'comps';
}

function getSharedCompId(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('comp');
}

export const App: React.FC = () => {
  const isLocalBackend = isLocalBackendEnvironment();
  const isElectronApp = typeof window !== 'undefined' && Boolean(window.macMetaTft?.isElectron);
  const [isOverlayRoute, setIsOverlayRoute] = useState(
    () => window.location.hash === '#overlay'
  );
  const [snapshot, setSnapshot] = useState<MetaSnapshot | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [webRefreshing, setWebRefreshing] = useState(false);
  const [progress, setProgress] = useState<SyncProgress>({
    status: 'idle',
    message: 'Đang tải dữ liệu...',
    fetchedMatchesThisRun: 0,
    targetMatchesThisRun: 0,
    totalMatchesInDb: 0,
    lastSyncedAt: null,
    lastError: null,
    nextScheduledAt: null,
  });

  const [pinnedComp, setPinnedComp] = useState<MetaComp | null>(null);
  const [builderSeedComp, setBuilderSeedComp] = useState<MetaComp | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>(getInitialTab);
  const [gameStatus, setGameStatus] = useState<GameStatusInfo | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<LiveMatchTelemetry | null>(null);
  const [liveAugmentHits, setLiveAugmentHits] = useState<LiveDetectedAugmentHit[]>([]);
  const sharedCompId = useMemo(getSharedCompId, []);

  const [filters, setFilters] = useState<FilterState>({
    search: '',
    tier: 'ALL',
    playstyle: 'ALL',
    championApi: '',
    traitName: '',
    itemApi: '',
    sortBy: 'meta_score',
  });

  useEffect(() => {
    const onHash = () => setIsOverlayRoute(window.location.hash === '#overlay');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (isOverlayRoute) {
      document.documentElement.style.backgroundColor = 'transparent';
      document.body.style.backgroundColor = 'transparent';
    } else {
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
    }
  }, [isOverlayRoute]);

  const loadAllData = async () => {
    try {
      const snap = await fetchMetaSnapshot();
      setSnapshot(snap);
      if (snap.comps.length > 0) {
        setPinnedComp((prev) => prev || snap.comps[0]);
      }
      const cat = await fetchCatalog(snap);
      setCatalog(cat);
    } catch {}
  };

  useEffect(() => {
    loadAllData();
    fetchSyncConfig().then(setConfig).catch(() => {});

    const unsubEvents = subscribeLiveEvents({
      onProgress: (p) => setProgress(p),
      onSnapshot: (s) => {
        setSnapshot(s);
        fetchCatalog(s).then(setCatalog).catch(() => {});
      },
    });

    const unsubElectronPin = window.macMetaTft?.onPinnedCompUpdated?.((comp) => {
      setPinnedComp(comp);
    });
    window.macMetaTft?.getGameStatus?.().then((st) => {
      if (st) setGameStatus(st);
    });
    window.macMetaTft?.getLiveTelemetry?.().then((t) => {
      if (t) setLiveTelemetry(t);
    });
    const unsubGameStatus = window.macMetaTft?.onGameStatusChanged?.((st) => {
      setGameStatus(st);
    });
    const unsubLiveTelemetry = window.macMetaTft?.onLiveTelemetryChanged?.((t) => {
      if (t) setLiveTelemetry(t);
    });
    const unsubAugments = window.macMetaTft?.onAugmentsDetected?.((hits) => {
      setLiveAugmentHits(Array.isArray(hits) ? hits.slice(0, 3) : []);
    });
    const unsubCombat = window.macMetaTft?.onCombatChanged?.((c) => {
      if (c?.telemetry) setLiveTelemetry(c.telemetry);
    });

    return () => {
      unsubEvents();
      unsubElectronPin?.();
      unsubGameStatus?.();
      unsubLiveTelemetry?.();
      unsubAugments?.();
      unsubCombat?.();
    };
  }, []);

  const handleRefreshClick = async () => {
    if (isLocalBackend) {
      triggerSyncNow(false);
    } else {
      setWebRefreshing(true);
      await loadAllData();
      setWebRefreshing(false);
    }
  };

  const handlePinComp = async (comp: MetaComp) => {
    setPinnedComp(comp);
    if (window.macMetaTft?.isElectron) {
      await window.macMetaTft.pinCompToOverlay(comp);
    }
  };

  const handleOpenInBuilder = (comp: MetaComp) => {
    setBuilderSeedComp(comp);
    setActiveTab('builder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filteredComps = useMemo(() => {
    const list = snapshot?.comps ? [...snapshot.comps] : [];
    const q = filters.search.trim().toLowerCase();

    const matchesFilter = list.filter((c) => {
      if (filters.tier !== 'ALL' && c.tier !== filters.tier) return false;
      if (filters.playstyle !== 'ALL' && c.playstyle !== filters.playstyle) return false;
      if (filters.championApi && !c.units.some((u) => u.apiName === filters.championApi)) {
        return false;
      }
      if (filters.traitName && !c.traits.some((t) => t.name === filters.traitName)) {
        return false;
      }
      if (
        filters.itemApi &&
        !c.units.some((u) => u.bisItems.some((it) => it.apiName === filters.itemApi))
      ) {
        return false;
      }
      if (q) {
        const inName = c.name.toLowerCase().includes(q);
        const inUnits = c.units.some((u) => u.name.toLowerCase().includes(q));
        const inTraits = c.traits.some((t) => t.name.toLowerCase().includes(q));
        const inItems = c.units.some((u) =>
          u.bisItems.some((it) => it.name.toLowerCase().includes(q))
        );
        if (!inName && !inUnits && !inTraits && !inItems) return false;
      }
      return true;
    });

    matchesFilter.sort((a, b) => {
      if (sharedCompId) {
        if (a.id === sharedCompId) return -1;
        if (b.id === sharedCompId) return 1;
      }
      switch (filters.sortBy) {
        case 'avg_place':
          return a.avgPlacement - b.avgPlacement;
        case 'top4':
          return b.top4Rate - a.top4Rate;
        case 'win':
          return b.winRate - a.winRate;
        case 'pick':
          return b.pickRate - a.pickRate;
        case 'meta_score':
        default:
          return a.bayesianScore - b.bayesianScore;
      }
    });

    return matchesFilter;
  }, [snapshot, filters, sharedCompId]);

  // Transparent Click-Through HUD Overlay (#overlay)
  if (isOverlayRoute) {
    return (
      <div className="w-screen h-screen bg-transparent">
        <OverlayPinView
          pinnedComp={pinnedComp}
          allComps={snapshot?.comps || []}
          augments={snapshot?.augments || []}
          onSelectComp={setPinnedComp}
          onCloseOverlay={() => {
            if (window.macMetaTft?.closeOverlay) {
              window.macMetaTft.closeOverlay();
            } else {
              window.location.hash = '';
            }
          }}
        />
      </div>
    );
  }

  const isSyncing =
    webRefreshing ||
    progress.status === 'syncing_cdragon' ||
    progress.status === 'harvesting_riot' ||
    progress.status === 'clustering';

  const navItems: Array<{ id: ActiveTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
    {
      id: 'comps',
      label: 'Đội hình Meta',
      shortLabel: 'Đội hình',
      icon: <LayoutGrid className="w-3.5 h-3.5" />,
    },
    {
      id: 'items',
      label: 'Tướng & Trang bị',
      shortLabel: 'Tướng/Đồ',
      icon: <Swords className="w-3.5 h-3.5" />,
    },
    {
      id: 'builder',
      label: 'Xếp Đội Hình',
      shortLabel: 'Xếp bài',
      icon: <Hammer className="w-3.5 h-3.5" />,
    },
    {
      id: 'explorer',
      label: 'Data Explorer',
      shortLabel: 'Explorer',
      icon: <Filter className="w-3.5 h-3.5" />,
    },
    {
      id: 'augments',
      label: 'Lõi Công Nghệ',
      shortLabel: 'Lõi',
      icon: <Sparkles className="w-3.5 h-3.5" />,
    },
    ...(isElectronApp
      ? [
          {
            id: 'live' as ActiveTab,
            label: 'Trận Đấu Live',
            shortLabel: 'Live',
            icon: (
              <span className="relative inline-flex items-center">
                <Activity className="w-3.5 h-3.5" />
                {gameStatus?.inGame && (
                  <span className="ml-1 w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[#18191D] text-[#E6E8EB] pb-20 md:pb-12 flex flex-col">
      {/* Flat Top Header + Integrated Tab Bar */}
      <header className="sticky top-0 z-30 bg-[#1F2227] border-b border-[#30343B]">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-5 h-12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded bg-[#F0A44E] flex items-center justify-center font-extrabold text-[#111317] text-[11px] tracking-tight shrink-0">
              TFT
            </div>
            <h1 className="font-bold text-[14px] tracking-tight text-[#E6E8EB] whitespace-nowrap">
              Mac Tactician
            </h1>
            {snapshot && (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums bg-[#2B2F36] text-[#9AA0A8] border border-[#30343B] whitespace-nowrap">
                {snapshot.setName} • Patch {snapshot.patchVersion}
              </span>
            )}
            {isSyncing && isLocalBackend && (
              <span className="hidden lg:inline text-[11px] text-[#9AA0A8] truncate">
                {progress.message}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleRefreshClick}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#22252A] hover:bg-[#2A2E35] border border-[#30343B] text-xs font-medium text-[#E6E8EB] disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#F0A44E] ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {isSyncing ? 'Đang tải...' : 'Làm mới'}
              </span>
            </button>

            {isLocalBackend ? (
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#F0A44E] hover:bg-[#F3B164] text-[#111317] text-xs font-semibold transition cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Riot API</span>
              </button>
            ) : (
              <a
                href="https://github.com/RyoPg/mac-tactician/releases/latest"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#F0A44E] hover:bg-[#F3B164] text-[#111317] text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                Tải App macOS
              </a>
            )}
          </div>
        </div>

        {/* Desktop Flat Tab Bar */}
        <div className="hidden md:block border-t border-[#30343B] bg-[#1B1D21]">
          <div className="max-w-[1320px] mx-auto px-3 sm:px-5 flex items-center overflow-x-auto">
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap border-b-2 transition cursor-pointer ${
                    active
                      ? 'bg-[#2B2F36] text-[#F0A44E] border-[#F0A44E]'
                      : 'text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#22252A] border-transparent'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1320px] w-full mx-auto px-3 sm:px-5 pt-3.5 space-y-3 flex-1">
        {/* macOS Screen Recording Permission Notice (Electron only) */}
        {window.macMetaTft?.isElectron && gameStatus?.screenPermission !== 'granted' && (
          <div className="bg-[#22252A] border border-[#E06C75]/50 border-l-[3px] border-l-[#E06C75] rounded px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-[#E6E8EB]">
              <strong className="text-[#E06C75]">Cần cấp quyền Ghi màn hình (Screen Recording)</strong> để tự đọc Lõi & Tỉ lệ thắng trong trận TFT.
            </div>
            <button
              type="button"
              onClick={() => window.macMetaTft?.openScreenPermissionSettings?.()}
              className="px-2.5 py-1 rounded bg-[#E06C75] hover:bg-[#e57e86] text-[#111317] font-semibold shrink-0 transition cursor-pointer"
            >
              Mở Cài đặt
            </button>
          </div>
        )}

        {/* Active View */}
        {isElectronApp && activeTab === 'live' ? (
          <LiveMatchView
            snapshot={snapshot}
            catalog={catalog}
            gameStatus={gameStatus}
            telemetry={liveTelemetry}
            augmentHits={liveAugmentHits}
            onToggleAutoScan={(enabled) => {
              window.macMetaTft?.setAutoScan?.(enabled).then((st) => {
                if (st) setGameStatus(st);
              });
            }}
            onOpenScreenSettings={() => {
              window.macMetaTft?.openScreenPermissionSettings?.();
            }}
          />
        ) : activeTab === 'augments' ? (
          <AugmentTierView augments={snapshot?.augments || []} />
        ) : activeTab === 'items' ? (
          <ItemsUnitsTierView snapshot={snapshot} catalog={catalog} />
        ) : activeTab === 'builder' ? (
          <TeamBuilderView
            catalog={catalog}
            comps={snapshot?.comps || []}
            snapshot={snapshot}
            seedComp={builderSeedComp}
            onConsumedSeed={() => setBuilderSeedComp(null)}
          />
        ) : activeTab === 'explorer' ? (
          <DataExplorerView snapshot={snapshot} catalog={catalog} />
        ) : (
          <>
            <FilterBar
              filters={filters}
              onChange={setFilters}
              catalog={catalog}
              totalShown={filteredComps.length}
              totalComps={snapshot?.comps.length ?? 0}
            />

            {filteredComps.length === 0 ? (
              <div className="bg-[#22252A] border border-[#30343B] rounded-md p-10 text-center space-y-2">
                <Database className="w-6 h-6 text-[#9AA0A8] mx-auto" />
                <div className="text-sm font-semibold text-[#E6E8EB]">
                  {snapshot ? 'Không tìm thấy đội hình phù hợp' : 'Đang tải dữ liệu đội hình...'}
                </div>
                <div className="text-xs text-[#9AA0A8]">
                  Thử xóa bớt điều kiện lọc hoặc đợi dữ liệu tải xong.
                </div>
              </div>
            ) : (
              <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden divide-y divide-[#30343B]">
                {filteredComps.map((comp) => (
                  <CompCard
                    key={comp.id}
                    comp={comp}
                    catalog={catalog}
                    onPinComp={handlePinComp}
                    onOpenInBuilder={handleOpenInBuilder}
                    isPinned={pinnedComp?.id === comp.id}
                    defaultExpanded={sharedCompId === comp.id}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-[1320px] w-full mx-auto px-3 sm:px-5 pt-10 pb-3 text-[11px] text-[#9AA0A8]">
        <div className="border-t border-[#30343B] pt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <p>
            <strong className="text-[#E6E8EB] font-semibold">Mac Tactician</strong> — Đội hình Meta, Tướng/Trang bị, Xếp bài & Data Explorer TFT.
          </p>
          <a
            href="https://github.com/RyoPg/mac-tactician"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#F0A44E] hover:underline shrink-0"
          >
            GitHub →
          </a>
        </div>
        <p className="mt-1 text-[10px] text-[#74849A] leading-relaxed">
          Mac Tactician không được chứng nhận bởi Riot Games. Teamfight Tactics và Riot Games là nhãn hiệu của Riot Games, Inc.
        </p>
      </footer>

      {/* Mobile Sticky Bottom Tab Navigation */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#1F2227] border-t border-[#30343B] grid ${
          isElectronApp ? 'grid-cols-6' : 'grid-cols-5'
        } px-1 py-1`}
      >
        {navItems.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded text-[9px] font-semibold transition cursor-pointer ${
              activeTab === tab.id ? 'text-[#F0A44E] bg-[#2B2F36]' : 'text-[#9AA0A8]'
            }`}
          >
            {tab.icon}
            <span>{tab.shortLabel}</span>
          </button>
        ))}
      </nav>

      {/* Riot API Settings Modal (Local/Electron mode only) */}
      {isLocalBackend && (
        <SyncStatusModal
          open={syncModalOpen}
          onClose={() => setSyncModalOpen(false)}
          config={config}
          progress={progress}
          onConfigUpdated={(updated) => setConfig(updated)}
        />
      )}
    </div>
  );
};
