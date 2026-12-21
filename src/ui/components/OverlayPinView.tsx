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
  S: 'bg-[#E06C75] text-[#111317]',
  A: 'bg-[#F0A44E] text-[#111317]',
  B: 'bg-[#E3C754] text-[#111317]',
  C: 'bg-[#7DC879] text-[#111317]',
  F: 'bg-[#74849A] text-[#111317]',
};

function winRateColor(rate: number): string {
  if (rate >= 58) return 'text-[#4ADE80]';
  if (rate >= 48) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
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
      {/* Win Rate % Pill — visible during active combat round */}
      {combat.inCombat && combat.winRate !== null && augmentHits.length === 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 top-[76px] flex items-center gap-2 px-3.5 py-1.5 rounded bg-[#1B1D21]/92 border border-[#30343B]">
          <span className="text-xs font-semibold text-[#9AA0A8] uppercase tracking-wide">
            Tỉ lệ thắng
          </span>
          <span className={`text-lg font-extrabold leading-none tabular-nums ${winRateColor(combat.winRate)}`}>
            {combat.winRate.toFixed(1)}%
          </span>
        </div>
      )}

      {/* 3 Augment Badges — positioned directly below each Augment card */}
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
            className={`fixed -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded border ${
              isBest
                ? 'bg-[#1B1D21]/95 border-[#4ADE80]'
                : 'bg-[#1B1D21]/92 border-[#30343B]'
            }`}
          >
            <span
              className={`w-7 h-7 rounded flex items-center justify-center text-sm font-extrabold shrink-0 ${TIER_BADGE[a.tier]}`}
            >
              {a.tier}
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-semibold text-[#E6E8EB] max-w-[140px] truncate">
                  {a.name}
                </span>
                {isBest && <Trophy className="w-3 h-3 text-[#4ADE80] shrink-0" />}
              </div>
              <div className="flex items-center gap-2 mt-0.5 tabular-nums">
                <span className="text-xs font-bold text-[#F0C65E]">
                  {a.winRate.toFixed(1)}%
                </span>
                <span className="text-[10px] text-[#9AA0A8] font-semibold">
                  {a.avgPlacement.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
