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
  subscribeLiveEvents,
  triggerSyncNow,
} from './apiClient';
import { FilterBar, FilterState } from './components/FilterBar';
import { CompCard } from './components/CompCard';
import { AugmentTierView } from './components/AugmentTierView';
import { ItemsUnitsTierView } from './components/ItemsUnitsTierView';
import { TeamBuilderView } from './components/TeamBuilderView';
import { DataExplorerView } from './components/DataExplorerView';
import { RerollCalculatorView } from './components/RerollCalculatorView';
import { OverlayPinView } from './components/OverlayPinView';
import { SyncStatusModal } from './components/SyncStatusModal';
import {
  RefreshCw,
  Settings2,
  Database,
  Sparkles,
  Radio,
  MonitorSmartphone,
  LayoutGrid,
  Swords,
  Hammer,
  Filter,
  Dices,
  Download,
} from 'lucide-react';

type ActiveTab = 'comps' | 'items' | 'builder' | 'explorer' | 'reroll' | 'augments';

function getInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'comps';
  const params = new URLSearchParams(window.location.search);
  if (params.get('build')) return 'builder';
  const t = params.get('tab');
  if (
    t === 'augments' ||
    t === 'items' ||
    t === 'builder' ||
    t === 'explorer' ||
    t === 'reroll'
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
  const [isOverlayRoute, setIsOverlayRoute] = useState(
    () => window.location.hash === '#overlay'
  );
  const [snapshot, setSnapshot] = useState<MetaSnapshot | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [webRefreshing, setWebRefreshing] = useState(false);
  const [progress, setProgress] = useState<SyncProgress>({
    status: 'idle',
    message: 'Đang tải dữ liệu Meta...',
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
    const unsubGameStatus = window.macMetaTft?.onGameStatusChanged?.((st) => {
      setGameStatus(st);
    });

    return () => {
      unsubEvents();
      unsubElectronPin?.();
      unsubGameStatus?.();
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

  // Dedicated Transparent Click-Through HUD Overlay (#overlay) for macOS Electron App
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

  const lastUpdatedLabel = snapshot?.generatedAt
    ? new Date(snapshot.generatedAt).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      })
    : '--:--';

  const navItems: Array<{ id: ActiveTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
    {
      id: 'comps',
      label: `Đội hình Meta (${snapshot?.comps.length ?? 0})`,
      shortLabel: 'Đội hình',
      icon: <LayoutGrid className="w-4 h-4" />,
    },
    {
      id: 'items',
      label: 'Tướng • Đồ • Tộc Hệ',
      shortLabel: 'Tướng/Đồ',
      icon: <Swords className="w-4 h-4" />,
    },
    {
      id: 'builder',
      label: 'Xếp Bài & Đấu Thử Win%',
      shortLabel: 'Đấu Win%',
      icon: <Hammer className="w-4 h-4" />,
    },
    {
      id: 'explorer',
      label: 'Data Explorer',
      shortLabel: 'Explorer',
      icon: <Filter className="w-4 h-4" />,
    },
    {
      id: 'reroll',
      label: 'Máy Tính Roll',
      shortLabel: 'Roll %',
      icon: <Dices className="w-4 h-4" />,
    },
    {
      id: 'augments',
      label: `Lõi S–F (${snapshot?.augments?.length ?? 0})`,
      shortLabel: 'Lõi S–F',
      icon: <Sparkles className="w-4 h-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 pb-24 md:pb-16 flex flex-col">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 bg-[#0d111a]/95 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-rose-500 flex items-center justify-center font-black text-slate-950 text-base shadow-lg shadow-amber-500/20">
              TFT
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-extrabold text-base tracking-tight text-white">
                  Mac Tactician
                </h1>
                {snapshot && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {snapshot.setName} • Patch {snapshot.patchVersion}
                  </span>
                )}
                <span
                  className={`hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                    snapshot?.dataSource === 'riot_live'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  {snapshot?.dataSource === 'riot_live'
                    ? `Live Riot API (${snapshot.regions.map((r) => r.toUpperCase()).join(', ')})`
                    : 'Dữ liệu CDragon'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isSyncing && isLocalBackend
                  ? progress.message
                  : `Cập nhật ${lastUpdatedLabel} • Xác minh từ ${(
                      snapshot?.totalMatchesAnalyzed ?? 0
                    ).toLocaleString('vi-VN')} trận Thách Đấu / Cao Thủ (${(
                      snapshot?.totalBoardsAnalyzed ?? 0
                    ).toLocaleString('vi-VN')} bàn thật)`}
              </p>
            </div>
          </div>

          {/* Right Header Controls (Context-aware: Public Web vs Local Mac App) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleRefreshClick}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161d2b] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {isSyncing ? 'Đang tải...' : 'Làm mới'}
              </span>
            </button>

            {isLocalBackend ? (
              <>
                {window.macMetaTft?.isElectron && (
                  <button
                    type="button"
                    onClick={() => {
                      if (pinnedComp) handlePinComp(pinnedComp);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161d2b] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-amber-300 transition cursor-pointer"
                  >
                    <MonitorSmartphone className="w-3.5 h-3.5" />
                    HUD Trong Trận
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSyncModalOpen(true)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-bold shadow-md shadow-amber-500/15 transition cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  Cấu hình Riot API
                </button>
              </>
            ) : (
              <a
                href="https://github.com/RyoPg/mac-tactician/releases/latest"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-bold shadow-md shadow-amber-500/15 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Tải App macOS (HUD Tự đọc Lõi & Win%)
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 pt-4 space-y-4 flex-1">
        {/* macOS Screen Recording Permission Callout (Electron only) */}
        {window.macMetaTft?.isElectron && gameStatus?.screenPermission !== 'granted' && (
          <div className="bg-rose-950/50 border border-rose-500/40 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-rose-100">
              <strong>Cần cấp quyền Ghi màn hình (Screen Recording) trên macOS</strong> để App tự nhận diện <strong>3 Lõi Công Nghệ</strong> & <strong>Tỉ lệ thắng giao tranh %</strong> khi vào trận TFT. Sau khi bật cho <strong>Mac Tactician</strong>, hãy mở lại App.
            </div>
            <button
              type="button"
              onClick={() => window.macMetaTft?.openScreenPermissionSettings?.()}
              className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold shrink-0 cursor-pointer"
            >
              Mở Cài đặt Ghi màn hình →
            </button>
          </div>
        )}

        {/* Desktop Navigation Bar */}
        <div className="hidden md:flex items-center justify-between gap-3 overflow-x-auto">
          <div className="inline-flex items-center bg-[#121722] p-1 rounded-xl border border-slate-800/90 shadow">
            {navItems.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active View */}
        {activeTab === 'augments' ? (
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
        ) : activeTab === 'reroll' ? (
          <RerollCalculatorView />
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
              <div className="bg-[#121722] border border-slate-800 rounded-xl p-10 text-center space-y-2">
                <Database className="w-7 h-7 text-slate-500 mx-auto" />
                <div className="text-sm font-semibold text-slate-300">
                  {snapshot ? 'Không tìm thấy đội hình phù hợp với bộ lọc' : 'Đang tải dữ liệu đội hình Meta...'}
                </div>
                <div className="text-xs text-slate-500">
                  Hãy thử xóa bớt điều kiện lọc tướng/trang bị hoặc đợi dữ liệu tải xong.
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredComps.map((comp) => (
                  <CompCard
                    key={comp.id}
                    comp={comp}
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

      {/* Footer (SEO & Riot Legal Jibber Jabber Disclaimer) */}
      <footer className="max-w-7xl w-full mx-auto px-4 pt-10 pb-4 text-[11px] text-slate-500">
        <div className="border-t border-slate-800/80 pt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <p>
            <strong className="text-slate-300">Mac Tactician</strong> — Công cụ phân tích Đội hình Meta, Tướng/Trang bị/Tộc Hệ, Data Explorer, Máy tính Roll & Mô phỏng Tỉ lệ thắng giao tranh Đấu Trường Chân Lý.
          </p>
          <a
            href="https://github.com/RyoPg/mac-tactician"
            target="_blank"
            rel="noopener noreferrer"
            className="text-amber-400/90 hover:text-amber-300 shrink-0"
          >
            Mã nguồn mở trên GitHub →
          </a>
        </div>
        <p className="mt-1.5 text-[10px] text-slate-600">
          Mac Tactician không được chứng nhận bởi Riot Games và không phản ánh quan điểm hay ý kiến của Riot Games hoặc bất kỳ ai tham gia sản xuất, quản lý Đấu Trường Chân Lý. Teamfight Tactics và Riot Games là nhãn hiệu của Riot Games, Inc.
        </p>
      </footer>

      {/* Mobile Sticky Bottom Tab Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0d111a]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-6 px-1 py-1.5">
        {navItems.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[9px] font-bold transition cursor-pointer ${
              activeTab === tab.id ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            {tab.icon}
            <span>{tab.shortLabel}</span>
          </button>
        ))}
      </nav>

      {/* Riot API & Continuous Sync Settings Modal (Local/Electron mode only) */}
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
