import React, { useState } from 'react';
import { MetaComp } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { CompDetail } from './CompDetail';
import { ChevronDown, ChevronUp, Pin, TrendingUp, TrendingDown } from 'lucide-react';

interface Props {
  comp: MetaComp;
  catalog?: CatalogResponse | null;
  onPinComp: (comp: MetaComp) => void;
  onOpenInBuilder?: (comp: MetaComp) => void;
  isPinned?: boolean;
  defaultExpanded?: boolean;
}

const TIER_BADGE_STYLES: Record<string, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-500 text-slate-950 shadow-md shadow-rose-500/20',
  A: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md shadow-violet-500/20',
  B: 'bg-gradient-to-br from-sky-400 to-blue-600 text-slate-950',
  C: 'bg-slate-700 text-slate-200',
  F: 'bg-red-950/90 text-red-400 border border-red-700/70',
};

const COST_BORDER_STYLES: Record<number, string> = {
  1: 'border-slate-500',
  2: 'border-emerald-500',
  3: 'border-sky-400',
  4: 'border-fuchsia-500',
  5: 'border-amber-400 shadow-sm shadow-amber-500/30',
  7: 'border-cyan-300 shadow-sm shadow-cyan-400/30',
};

const TRAIT_STYLE_COLORS: Record<number, string> = {
  1: 'bg-amber-900/40 border-amber-700/60 text-amber-200', // Bronze
  2: 'bg-slate-700/60 border-slate-400/50 text-slate-100', // Silver (Set 19)
  3: 'bg-orange-500/20 border-orange-400/60 text-orange-200', // Unique (Set 19)
  4: 'bg-amber-500/20 border-amber-400/70 text-amber-300', // Gold (Set 19)
  5: 'bg-fuchsia-500/25 border-cyan-300/70 text-cyan-200', // Prismatic (Set 19)
  6: 'bg-fuchsia-500/25 border-cyan-300/70 text-cyan-200', // Prismatic (Legacy)
};

function placeTextColor(avgPlace: number): string {
  if (avgPlace <= 4.05) return 'text-emerald-400';
  if (avgPlace <= 4.3) return 'text-teal-300';
  if (avgPlace <= 4.55) return 'text-amber-300';
  return 'text-rose-400';
}

