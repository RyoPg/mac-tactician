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
  S: 'bg-gradient-to-br from-[#F5B942] to-[#D99B26] text-[#0B0F17] shadow-sm shadow-[#F5B942]/20',
  A: 'bg-indigo-500/90 text-white shadow-sm shadow-indigo-500/20',
  B: 'bg-[#38BDF8]/90 text-[#0B0F17]',
  C: 'bg-slate-700/90 text-slate-100',
  F: 'bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/35',
};

const COST_BORDER_STYLES: Record<number, string> = {
  1: 'border-slate-500/80',
  2: 'border-[#34D399]/90',
  3: 'border-[#38BDF8]/90',
  4: 'border-fuchsia-400/90',
  5: 'border-[#F5B942] shadow-sm shadow-[#F5B942]/25',
  7: 'border-cyan-300 shadow-sm shadow-cyan-400/25',
};

const TRAIT_STYLE_COLORS: Record<number, string> = {
  1: 'bg-amber-900/35 border-amber-700/50 text-amber-200', // Bronze
  2: 'bg-slate-700/55 border-slate-500/45 text-slate-100', // Silver (Set 19)
  3: 'bg-orange-500/15 border-orange-400/50 text-orange-200', // Unique (Set 19)
  4: 'bg-[#F5B942]/15 border-[#F5B942]/50 text-[#F5B942]', // Gold (Set 19)
  5: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200', // Prismatic (Set 19)
  6: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200', // Prismatic (Legacy)
};

function placeTextColor(avgPlace: number): string {
  if (avgPlace <= 4.05) return 'text-[#34D399]';
  if (avgPlace <= 4.3) return 'text-teal-300';
  if (avgPlace <= 4.55) return 'text-[#F5B942]';
  return 'text-[#FB7185]';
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
      className={`obsidian-card rounded-xl overflow-hidden transition ${
        isPinned
          ? 'border-[#F5B942]/60 ring-1 ring-[#F5B942]/25'
          : 'hover:border-slate-600/80'
      }`}
    >
      {/* Main row */}
      <div
        onClick={() => setExpanded((prev) => !prev)}
        className="p-4 flex flex-col xl:flex-row xl:items-center gap-4 cursor-pointer select-none"
      >
        {/* Left: Tier + Name + Playstyle + Traits */}
        <div className="flex items-start gap-3.5 xl:w-[292px] shrink-0">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg font-extrabold shrink-0 ${
              TIER_BADGE_STYLES[comp.tier] || TIER_BADGE_STYLES.B
            }`}
          >
            {comp.tier}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-semibold text-sm text-slate-50 truncate tracking-tight" title={comp.name}>
                {comp.name}
              </h3>
              {comp.isNew && (
                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[#34D399]/15 text-[#34D399]">
                  MỚI
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#0B0F17] text-[#F5B942] border border-[#1F293B]">
                {comp.playstyle}
              </span>
              {typeof comp.trendDelta === 'number' && comp.trendDelta !== 0 && (
                <span
                  title="Biến động hạng trung bình so với phiên cập nhật trước"
                  className={`flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
                    comp.trendDelta < 0 ? 'text-[#34D399]' : 'text-[#FB7185]'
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
                  <span className="text-[10px] font-bold text-[#F5B942] leading-none tracking-tighter">
                    ★★★
                  </span>
                ) : unit.isCarry ? (
                  <span className="text-[9px] font-semibold text-[#FB7185] uppercase leading-none">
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
        <div className="flex items-center justify-between xl:justify-end gap-4 border-t xl:border-t-0 border-[#1F293B] pt-3 xl:pt-0 shrink-0">
          <div className="grid grid-cols-4 gap-3.5 text-center min-w-[248px] tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">Hạng TB</div>
              <div className={`text-sm font-bold mt-0.5 ${placeTextColor(comp.avgPlacement)}`}>
                #{comp.avgPlacement.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">Top 4</div>
              <div className="text-sm font-semibold text-[#34D399] mt-0.5">
                {comp.top4Rate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">Thắng</div>
              <div className="text-sm font-semibold text-[#F5B942] mt-0.5">
                {comp.winRate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">Tỷ lệ chọn</div>
              <div className="text-sm font-medium text-slate-300 mt-0.5">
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
                  ? 'bg-[#F5B942] text-[#0B0F17] border-[#F5B942] font-semibold'
                  : 'bg-[#0B0F17] border-[#1F293B] text-slate-400 hover:border-[#F5B942]/50 hover:text-[#F5B942]'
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
