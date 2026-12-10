import React, { useEffect, useMemo, useState } from 'react';
import { AugmentStat, MetaComp, TierGrade } from '../../engine/types';
import { GameStatusInfo } from '../apiClient';
import {
  Lock,
  Unlock,
  X,
  ChevronLeft,
  ChevronRight,
  Layers,
  Sparkles,
  Search,
  Trophy,
  ScanEye,
  ShieldAlert,
} from 'lucide-react';

interface Props {
  pinnedComp: MetaComp | null;
  allComps: MetaComp[];
  augments?: AugmentStat[];
  onSelectComp: (comp: MetaComp) => void;
  onCloseOverlay: () => void;
}

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-500',
  2: 'border-emerald-500',
  3: 'border-sky-400',
  4: 'border-fuchsia-500',
  5: 'border-amber-400',
};

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-400 text-slate-950',
  A: 'bg-violet-500 text-white',
  B: 'bg-sky-400 text-slate-950',
  C: 'bg-slate-600 text-slate-100',
  F: 'bg-red-950 text-red-400 border border-red-700/70',
};

export const OverlayPinView: React.FC<Props> = ({
  pinnedComp,
  allComps,
  augments = [],
  onSelectComp,
  onCloseOverlay,
}) => {
  const [clickThrough, setClickThrough] = useState(false);
  const [mode, setMode] = useState<'comp' | 'augments'>('comp');
  const [augQuery, setAugQuery] = useState('');
  const [pickedAugIds, setPickedAugIds] = useState<string[]>([]);
  const [gameStatus, setGameStatus] = useState<GameStatusInfo | null>(null);
  const [scanMsg, setScanMsg] = useState<string>('');

  useEffect(() => {
    window.macMetaTft?.getGameStatus?.().then((st) => {
      if (st) setGameStatus(st);
    });

    const offClick = window.macMetaTft?.onClickThroughChanged?.((enabled) => {
      setClickThrough(enabled);
    });
    const offStatus = window.macMetaTft?.onGameStatusChanged?.((st) => {
      setGameStatus(st);
    });
    const offDetected = window.macMetaTft?.onAugmentsDetected?.((detected: AugmentStat[]) => {
      if (Array.isArray(detected) && detected.length > 0) {
        setPickedAugIds(detected.slice(0, 3).map((a) => a.apiName));
        setMode('augments');
        setScanMsg(`Đã nhận diện ${detected.length} Lõi từ màn hình!`);
      }
    });

    return () => {
      offClick?.();
      offStatus?.();
      offDetected?.();
    };
  }, []);

  const handleScanNow = async () => {
    if (!window.macMetaTft?.scanAugmentsNow) return;
    setScanMsg('Đang quét Lõi trên màn hình...');
    setMode('augments');
    const res = await window.macMetaTft.scanAugmentsNow();
    if (res.permissionDenied) {
      setScanMsg('Cần cấp quyền Ghi màn hình (Screen Recording) để tự quét Lõi.');
    } else if (res.error) {
      setScanMsg(res.error);
    } else if (res.detected && res.detected.length > 0) {
      setPickedAugIds(res.detected.slice(0, 3).map((a: AugmentStat) => a.apiName));
      setScanMsg(`Đã nhận diện ${res.detected.length} Lõi!`);
    } else {
      setScanMsg('Chưa thấy khung chọn 3 Lõi TFT trên màn hình.');
    }
  };

  const active = pinnedComp || allComps[0] || null;
  const currentIndex = active ? allComps.findIndex((c) => c.id === active.id) : -1;

  const stepComp = (dir: -1 | 1) => {
    if (allComps.length === 0) return;
    const nextIdx =
      currentIndex < 0 ? 0 : (currentIndex + dir + allComps.length) % allComps.length;
    onSelectComp(allComps[nextIdx]);
  };

  const handleToggleLock = async () => {
    if (window.macMetaTft?.toggleClickThrough) {
      const state = await window.macMetaTft.toggleClickThrough();
      setClickThrough(state);
    }
  };

  const pickedAugments = useMemo(
    () =>
      pickedAugIds
        .map((id) => augments.find((a) => a.apiName === id))
        .filter((a): a is AugmentStat => Boolean(a)),
    [pickedAugIds, augments]
  );

  const bestAugId = useMemo(() => {
    if (pickedAugments.length < 2) return null;
    const best = [...pickedAugments].sort(
      (a, b) => a.avgPlacement - b.avgPlacement || b.winRate - a.winRate
    )[0];
    return best?.apiName ?? null;
  }, [pickedAugments]);

  const augMatches = useMemo(() => {
    const q = augQuery.trim().toLowerCase();
    if (!q) return [];
    return augments
      .filter((a) => !pickedAugIds.includes(a.apiName) && a.name.toLowerCase().includes(q))
      .slice(0, 4);
  }, [augQuery, augments, pickedAugIds]);

  const addAugment = (apiName: string) => {
    setPickedAugIds((prev) => {
      if (prev.includes(apiName)) return prev;
      return prev.length >= 3 ? [...prev.slice(1), apiName] : [...prev, apiName];
    });
    setAugQuery('');
    setScanMsg('');
  };

  if (!active && mode === 'comp') {
    return (
      <div className="p-3 bg-[#0b0e14]/90 backdrop-blur-md border border-slate-700 rounded-xl text-xs text-slate-300">
        Đang tải dữ liệu đội hình Meta...
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-[#0b0e14]/94 backdrop-blur-md border border-amber-500/45 rounded-xl overflow-hidden shadow-2xl flex flex-col justify-between select-none">
      {/* Draggable Titlebar */}
      <div className="app-drag flex items-center justify-between px-2.5 py-1.5 bg-[#131926]/95 border-b border-slate-800">
        <div className="flex items-center gap-1.5 min-w-0">
          {/* Quick Mode Switcher */}
          <div className="app-no-drag flex items-center bg-[#0b0e14] rounded-md p-0.5 border border-slate-700/80 shrink-0">
            <button
              type="button"
              onClick={() => setMode('comp')}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                mode === 'comp' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Đội hình
            </button>
            <button
              type="button"
              onClick={() => setMode('augments')}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-0.5 transition cursor-pointer ${
                mode === 'augments'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-2.5 h-2.5" />
              Lõi S-F
            </button>
          </div>

          {mode === 'comp' && active && (
            <>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-black shrink-0 ${
                  TIER_BADGE[active.tier] || TIER_BADGE.B
                }`}
              >
                {active.tier}
              </span>
              <span className="font-bold text-xs text-slate-100 truncate">{active.name}</span>
            </>
          )}
          {mode === 'augments' && (
            <span className="text-[10px] font-semibold text-emerald-300 truncate">
              {gameStatus?.inGame
                ? '● Trong trận • Tự quét 3 Lõi'
                : '○ Chờ trận TFT (hoặc bấm Quét)'}
            </span>
          )}
        </div>

        <div className="app-no-drag flex items-center gap-1 shrink-0 ml-2">
          {window.macMetaTft?.isElectron && (
            <button
              type="button"
              onClick={handleScanNow}
              disabled={gameStatus?.isScanning}
              title="Quét 3 Lõi trên màn hình ngay (Cmd+Shift+A)"
              className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <ScanEye className="w-3 h-3" />
              {gameStatus?.isScanning ? 'Quét...' : 'Quét Lõi'}
            </button>
          )}
          {mode === 'comp' && (
            <>
              <button
                type="button"
                onClick={() => stepComp(-1)}
                title="Bài trước"
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepComp(1)}
                title="Bài tiếp theo"
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {window.macMetaTft?.isElectron && (
            <button
              type="button"
              onClick={handleToggleLock}
              title="Bật/tắt xuyên chuột (Cmd+Shift+L)"
              className={`p-1 rounded cursor-pointer ${
                clickThrough ? 'bg-amber-500 text-slate-950' : 'hover:bg-slate-800 text-slate-300'
              }`}
            >
              {clickThrough ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onCloseOverlay}
            title="Ẩn Overlay (Cmd+Shift+T)"
            className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body: Comp View OR Quick 3-Augment Compare View */}
      {mode === 'comp' && active ? (
        <>
          <div className="px-2.5 py-2 flex items-center gap-1.5 overflow-x-auto">
            {active.units.map((u) => (
              <div key={u.apiName} className="flex flex-col items-center shrink-0 w-[44px]">
                <div className="h-3 text-[9px] font-bold text-amber-400 leading-none">
                  {u.prioritizeThreeStar ? '★★★' : u.isCarry ? '★' : ''}
                </div>
                <div
                  className={`w-9 h-9 rounded-md border-2 overflow-hidden bg-slate-900 ${
                    COST_BORDER[u.cost] || COST_BORDER[1]
                  }`}
                >
                  {u.iconUrl && (
                    <img src={u.iconUrl} alt={u.name} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="h-3.5 flex items-center justify-center gap-0.5 -mt-1 z-10">
                  {u.bisItems.slice(0, 3).map((it) => (
                    <img
                      key={it.apiName}
                      src={it.iconUrl}
                      alt={it.name}
                      title={it.name}
                      className="w-3 h-3 rounded-[2px] border border-black bg-slate-950"
                    />
                  ))}
                </div>
                <span className="text-[9px] text-slate-200 truncate w-full text-center">
                  {u.name}
                </span>
              </div>
            ))}
          </div>

          <div className="px-2.5 py-1 bg-[#131926]/90 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
            <div className="flex items-center gap-2">
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                  gameStatus?.inGame
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {gameStatus?.inGame ? '● TRONG TRẬN' : '○ CHỜ TFT'}
              </span>
              <span>
                Thắng: <strong className="text-amber-300">{active.winRate}%</strong>
              </span>
              <span>
                Top 4: <strong className="text-slate-200">{active.top4Rate}%</strong>
              </span>
              <span>
                TB: <strong className="text-emerald-400">#{active.avgPlacement}</strong>
              </span>
              <span className="hidden sm:flex items-center gap-1 text-slate-300">
                <Layers className="w-3 h-3 text-amber-400" />
                {active.traits
                  .slice(0, 2)
                  .map((t) => `${t.numUnits} ${t.name}`)
                  .join(' • ')}
              </span>
            </div>
            <span className="text-[9px] text-slate-500">⌘⇧A quét Lõi • ⌘⇧T ẩn/hiện</span>
          </div>
        </>
      ) : (
        <div className="app-no-drag flex-1 px-2.5 py-1.5 flex flex-col justify-between gap-1.5">
          {/* Permission warning if Screen Recording is denied */}
          {gameStatus?.screenPermission === 'denied' && (
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-rose-500/15 border border-rose-500/40 text-[10px] text-rose-200">
              <span className="flex items-center gap-1 truncate">
                <ShieldAlert className="w-3 h-3 shrink-0" />
                Bật quyền Ghi màn hình để tự quét 3 Lõi trong trận TFT
              </span>
              <button
                type="button"
                onClick={() => window.macMetaTft?.openScreenPermissionSettings?.()}
                className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold shrink-0 cursor-pointer"
              >
                Mở Cài đặt
              </button>
            </div>
          )}

          {/* Quick search bar */}
          <div className="relative flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={augQuery}
                onChange={(e) => setAugQuery(e.target.value)}
                placeholder="Gõ tên Lõi hoặc bấm Quét Lõi (⌘⇧A) khi vào vòng chọn Lõi..."
                className="w-full bg-[#090c12] border border-slate-700 focus:border-amber-400 rounded-md pl-6 pr-2 py-1 text-[11px] text-white outline-none"
              />
              {augMatches.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-0.5 z-50 bg-[#0f1420] border border-slate-700 rounded-md shadow-xl overflow-hidden">
                  {augMatches.map((m) => (
                    <button
                      key={m.apiName}
                      type="button"
                      onClick={() => addAugment(m.apiName)}
                      className="w-full px-2 py-1 flex items-center gap-1.5 hover:bg-slate-800 text-left text-[11px] cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-black ${TIER_BADGE[m.tier]}`}
                      >
                        {m.tier}
                      </span>
                      <span className="text-slate-100 truncate flex-1">{m.name}</span>
                      <span className="text-amber-300 font-bold">{m.winRate.toFixed(1)}%</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {pickedAugIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPickedAugIds([]);
                  setScanMsg('');
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
              >
                Xóa
              </button>
            )}
          </div>

          {/* 3 Compact Augment Cards */}
          <div className="grid grid-cols-3 gap-1.5 flex-1">
            {[0, 1, 2].map((i) => {
              const a = pickedAugments[i];
              if (!a) {
                return (
                  <div
                    key={i}
                    className="rounded-lg border border-dashed border-slate-800 flex items-center justify-center text-[10px] text-slate-600"
                  >
                    Lõi #{i + 1}
                  </div>
                );
              }
              const isBest = bestAugId === a.apiName;
              return (
                <div
                  key={a.apiName}
                  className={`rounded-lg p-1.5 border flex flex-col justify-between ${
                    isBest
                      ? 'bg-emerald-950/50 border-emerald-400/70'
                      : 'bg-[#121722] border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center text-xs font-black shrink-0 ${TIER_BADGE[a.tier]}`}
                    >
                      {a.tier}
                    </span>
                    <span className="text-[10px] font-bold text-slate-100 truncate flex-1">
                      {a.name}
                    </span>
                    {isBest && <Trophy className="w-3 h-3 text-emerald-400 shrink-0" />}
                  </div>
                  <div className="flex items-center justify-between text-[10px] mt-1">
                    <span className="text-amber-300 font-extrabold">
                      Win {a.winRate.toFixed(1)}%
                    </span>
                    <span className="text-emerald-300 font-semibold">
                      #{a.avgPlacement.toFixed(2)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {scanMsg && (
            <div className="text-[10px] text-slate-400 truncate">{scanMsg}</div>
          )}
        </div>
      )}
    </div>
  );
};
