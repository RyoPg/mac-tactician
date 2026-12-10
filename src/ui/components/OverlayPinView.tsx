import React, { useEffect, useMemo, useState } from 'react';
import { AugmentStat, MetaComp, TierGrade } from '../../engine/types';
import { Trophy } from 'lucide-react';

interface DetectedAugmentHit {
  augment: AugmentStat;
  score: number;
  x: number;
  y: number;
  slotIndex: number;
}

interface Props {
  pinnedComp: MetaComp | null;
  allComps: MetaComp[];
  augments?: AugmentStat[];
  onSelectComp: (comp: MetaComp) => void;
  onCloseOverlay: () => void;
}

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-400 text-slate-950 shadow-lg shadow-rose-500/30',
  A: 'bg-violet-500 text-white shadow-lg shadow-violet-500/30',
  B: 'bg-sky-400 text-slate-950 shadow-lg shadow-sky-400/25',
  C: 'bg-slate-600 text-slate-100',
  F: 'bg-red-950 text-red-400 border border-red-600/80',
};

function winRateColor(rate: number): string {
  if (rate >= 58) return 'text-emerald-400';
  if (rate >= 48) return 'text-amber-300';
  return 'text-rose-400';
}

export const OverlayPinView: React.FC<Props> = () => {
  const [combat, setCombat] = useState<{
    inCombat: boolean;
    winRate: number | null;
    matchedTraits: string[];
  }>({
    inCombat: false,
    winRate: null,
    matchedTraits: [],
  });
  const [augmentHits, setAugmentHits] = useState<DetectedAugmentHit[]>([]);

  useEffect(() => {
    const offCombat = window.macMetaTft?.onCombatChanged?.((c) => {
      if (c) {
        setCombat({
          inCombat: Boolean(c.inCombat),
          winRate: typeof c.winRate === 'number' ? c.winRate : null,
          matchedTraits: Array.isArray(c.matchedTraits) ? c.matchedTraits : [],
        });
      }
    });

    const offDetected = window.macMetaTft?.onAugmentsDetected?.((hits: DetectedAugmentHit[]) => {
      if (Array.isArray(hits)) {
        setAugmentHits(hits.slice(0, 3));
      } else {
        setAugmentHits([]);
      }
    });

    return () => {
      offCombat?.();
      offDetected?.();
    };
  }, []);

  const bestAugApi = useMemo(() => {
    if (augmentHits.length < 2) return null;
    const sorted = [...augmentHits].sort(
      (a, b) =>
        a.augment.avgPlacement - b.augment.avgPlacement ||
        b.augment.winRate - a.augment.winRate
    );
    return sorted[0]?.augment.apiName ?? null;
  }, [augmentHits]);

  return (
    <div className="fixed inset-0 pointer-events-none select-none bg-transparent overflow-hidden">
      {/* 1. Win Rate % Pill — ONLY visible during active combat facing an enemy! */}
      {combat.inCombat && combat.winRate !== null && (
        <div
          className="fixed left-1/2 -translate-x-1/2 top-[76px] flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0b0e14]/88 backdrop-blur-md border border-slate-700/80 shadow-xl"
        >
          <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
            Tỉ lệ thắng
          </span>
          <span className={`text-lg font-black leading-none ${winRateColor(combat.winRate)}`}>
            {combat.winRate.toFixed(1)}%
          </span>
        </div>
      )}

      {/* 2. 3 Augment Badges — Positioned RIGHT UNDERNEATH each Augment card on screen! */}
      {augmentHits.map((hit) => {
        const a = hit.augment;
        const isBest = bestAugApi === a.apiName;
        // Clamp left/top percentages cleanly so badges sit directly below each card
        const leftPct = Math.max(12, Math.min(88, hit.x * 100));
        const topPct = Math.max(52, Math.min(84, (hit.y + 0.25) * 100));

        return (
          <div
            key={a.apiName}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
            }}
            className={`fixed -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-xl backdrop-blur-md border shadow-2xl ${
              isBest
                ? 'bg-emerald-950/92 border-emerald-400/90 ring-1 ring-emerald-400/40'
                : 'bg-[#0b0e14]/92 border-slate-700/90'
            }`}
          >
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm font-black shrink-0 ${TIER_BADGE[a.tier]}`}
            >
              {a.tier}
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1">
                <span className="text-xs font-extrabold text-amber-300">
                  Thắng {a.winRate.toFixed(1)}%
                </span>
                {isBest && <Trophy className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </div>
              <div className="text-[10px] text-slate-300 font-semibold">
                Hạng TB #{a.avgPlacement.toFixed(2)} • Top 4 {a.top4Rate.toFixed(0)}%
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
