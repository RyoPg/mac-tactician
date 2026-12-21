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
  S: 'bg-gradient-to-br from-[#F5B942] to-[#D99B26] text-[#0B0F17] shadow-lg shadow-[#F5B942]/25',
  A: 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/25',
  B: 'bg-[#38BDF8] text-[#0B0F17] shadow-lg shadow-[#38BDF8]/20',
  C: 'bg-slate-600 text-slate-100',
  F: 'bg-[#1F293B] text-[#FB7185] border border-[#FB7185]/45',
};

function winRateColor(rate: number): string {
  if (rate >= 58) return 'text-[#34D399]';
  if (rate >= 48) return 'text-[#F5B942]';
  return 'text-[#FB7185]';
}

export const OverlayPinView: React.FC<Props> = () => {
  const [combat, setCombat] = useState<{
    inCombat: boolean;
    winRate: number | null;
    summaryLabel: string;
    matchedTraits: string[];
  }>({
    inCombat: false,
    winRate: null,
    summaryLabel: '',
    matchedTraits: [],
  });
  const [augmentHits, setAugmentHits] = useState<DetectedAugmentHit[]>([]);

  useEffect(() => {
    const offCombat = window.macMetaTft?.onCombatChanged?.((c) => {
      if (c) {
        setCombat({
          inCombat: Boolean(c.inCombat),
          winRate: typeof c.winRate === 'number' ? c.winRate : null,
          summaryLabel: typeof (c as any).summaryLabel === 'string' ? (c as any).summaryLabel : '',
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
      {/* 1. Win Rate % Pill — ONLY visible during active combat round, showing verified unit/star/item comparison! */}
      {combat.inCombat && combat.winRate !== null && augmentHits.length === 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 top-[76px] flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0B0F17]/90 backdrop-blur-md border border-[#1F293B] shadow-xl">
          <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
            Tỉ lệ thắng
          </span>
          <span className={`text-lg font-extrabold leading-none tabular-nums ${winRateColor(combat.winRate)}`}>
            {combat.winRate.toFixed(1)}%
          </span>
        </div>
      )}

      {/* 2. 3 Augment Badges — Positioned directly below each Augment card & Reroll button */}
      {augmentHits.map((hit) => {
        const a = hit.augment;
        const isBest = bestAugApi === a.apiName;
        const leftPct = Math.max(14, Math.min(86, hit.x * 100));
        const topPct = Math.max(60, Math.min(90, hit.y * 100));

        return (
          <div
            key={`${hit.slotIndex}_${a.apiName}`}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
            }}
            className={`fixed -translate-x-1/2 flex items-center gap-2.5 px-3.5 py-2 rounded-xl backdrop-blur-md border shadow-2xl ${
              isBest
                ? 'bg-[#0C261F]/92 border-[#34D399]/80 ring-1 ring-[#34D399]/35'
                : 'bg-[#0B0F17]/92 border-[#1F293B]'
            }`}
          >
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center text-base font-extrabold shrink-0 ${TIER_BADGE[a.tier]}`}
            >
              {a.tier}
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-white max-w-[140px] truncate">
                  {a.name}
                </span>
                {isBest && <Trophy className="w-3.5 h-3.5 text-[#34D399] shrink-0" />}
              </div>
              <div className="flex items-center gap-2 mt-0.5 tabular-nums">
                <span className="text-xs font-bold text-[#F5B942]">
                  Thắng {a.winRate.toFixed(1)}%
                </span>
                <span className="text-[10px] text-slate-300 font-semibold">
                  #{a.avgPlacement.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
