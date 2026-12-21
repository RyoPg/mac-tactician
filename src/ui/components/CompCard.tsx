import React, { useState } from 'react';
import { MetaComp, PlaystyleTag } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { CompDetail } from './CompDetail';
import { ChevronDown, ChevronUp, Copy, Check, Share2, Pin } from 'lucide-react';

interface Props {
  comp: MetaComp;
  catalog?: CatalogResponse | null;
  onPinComp: (comp: MetaComp) => void;
  onOpenInBuilder?: (comp: MetaComp) => void;
  isPinned?: boolean;
  defaultExpanded?: boolean;
}

const TIER_BADGE_STYLES: Record<string, string> = {
  S: 'bg-[#E06C75] text-[#111317]',
  A: 'bg-[#F0A44E] text-[#111317]',
  B: 'bg-[#E3C754] text-[#111317]',
  C: 'bg-[#7DC879] text-[#111317]',
  F: 'bg-[#74849A] text-[#111317]',
};

const TIER_LEFT_BORDER: Record<string, string> = {
  S: 'border-l-[#E06C75]',
  A: 'border-l-[#F0A44E]',
  B: 'border-l-[#E3C754]',
  C: 'border-l-[#7DC879]',
  F: 'border-l-[#74849A]',
};

const COST_BORDER_STYLES: Record<number, string> = {
  1: 'border-[#74849A]',
  2: 'border-[#4ADE80]',
  3: 'border-[#38BDF8]',
  4: 'border-[#C678DD]',
  5: 'border-[#F0C65E]',
  7: 'border-[#56B6C2]',
};

const TRAIT_STYLE_COLORS: Record<number, string> = {
  1: 'bg-[#1B1D21] border-[#8B6240] text-[#D8A878]', // Bronze
  2: 'bg-[#1B1D21] border-[#8A94A3] text-[#D2D8E0]', // Silver
  3: 'bg-[#1B1D21] border-[#D9824A] text-[#F0A44E]', // Unique
  4: 'bg-[#1B1D21] border-[#D4AF37] text-[#F0C65E]', // Gold
  5: 'bg-[#1B1D21] border-[#7EC8D9] text-[#A8E6F0]', // Prismatic
  6: 'bg-[#1B1D21] border-[#7EC8D9] text-[#A8E6F0]', // Prismatic (legacy)
};

function shortPlaystyleLabel(playstyle: PlaystyleTag): string {
  switch (playstyle) {
    case 'Slow Roll Lv5':
      return 'Cấp 5';
    case 'Slow Roll Lv6':
      return 'Cấp 6';
    case 'Slow Roll Lv7':
      return 'Cấp 7';
    case 'Standard Lv8':
      return 'Cấp 8';
    case 'Fast 8':
      return 'Fast 8';
    case 'Fast 9':
      return 'Fast 9';
    default:
      return playstyle;
  }
}

function deriveDifficulty(comp: MetaComp): { label: string; className: string } {
  if (comp.playstyle === 'Slow Roll Lv5' || comp.winRate < 10) {
    return {
      label: 'Khó',
      className: 'bg-[#E06C75]/15 text-[#E06C75] border-[#E06C75]/35',
    };
  }
  if (comp.playstyle === 'Fast 9' || comp.playstyle === 'Standard Lv8') {
    return {
      label: 'Dễ',
      className: 'bg-[#4ADE80]/12 text-[#4ADE80] border-[#4ADE80]/30',
    };
  }
  return {
    label: 'Trung Bình',
    className: 'bg-[#F0A44E]/15 text-[#F0A44E] border-[#F0A44E]/35',
  };
}

function placeTextColor(avgPlace: number): string {
  if (avgPlace <= 4.15) return 'text-[#4ADE80]';
  if (avgPlace <= 4.45) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
}

function winTextColor(winRate: number): string {
  if (winRate >= 14) return 'text-[#F0C65E]';
  if (winRate >= 10) return 'text-[#E6E8EB]';
  return 'text-[#E06C75]';
}

