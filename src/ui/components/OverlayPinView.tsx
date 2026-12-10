import React, { useEffect, useMemo, useState } from 'react';
import { AugmentStat, MetaComp, TierGrade } from '../../engine/types';
import { GameStatusInfo } from '../apiClient';
import {
  Lock,
  Unlock,
  X,
  Sparkles,
  Trophy,
  ScanEye,
  ShieldAlert,
  ChevronUp,
} from 'lucide-react';

interface Props {
  pinnedComp: MetaComp | null;
  allComps: MetaComp[];
  augments?: AugmentStat[];
  onSelectComp: (comp: MetaComp) => void;
  onCloseOverlay: () => void;
}

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-400 text-slate-950',
  A: 'bg-violet-500 text-white',
  B: 'bg-sky-400 text-slate-950',
  C: 'bg-slate-600 text-slate-100',
  F: 'bg-red-950 text-red-400 border border-red-700/70',
};

function winRateColor(rate: number): string {
  if (rate >= 58) return 'text-emerald-400';
  if (rate >= 48) return 'text-amber-300';
  return 'text-rose-400';
}

function winBarColor(rate: number): string {
  if (rate >= 58) return 'from-emerald-400 to-teal-400';
  if (rate >= 48) return 'from-amber-400 to-orange-400';
  return 'from-rose-500 to-red-500';
}

