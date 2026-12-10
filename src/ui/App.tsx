import React, { useEffect, useMemo, useState } from 'react';
import { MetaComp, MetaSnapshot, SyncProgress } from '../engine/types';
import {
  CatalogResponse,
  ConfigResponse,
  fetchCatalog,
  fetchMetaSnapshot,
  fetchSyncConfig,
  GameStatusInfo,
  subscribeLiveEvents,
  triggerSyncNow,
} from './apiClient';
import { FilterBar, FilterState } from './components/FilterBar';
import { CompCard } from './components/CompCard';
import { AugmentTierView } from './components/AugmentTierView';
import { OverlayPinView } from './components/OverlayPinView';
import { SyncStatusModal } from './components/SyncStatusModal';
import {
  RefreshCw,
  Settings2,
  Pin,
  Database,
  Sparkles,
  Radio,
  MonitorSmartphone,
  LayoutGrid,
} from 'lucide-react';

export const App: React.FC = () => {
  const [isOverlayRoute, setIsOverlayRoute] = useState(
    () => window.location.hash === '#overlay'
  );
  const [snapshot, setSnapshot] = useState<MetaSnapshot | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [progress, setProgress] = useState<SyncProgress>({
    status: 'idle',
    message: 'Đang kết nối...',
    fetchedMatchesThisRun: 0,
    targetMatchesThisRun: 0,
    totalMatchesInDb: 0,
    lastSyncedAt: null,
    lastError: null,
    nextScheduledAt: null,
  });

  const [pinnedComp, setPinnedComp] = useState<MetaComp | null>(null);
  const [webFloatingPreview, setWebFloatingPreview] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'comps' | 'augments'>('comps');
  const [gameStatus, setGameStatus] = useState<GameStatusInfo | null>(null);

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
    fetchMetaSnapshot()
      .then((snap) => {
        setSnapshot(snap);
        if (snap.comps.length > 0) {
          setPinnedComp((prev) => prev || snap.comps[0]);
        }
      })
      .catch(() => {});

    fetchCatalog().then(setCatalog).catch(() => {});
    fetchSyncConfig().then(setConfig).catch(() => {});

    const unsubEvents = subscribeLiveEvents({
      onProgress: (p) => setProgress(p),
      onSnapshot: (s) => {
        setSnapshot(s);
        fetchCatalog().then(setCatalog).catch(() => {});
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

  const handlePinComp = async (comp: MetaComp) => {
    setPinnedComp(comp);
    if (window.macMetaTft?.isElectron) {
      await window.macMetaTft.pinCompToOverlay(comp);
    } else {
      setWebFloatingPreview(true);
    }
  };

  const filteredComps = useMemo(() => {
    const list = snapshot?.comps ? [...snapshot.comps] : [];
    const q = filters.search.trim().toLowerCase();

    const matchesFilter = list.filter((c) => {
      if (filters.tier !== 'ALL' && c.tier !== filters.tier) return false;
      if (filters.playstyle !== 'ALL' && c.playstyle !== filters.playstyle) return false;
      if (
        filters.championApi &&
        !c.units.some((u) => u.apiName === filters.championApi)
      ) {
        return false;
      }
      if (
        filters.traitName &&
        !c.traits.some((t) => t.name === filters.traitName)
      ) {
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
  }, [snapshot, filters]);

  // Dedicated Transparent Click-Through HUD Overlay (#overlay)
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
    progress.status === 'syncing_cdragon' ||
    progress.status === 'harvesting_riot' ||
    progress.status === 'clustering';

  const lastUpdatedLabel = snapshot?.generatedAt
    ? new Date(snapshot.generatedAt).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '--:--';

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 pb-16">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 bg-[#0d111a]/95 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-rose-500 flex items-center justify-center font-black text-slate-950 text-base shadow-lg shadow-amber-500/20">
              TFT
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-base tracking-tight text-white">
                  Mac Tactician
                </h1>
                {snapshot && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {snapshot.setName} • Patch {snapshot.patchVersion}
                  </span>
                )}
                <span
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                    snapshot?.dataSource === 'riot_live'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  {snapshot?.dataSource === 'riot_live'
                    ? `Live Riot API (${snapshot.regions.map((r) => r.toUpperCase()).join(', ')})`
                    : 'Dữ liệu Khởi chạy CDragon'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isSyncing
                  ? progress.message
                  : `Cập nhật lúc ${lastUpdatedLabel} • Phân tích ${
                      snapshot?.totalMatchesAnalyzed ?? 0
                    } trận (${snapshot?.totalBoardsAnalyzed ?? 0} bàn đấu)`}
              </p>
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => triggerSyncNow(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161d2b] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Đang đồng bộ...' : 'Cập nhật ngay'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (pinnedComp) handlePinComp(pinnedComp);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161d2b] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-amber-300 transition cursor-pointer"
            >
              <MonitorSmartphone className="w-3.5 h-3.5" />
              Mini Overlay
            </button>

            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-bold shadow-md shadow-amber-500/15 transition cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Cấu hình Riot API
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 pt-5 space-y-4">
        {/* macOS Screen Recording Permission Callout */}
        {window.macMetaTft?.isElectron && gameStatus?.screenPermission !== 'granted' && (
          <div className="bg-rose-950/50 border border-rose-500/40 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-rose-100">
              <strong>Cần cấp quyền Ghi màn hình (Screen Recording) trên macOS</strong> để App tự nhận diện <strong>3 Lõi Công Nghệ</strong> & <strong>Tỉ lệ thắng %</strong> khi vào trận TFT. Sau khi bật cho <strong>Mac Tactician</strong>, hãy mở lại App.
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

        {/* Main Navigation Tabs: Comps vs Augments (S-F) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center bg-[#121722] p-1 rounded-xl border border-slate-800/90 shadow">
            <button
              type="button"
              onClick={() => setActiveTab('comps')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === 'comps'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Đội hình Meta ({snapshot?.comps.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('augments')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === 'augments'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Lõi Công Nghệ • Bậc S–F ({snapshot?.augments?.length ?? 0})
            </button>
          </div>
        </div>

        {/* Callout banner when Riot API Key hasn't been configured yet */}
        {snapshot?.dataSource === 'bootstrap_demo' && (
          <div className="bg-gradient-to-r from-indigo-950/70 via-[#131926] to-amber-950/40 border border-indigo-500/30 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="text-slate-200">
                <strong>Sẵn sàng sử dụng!</strong> Hệ thống đã tự tải toàn bộ tướng, tộc/hệ & trang bị tiếng Việt mới nhất của{' '}
                <strong>{snapshot.setName}</strong>. Dán <strong>Riot API Key</strong> miễn phí vào Cài đặt để bắt đầu kéo trận Thách Đấu / Cao Thủ thực tế liên tục 24/7.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-semibold shrink-0 cursor-pointer"
            >
              Nhập Riot API Key →
            </button>
          </div>
        )}

        {activeTab === 'augments' ? (
          <AugmentTierView augments={snapshot?.augments || []} />
        ) : (
          <>
            {/* Filter Bar */}
            <FilterBar
              filters={filters}
              onChange={setFilters}
              catalog={catalog}
              totalShown={filteredComps.length}
              totalComps={snapshot?.comps.length ?? 0}
            />

            {/* Comps List */}
            {filteredComps.length === 0 ? (
              <div className="bg-[#121722] border border-slate-800 rounded-xl p-10 text-center space-y-2">
                <Database className="w-7 h-7 text-slate-500 mx-auto" />
                <div className="text-sm font-semibold text-slate-300">
                  Không tìm thấy đội hình phù hợp với bộ lọc hiện tại
                </div>
                <div className="text-xs text-slate-500">
                  Hãy thử xóa bớt điều kiện lọc tướng/trang bị hoặc đợi đồng bộ xong dữ liệu.
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredComps.map((comp) => (
                  <CompCard
                    key={comp.id}
                    comp={comp}
                    onPinComp={handlePinComp}
                    isPinned={pinnedComp?.id === comp.id}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* In-browser Floating Overlay Preview (when running in Safari/Chrome instead of Electron) */}
      {webFloatingPreview && !window.macMetaTft?.isElectron && (
        <div className="fixed bottom-4 right-4 z-40 w-[490px] max-w-[95vw]">
          <div className="mb-1 flex items-center justify-end">
            <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[10px] text-slate-400 flex items-center gap-1">
              <Pin className="w-3 h-3 text-amber-400" />
              Xem trước Mini Overlay (Chạy bản Mac App để nổi đè lên cửa sổ game TFT)
            </span>
          </div>
          <OverlayPinView
            pinnedComp={pinnedComp}
            allComps={snapshot?.comps || []}
            augments={snapshot?.augments || []}
            onSelectComp={setPinnedComp}
            onCloseOverlay={() => setWebFloatingPreview(false)}
          />
        </div>
      )}

      {/* Riot API & Continuous Sync Settings Modal */}
      <SyncStatusModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        config={config}
        progress={progress}
        onConfigUpdated={(updated) => setConfig(updated)}
      />
    </div>
  );
};