function top4TextColor(top4Rate: number): string {
  if (top4Rate >= 55) return 'text-[#4ADE80]';
  if (top4Rate >= 48) return 'text-[#E6E8EB]';
  return 'text-[#E06C75]';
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
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const difficulty = deriveDifficulty(comp);

  const handleCopySummary = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const unitText = comp.units
      .map((u) => `${u.name}${u.prioritizeThreeStar ? ' (3★)' : ''}`)
      .join(', ');
    const summary = `[${comp.tier}] ${comp.name} (${shortPlaystyleLabel(comp.playstyle)})\n${unitText}`;
    await navigator.clipboard.writeText(summary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1500);
  };

  const handleCopyShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = new URL(window.location.href);
    url.searchParams.set('comp', comp.id);
    await navigator.clipboard.writeText(url.toString());
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1500);
  };

  return (
    <div
      className={`border-l-[3px] transition-colors ${
        TIER_LEFT_BORDER[comp.tier] || TIER_LEFT_BORDER.B
      } ${isPinned ? 'bg-[#2A2E35]' : 'bg-[#22252A]'}`}
    >
      {/* Main flat horizontal row */}
      <div
        onClick={() => setExpanded((prev) => !prev)}
        className="px-3 py-2.5 flex flex-col xl:flex-row xl:items-center gap-3 hover:bg-[#2A2E35] transition-colors cursor-pointer select-none"
      >
        {/* Left (~210px): Solid Tier badge + Comp name + Level & Difficulty pills */}
        <div className="flex items-center gap-2.5 xl:w-[210px] shrink-0 min-w-0">
          <div
            className={`w-8 h-8 rounded flex items-center justify-center text-[15px] font-extrabold shrink-0 ${
              TIER_BADGE_STYLES[comp.tier] || TIER_BADGE_STYLES.B
            }`}
          >
            {comp.tier}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3
                className="font-bold text-[13px] leading-snug text-[#E6E8EB] truncate"
                title={comp.name}
              >
                {comp.name}
              </h3>
              {comp.isNew && (
                <span className="px-1 py-0 text-[9px] font-bold rounded bg-[#4ADE80]/15 text-[#4ADE80] border border-[#4ADE80]/30 shrink-0">
                  MỚI
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 mt-1">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#1B1D21] text-[#E6E8EB] border border-[#30343B]">
                {shortPlaystyleLabel(comp.playstyle)}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${difficulty.className}`}
              >
                {difficulty.label}
              </span>
            </div>
          </div>
        </div>

        {/* Center (flex-1): Trait pills DIRECTLY ABOVE tightly packed champion row */}
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          {/* Active trait pills row */}
          <div className="flex items-center gap-1 flex-wrap">
            {comp.traits.slice(0, 8).map((tr) => (
              <div
                key={tr.apiName}
                title={`${tr.numUnits} ${tr.name}`}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none ${
                  TRAIT_STYLE_COLORS[tr.style] || TRAIT_STYLE_COLORS[1]
                }`}
              >
                {tr.iconUrl && (
                  <img
                    src={tr.iconUrl}
                    alt={tr.name}
                    className={`w-3 h-3 shrink-0 ${
                      tr.iconUrl.includes('communitydragon')
                        ? 'invert brightness-200'
                        : 'brightness-110'
                    }`}
                  />
                )}
                <span className="tabular-nums">{tr.numUnits}</span>
              </div>
            ))}
          </div>

          {/* Champion portraits row */}
          <div className="flex items-start gap-1.5 overflow-x-auto pb-0.5">
            {comp.units.map((unit) => (
              <div
                key={unit.apiName}
                className="flex flex-col items-center shrink-0 w-[48px]"
                title={`${unit.name} (${unit.cost}g) — ${Math.round(unit.frequency * 100)}%`}
              >
                {/* 3-star indicator directly on top */}
                <div className="relative pt-1.5">
                  {unit.prioritizeThreeStar && (
                    <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 text-[9px] font-extrabold text-[#F0C65E] leading-none tracking-[-1px] z-10 whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
                      ★★★
                    </span>
                  )}

                  {/* 44px square portrait with 2px cost-colored border */}
                  <div
                    className={`w-[44px] h-[44px] rounded-[4px] border-2 overflow-hidden bg-[#1B1D21] ${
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
                      <div className="w-full h-full flex items-center justify-center text-[9px] text-[#9AA0A8] text-center p-0.5">
                        {unit.name}
                      </div>
                    )}
                  </div>

                  {/* Overlapping 14px BIS item icons at bottom edge */}
                  {unit.bisItems.length > 0 && (
                    <div className="flex items-center justify-center gap-[1px] -mt-[8px] relative z-10 h-[15px]">
                      {unit.bisItems.slice(0, 3).map((it) => (
                        <img
                          key={it.apiName}
                          src={it.iconUrl}
                          alt={it.name}
                          title={`${it.name} (${it.avgPlacement.toFixed(2)})`}
                          className="w-[14px] h-[14px] rounded-[2px] border border-[#111317] bg-[#1B1D21]"
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Short champion name directly below */}
                <span
                  className={`text-[10px] leading-tight text-[#C7CCD2] truncate w-full text-center ${
                    unit.bisItems.length > 0 ? 'mt-0.5' : 'mt-1'
                  }`}
                >
                  {unit.name}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Right (~280px): Tiny top-right actions + 4 horizontal stat columns + chevron */}
        <div className="xl:w-[290px] shrink-0 flex flex-col gap-1.5 border-t xl:border-t-0 border-[#30343B] pt-2 xl:pt-0">
          {/* Tiny top-right icon actions */}
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={handleCopySummary}
              title="Sao chép tóm tắt đội hình"
              className="p-1 rounded bg-[#1B1D21] border border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#30343B] transition cursor-pointer"
            >
              {copiedSummary ? (
                <Check className="w-3 h-3 text-[#4ADE80]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
            </button>
            <button
              type="button"
              onClick={handleCopyShare}
              title="Sao chép link chia sẻ"
              className="p-1 rounded bg-[#1B1D21] border border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#30343B] transition cursor-pointer"
            >
              {copiedShare ? (
                <Check className="w-3 h-3 text-[#4ADE80]" />
              ) : (
                <Share2 className="w-3 h-3" />
              )}
            </button>
            {window.macMetaTft?.isElectron && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPinComp(comp);
                }}
                title="Ghim lên HUD"
                className={`p-1 rounded border transition cursor-pointer ${
                  isPinned
                    ? 'bg-[#F0A44E] text-[#111317] border-[#F0A44E]'
                    : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8] hover:text-[#F0A44E] hover:bg-[#30343B]'
                }`}
              >
                <Pin className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* 4 horizontal tabular-nums stat columns + chevron */}
          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-4 gap-2 flex-1 text-center tabular-nums">
              <div>
                <div className={`text-[13px] font-bold leading-tight ${placeTextColor(comp.avgPlacement)}`}>
                  {comp.avgPlacement.toFixed(2)}
                </div>
                <div className="text-[10px] text-[#9AA0A8] mt-0.5 whitespace-nowrap">
                  Hạng TB
                </div>
              </div>
              <div>
                <div className="text-[13px] font-bold leading-tight text-[#E6E8EB]">
                  {comp.pickRate.toFixed(2)}
                </div>
                <div className="text-[10px] text-[#9AA0A8] mt-0.5 whitespace-nowrap">
                  Tỷ Lệ Chọn
                </div>
              </div>
              <div>
                <div className={`text-[13px] font-bold leading-tight ${winTextColor(comp.winRate)}`}>
                  {comp.winRate.toFixed(1)}%
                </div>
                <div className="text-[10px] text-[#9AA0A8] mt-0.5 whitespace-nowrap">
                  Tỷ Lệ Thắng
                </div>
              </div>
              <div>
                <div className={`text-[13px] font-bold leading-tight ${top4TextColor(comp.top4Rate)}`}>
                  {comp.top4Rate.toFixed(1)}%
                </div>
                <div className="text-[10px] text-[#9AA0A8] mt-0.5 whitespace-nowrap">
                  Tỷ Lệ Top 4
                </div>
              </div>
            </div>

            <div className="text-[#9AA0A8] shrink-0">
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