export const OverlayPinView: React.FC<Props> = ({
  pinnedComp,
  allComps,
  augments = [],
  onCloseOverlay,
}) => {
  const [clickThrough, setClickThrough] = useState(false);
  const [showAugments, setShowAugments] = useState(false);
  const [pickedAugIds, setPickedAugIds] = useState<string[]>([]);
  const [gameStatus, setGameStatus] = useState<GameStatusInfo | null>(null);
  const [liveWinRate, setLiveWinRate] = useState<number | null>(null);
  const [matchedLabel, setMatchedLabel] = useState<string>('');

  const fallbackComp = pinnedComp || allComps[0] || null;
  // Display live OCR-estimated Win% when in-match, falling back to pinned/top meta comp win%
  const displayWinRate = useMemo(() => {
    if (liveWinRate !== null) return liveWinRate;
    if (!fallbackComp) return 50.0;
    return Number(
      Math.max(12, Math.min(88, fallbackComp.top4Rate * 0.72 + fallbackComp.winRate * 0.85)).toFixed(
        1
      )
    );
  }, [liveWinRate, fallbackComp]);

  useEffect(() => {
    window.macMetaTft?.setOverlayExpanded?.(showAugments);
  }, [showAugments]);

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
    const offWinRate = window.macMetaTft?.onWinRateUpdated?.((est) => {
      if (typeof est?.winRate === 'number') {
        setLiveWinRate(est.winRate);
        setMatchedLabel(
          est.matchedTraits?.length ? est.matchedTraits.slice(0, 2).join(' • ') : est.matchedCompName || ''
        );
      }
    });
    const offDetected = window.macMetaTft?.onAugmentsDetected?.((detected: AugmentStat[]) => {
      if (Array.isArray(detected) && detected.length > 0) {
        setPickedAugIds(detected.slice(0, 3).map((a) => a.apiName));
        setShowAugments(true);
      }
    });

    return () => {
      offClick?.();
      offStatus?.();
      offWinRate?.();
      offDetected?.();
    };
  }, []);

  const handleScanNow = async () => {
    if (!window.macMetaTft?.scanAugmentsNow) return;
    const res = await window.macMetaTft.scanAugmentsNow();
    if (res.winRateEstimate?.winRate) {
      setLiveWinRate(res.winRateEstimate.winRate);
      setMatchedLabel(res.winRateEstimate.matchedTraits?.slice(0, 2).join(' • ') || '');
    }
    if (res.detected && res.detected.length > 0) {
      setPickedAugIds(res.detected.slice(0, 3).map((a: AugmentStat) => a.apiName));
      setShowAugments(true);
    }
  };

  const handleToggleLock = async () => {
    if (window.macMetaTft?.toggleClickThrough) {
      const state = await window.macMetaTft.toggleClickThrough();
      setClickThrough(state);
    }
  };

  const pickedAugments = useMemo(() => {
    const found = pickedAugIds
      .map((id) => augments.find((a) => a.apiName === id))
      .filter((a): a is AugmentStat => Boolean(a));
    if (found.length > 0) return found;
    // Preview top 3 S-tier augments if user manually opens the Lõi bar before Augment round
    return augments.slice(0, 3);
  }, [pickedAugIds, augments]);

  const bestAugId = useMemo(() => {
    if (pickedAugments.length < 2) return null;
    const best = [...pickedAugments].sort(
      (a, b) => a.avgPlacement - b.avgPlacement || b.winRate - a.winRate
    )[0];
    return best?.apiName ?? null;
  }, [pickedAugments]);

  return (
    <div className="w-full h-full flex flex-col gap-1.5 select-none bg-transparent">
      {/* Ultra-Slim Floating Win-Rate Pill (NO bulky frame!) */}
      <div className="app-drag flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-full bg-[#0b0e14]/88 backdrop-blur-md border border-slate-700/75 shadow-lg">
        {/* Left: Live dot + Win Rate % */}
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            title={gameStatus?.inGame ? 'Đang trong trận TFT' : 'Sẵn sàng (tự quét khi vào trận)'}
            className={`w-2 h-2 rounded-full shrink-0 ${
              gameStatus?.inGame
                ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                : 'bg-amber-400/80'
            }`}
          />

          <div className="flex items-baseline gap-1.5 shrink-0">
            <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wide">
              Tỉ lệ thắng
            </span>
            <span className={`text-lg font-black leading-none ${winRateColor(displayWinRate)}`}>
              {displayWinRate.toFixed(1)}%
            </span>
          </div>

          {/* Slim Win-Rate Progress Bar */}
          <div className="w-20 h-2 rounded-full bg-slate-800 overflow-hidden shrink-0 hidden sm:block">
            <div
              className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${winBarColor(
                displayWinRate
              )}`}
              style={{ width: `${Math.min(100, Math.max(8, displayWinRate))}%` }}
            />
          </div>

          {matchedLabel && (
            <span className="text-[10px] text-slate-400 truncate max-w-[95px]" title={matchedLabel}>
              {matchedLabel}
            </span>
          )}
        </div>

        {/* Right: Minimal Controls */}
        <div className="app-no-drag flex items-center gap-1 shrink-0">
          {window.macMetaTft?.isElectron && (
            <button
              type="button"
              onClick={handleScanNow}
              disabled={gameStatus?.isScanning}
              title="Quét màn hình ngay (Cmd+Shift+A)"
              className="p-1.5 rounded-full hover:bg-slate-800 text-emerald-300 cursor-pointer disabled:opacity-50"
            >
              <ScanEye className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAugments((v) => !v)}
            title="Hiện / Ẩn bậc 3 Lõi (S / A / B / C / F)"
            className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
              showAugments
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800/90 text-amber-300 hover:bg-slate-700'
            }`}
          >
            {showAugments ? <ChevronUp className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
            Lõi
          </button>

          {window.macMetaTft?.isElectron && (
            <button
              type="button"
              onClick={handleToggleLock}
              title="Xuyên chuột (Cmd+Shift+L)"
              className={`p-1.5 rounded-full cursor-pointer ${
                clickThrough ? 'bg-amber-500 text-slate-950' : 'hover:bg-slate-800 text-slate-400'
              }`}
            >
              {clickThrough ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            </button>
          )}

          <button
            type="button"
            onClick={onCloseOverlay}
            title="Ẩn (Cmd+Shift+T)"
            className="p-1.5 rounded-full hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Auto-Appearing 3-Augment Strip (S / A / B / C / F + Win%) */}
      {showAugments && (
        <div className="app-no-drag px-2 py-1.5 rounded-2xl bg-[#0b0e14]/90 backdrop-blur-md border border-slate-700/75 space-y-1">
          {gameStatus?.screenPermission === 'denied' && (
            <div className="flex items-center justify-between gap-2 px-2 py-0.5 rounded bg-rose-500/15 text-[10px] text-rose-200">
              <span className="flex items-center gap-1 truncate">
                <ShieldAlert className="w-3 h-3 shrink-0" />
                Cấp quyền Ghi màn hình để tự nhận diện Lõi & Tỉ lệ thắng
              </span>
              <button
                type="button"
                onClick={() => window.macMetaTft?.openScreenPermissionSettings?.()}
                className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold shrink-0 cursor-pointer"
              >
                Mở
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            {pickedAugments.slice(0, 3).map((a) => {
              const isBest = bestAugId === a.apiName;
              return (
                <div
                  key={a.apiName}
                  className={`rounded-xl px-2 py-1.5 border flex flex-col justify-between ${
                    isBest
                      ? 'bg-emerald-950/60 border-emerald-400/75'
                      : 'bg-[#121722]/90 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center text-xs font-black shrink-0 ${TIER_BADGE[a.tier]}`}
                    >
                      {a.tier}
                    </span>
                    <span className="text-[11px] font-bold text-slate-100 truncate flex-1">
                      {a.name}
                    </span>
                    {isBest && <Trophy className="w-3 h-3 text-emerald-400 shrink-0" />}
                  </div>
                  <div className="flex items-center justify-between text-[10px] mt-1">
                    <span className="text-amber-300 font-extrabold">
                      Thắng {a.winRate.toFixed(1)}%
                    </span>
                    <span className="text-emerald-300 font-semibold">
                      #{a.avgPlacement.toFixed(2)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