export const CompCard: React.FC<Props> = ({
  comp,
  catalog,
  onPinComp,
  onOpenInBuilder,
  isPinned,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div
      className={`bg-[#121722] border rounded-xl overflow-hidden transition ${
        isPinned
          ? 'border-amber-500/70 ring-1 ring-amber-500/30'
          : 'border-slate-800/80 hover:border-slate-700'
      }`}
    >
      {/* Main row */}
      <div
        onClick={() => setExpanded((prev) => !prev)}
        className="p-3.5 flex flex-col xl:flex-row xl:items-center gap-3.5 cursor-pointer select-none"
      >
        {/* Left: Tier + Name + Playstyle + Traits */}
        <div className="flex items-start gap-3 xl:w-[290px] shrink-0">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg font-black shrink-0 ${
              TIER_BADGE_STYLES[comp.tier] || TIER_BADGE_STYLES.B
            }`}
          >
            {comp.tier}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-bold text-sm text-slate-100 truncate" title={comp.name}>
                {comp.name}
              </h3>
              {comp.isNew && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500/20 text-emerald-300">
                  MỚI
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-800 text-amber-300 border border-slate-700/80">
                {comp.playstyle}
              </span>
              {typeof comp.trendDelta === 'number' && comp.trendDelta !== 0 && (
                <span
                  title="Biến động hạng trung bình so với phiên cập nhật trước"
                  className={`flex items-center gap-0.5 text-[11px] font-medium ${
                    comp.trendDelta < 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {comp.trendDelta < 0 ? (
                    <TrendingUp className="w-3 h-3" />
                  ) : (
                    <TrendingDown className="w-3 h-3" />
                  )}
                  {comp.trendDelta > 0 ? `+${comp.trendDelta}` : comp.trendDelta}
                </span>
              )}
            </div>

            {/* Active traits */}
            <div className="flex items-center gap-1 mt-2 flex-wrap">
              {comp.traits.slice(0, 5).map((tr) => (
                <div
                  key={tr.apiName}
                  title={`${tr.numUnits} ${tr.name}`}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                    TRAIT_STYLE_COLORS[tr.style] || TRAIT_STYLE_COLORS[1]
                  }`}
                >
                  {tr.iconUrl && (
                    <img
                      src={tr.iconUrl}
                      alt={tr.name}
                      className={`w-3.5 h-3.5 opacity-95 ${
                        tr.iconUrl.includes('communitydragon') ? 'invert brightness-200' : 'brightness-110'
                      }`}
                    />
                  )}
                  <span>{tr.numUnits}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Center: 8-9 Champions Row with Stars & Mini BIS Items */}
        <div className="flex-1 flex items-center gap-2 overflow-x-auto py-1">
          {comp.units.map((unit) => (
            <div
              key={unit.apiName}
              className="flex flex-col items-center shrink-0 w-[52px]"
              title={`${unit.name} (${unit.cost} vàng) — Góp mặt: ${Math.round(
                unit.frequency * 100
              )}%`}
            >
              {/* 3-star indicator */}
              <div className="h-3.5 flex items-center justify-center">
                {unit.prioritizeThreeStar ? (
                  <span className="text-[10px] font-bold text-amber-400 leading-none tracking-tighter">
                    ★★★
                  </span>
                ) : unit.isCarry ? (
                  <span className="text-[9px] font-semibold text-rose-400 uppercase leading-none">
                    Carry
                  </span>
                ) : null}
              </div>

              {/* Champion square portrait */}
              <div
                className={`relative w-11 h-11 rounded-lg border-2 overflow-hidden bg-slate-900 ${
                  COST_BORDER_STYLES[unit.cost] || COST_BORDER_STYLES[1]
                }`}
              >
                {unit.iconUrl ? (
                  <img
                    src={unit.iconUrl}
                    alt={unit.name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400 text-center p-0.5">
                    {unit.name}
                  </div>
                )}
              </div>

              {/* 3 Mini BIS item icons right below portrait */}
              <div className="h-4 flex items-center justify-center gap-0.5 -mt-1.5 z-10">
                {unit.bisItems.slice(0, 3).map((it) => (
                  <img
                    key={it.apiName}
                    src={it.iconUrl}
                    alt={it.name}
                    title={`${it.name} (#${it.avgPlacement})`}
                    className="w-3.5 h-3.5 rounded-[3px] border border-slate-950 bg-slate-900 shadow"
                  />
                ))}
              </div>

              <span className="text-[10px] text-slate-300 truncate w-full text-center mt-0.5">
                {unit.name}
              </span>
            </div>
          ))}
        </div>

        {/* Right: Stats columns + Quick Pin button */}
        <div className="flex items-center justify-between xl:justify-end gap-4 border-t xl:border-t-0 border-slate-800/70 pt-2.5 xl:pt-0 shrink-0">
          <div className="grid grid-cols-4 gap-3 text-center min-w-[235px]">
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Hạng TB</div>
              <div className={`text-sm font-bold ${placeTextColor(comp.avgPlacement)}`}>
                #{comp.avgPlacement.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Top 4</div>
              <div className="text-sm font-semibold text-slate-100">
                {comp.top4Rate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Thắng</div>
              <div className="text-sm font-semibold text-amber-300">
                {comp.winRate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Tỷ lệ chọn</div>
              <div className="text-sm font-medium text-slate-300">
                {comp.pickRate.toFixed(2)}/trận
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPinComp(comp);
              }}
              title="Ghim bài này lên cửa sổ nổi góc màn hình Mac"
              className={`p-2 rounded-lg border transition cursor-pointer ${
                isPinned
                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                  : 'bg-[#0b0e14] border-slate-800 text-slate-300 hover:border-amber-500/60 hover:text-amber-300'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
            <div className="text-slate-500 p-1">
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Details */}
      {expanded && (
        <CompDetail
          comp={comp}
          catalog={catalog}
          onPinComp={onPinComp}
          onOpenInBuilder={onOpenInBuilder}
        />
      )}
    </div>
  );
};
