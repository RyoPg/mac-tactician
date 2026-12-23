import React, { useEffect, useMemo, useState } from 'react';
import { AugmentStat, MetaComp, TierGrade } from '../../engine/types';
import { LiveDetectedAugmentHit } from '../apiClient';
import { Trophy } from 'lucide-react';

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
  if (rate >= 55) return 'text-[#4ADE80]';
  if (rate >= 45) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
}

export const OverlayPinView: React.FC<Props> = () => {
  const [combat, setCombat] = useState<{
    inCombat: boolean;
    winRate: number | null;
  }>({
    inCombat: false,
    winRate: null,
  });
  const [augmentHits, setAugmentHits] = useState<LiveDetectedAugmentHit[]>([]);

  useEffect(() => {
    window.macMetaTft
      ?.getLiveTelemetry?.()
      .then((t) => {
        if (t && t.phase === 'combat' && typeof t.winRate === 'number') {
          setCombat((prev) =>
            prev.winRate !== null
              ? prev
              : {
                  inCombat: true,
                  winRate: t.winRate,
                }
          );
        }
      })
      .catch(() => {});

    const offCombat = window.macMetaTft?.onCombatChanged?.((c) => {
      if (c) {
        setCombat({
          inCombat: Boolean(c.inCombat),
          winRate: typeof c.winRate === 'number' ? c.winRate : null,
        });
      }
    });

    const offTelemetry = window.macMetaTft?.onLiveTelemetryChanged?.((t) => {
      if (!t) return;
      if (t.phase === 'combat' && typeof t.winRate === 'number') {
        setCombat({ inCombat: true, winRate: t.winRate });
      } else if (t.phase === 'idle' || t.phase === 'planning' || t.phase === 'augments') {
        setCombat({ inCombat: false, winRate: null });
      }
    });

    const offDetected = window.macMetaTft?.onAugmentsDetected?.((hits: LiveDetectedAugmentHit[]) => {
      if (Array.isArray(hits)) {
        setAugmentHits(hits.slice(0, 3));
      } else {
        setAugmentHits([]);
      }
    });

    return () => {
      offCombat?.();
      offTelemetry?.();
      offDetected?.();
    };
  }, []);

  const bestAugApi = useMemo(() => {
    if (augmentHits.length === 0) return null;
    const explicit = augmentHits.find((h) => h.isRecommended === true);
    if (explicit) return explicit.augment.apiName;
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
      {/* Ultra-minimalist Combat Win% Pill — ONLY "Tỉ lệ thắng XX.X%" */}
      {combat.inCombat && combat.winRate !== null && augmentHits.length === 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 top-[76px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#18191D] border border-[#30343B] tabular-nums">
          <span className="text-xs font-semibold text-[#E6E8EB]">Tỉ lệ thắng</span>{' '}
          <span
            className={`text-base font-extrabold leading-none tabular-nums ${winRateColor(
              combat.winRate
            )}`}
          >
            {combat.winRate.toFixed(1)}%
          </span>
        </div>
      )}

      {/* 3 Flat MetaTFT Charcoal Augment Cards — positioned below each Augment card */}
      {augmentHits.map((hit) => {
        const a = hit.augment;
        const isRecommended = hit.isRecommended ?? (bestAugApi === a.apiName);
        const leftPct = Math.max(14, Math.min(86, hit.x * 100));
        const topPct = Math.max(60, Math.min(90, hit.y * 100));

        return (
          <div
            key={`${hit.slotIndex}_${a.apiName}`}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
            }}
            className={`fixed -translate-x-1/2 flex items-center gap-2.5 px-3 py-2 rounded-md border ${
              isRecommended
                ? 'bg-[#22252A] border-[#4ADE80]'
                : 'bg-[#18191D] border-[#30343B]'
            }`}
          >
            <span
              className={`w-7 h-7 rounded-sm flex items-center justify-center text-sm font-extrabold shrink-0 ${
                TIER_BADGE[a.tier] || TIER_BADGE.B
              }`}
            >
              {a.tier}
            </span>

            <div className="leading-tight min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-bold text-[#E6E8EB] max-w-[152px] truncate">
                  {a.name}
                </span>
                {isRecommended && <Trophy className="w-3 h-3 text-[#4ADE80] shrink-0" />}
              </div>

              <div className="flex items-center gap-2 mt-0.5 tabular-nums">
                <span className="text-xs font-bold text-[#F0C65E]">
                  {a.winRate.toFixed(1)}%
                </span>
                <span className="text-[10px] text-[#9AA0A8] font-semibold">
                  Top 4 {a.top4Rate.toFixed(0)}%
                </span>
                <span className="text-[10px] text-[#9AA0A8] font-semibold">
                  #{a.avgPlacement.toFixed(2)}
                </span>
              </div>

              {isRecommended && hit.fitReason && (
                <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#18191D] border border-[#4ADE80]/40 text-[10px] font-semibold text-[#4ADE80] max-w-[180px] truncate">
                  {hit.fitReason}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
