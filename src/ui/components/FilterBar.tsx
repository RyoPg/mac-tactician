import React from 'react';
import { PlaystyleTag, TierGrade } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { Search, Filter, RotateCcw, ArrowUpDown } from 'lucide-react';

export type SortField = 'meta_score' | 'avg_place' | 'top4' | 'win' | 'pick';

export interface FilterState {
  search: string;
  tier: TierGrade | 'ALL';
  playstyle: PlaystyleTag | 'ALL';
  championApi: string;
  traitName: string;
  itemApi: string;
  sortBy: SortField;
}

interface Props {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  catalog: CatalogResponse | null;
  totalShown: number;
  totalComps: number;
}

const TIERS: Array<TierGrade | 'ALL'> = ['ALL', 'S', 'A', 'B', 'C', 'F'];
const PLAYSTYLES: Array<{ value: PlaystyleTag | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Mọi lối chơi' },
  { value: 'Fast 9', label: 'Fast 9' },
  { value: 'Fast 8', label: 'Fast 8' },
  { value: 'Standard Lv8', label: 'Chuẩn Lv8' },
  { value: 'Slow Roll Lv7', label: 'Reroll Lv7 (3 vàng)' },
  { value: 'Slow Roll Lv6', label: 'Reroll Lv6 (2 vàng)' },
  { value: 'Slow Roll Lv5', label: 'Reroll Lv5 (1 vàng)' },
];

const TIER_BTN_STYLE: Record<string, string> = {
  ALL: 'data-[active=true]:bg-[#1F293B] data-[active=true]:text-slate-50',
  S: 'data-[active=true]:bg-[#F5B942] data-[active=true]:text-[#0B0F17] font-semibold',
  A: 'data-[active=true]:bg-indigo-500/90 data-[active=true]:text-white font-semibold',
  B: 'data-[active=true]:bg-[#38BDF8]/90 data-[active=true]:text-[#0B0F17] font-semibold',
  C: 'data-[active=true]:bg-slate-600 data-[active=true]:text-slate-50 font-semibold',
  F: 'data-[active=true]:bg-[#FB7185]/20 data-[active=true]:text-[#FB7185] font-semibold',
};

export const FilterBar: React.FC<Props> = ({
  filters,
  onChange,
  catalog,
  totalShown,
  totalComps,
}) => {
  const hasActiveFilter =
    filters.search !== '' ||
    filters.tier !== 'ALL' ||
    filters.playstyle !== 'ALL' ||
    filters.championApi !== '' ||
    filters.traitName !== '' ||
    filters.itemApi !== '';

  const resetAll = () =>
    onChange({
      search: '',
      tier: 'ALL',
      playstyle: 'ALL',
      championApi: '',
      traitName: '',
      itemApi: '',
      sortBy: filters.sortBy,
    });

  return (
    <div className="obsidian-card rounded-xl p-4 space-y-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Search box */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            placeholder="Tìm bài Meta, tướng (Jhin, Akali...), tộc/hệ hoặc trang bị..."
            className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition"
          />
        </div>

        {/* Tier pills */}
        <div className="flex items-center gap-0.5 bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] overflow-x-auto">
          {TIERS.map((t) => (
            <button
              key={t}
              type="button"
              data-active={filters.tier === t}
              onClick={() => onChange({ ...filters, tier: t })}
              className={`px-3 py-1 rounded-md text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer whitespace-nowrap ${TIER_BTN_STYLE[t]}`}
            >
              {t === 'ALL' ? 'Tất cả' : `Tier ${t}`}
            </button>
          ))}
        </div>

        {/* Sort */}
        <div className="flex items-center gap-1.5 bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#F5B942] shrink-0" />
          <select
            value={filters.sortBy}
            onChange={(e) => onChange({ ...filters, sortBy: e.target.value as SortField })}
            className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
          >
            <option value="meta_score" className="bg-[#131926]">Sắp xếp: Chuẩn Meta (Tier)</option>
            <option value="avg_place" className="bg-[#131926]">Hạng TB (Thấp → Cao)</option>
            <option value="top4" className="bg-[#131926]">Tỷ lệ Top 4% cao nhất</option>
            <option value="win" className="bg-[#131926]">Tỷ lệ Top 1% cao nhất</option>
            <option value="pick" className="bg-[#131926]">Độ phổ biến (Pick Rate)</option>
          </select>
        </div>
      </div>

      {/* Second row: granular filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
        <div className="flex items-center gap-1.5 text-slate-400 mr-1">
          <Filter className="w-3.5 h-3.5" />
          <span>Lọc sâu:</span>
        </div>

        <select
          value={filters.playstyle}
          onChange={(e) =>
            onChange({ ...filters, playstyle: e.target.value as PlaystyleTag | 'ALL' })
          }
          className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5 text-slate-200 outline-none focus:border-[#F5B942]/60"
        >
          {PLAYSTYLES.map((p) => (
            <option key={p.value} value={p.value} className="bg-[#131926]">
              {p.label}
            </option>
          ))}
        </select>

        <select
          value={filters.championApi}
          onChange={(e) => onChange({ ...filters, championApi: e.target.value })}
          className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5 text-slate-200 outline-none focus:border-[#F5B942]/60 max-w-[180px]"
        >
          <option value="" className="bg-[#131926]">+ Có Tướng...</option>
          {(catalog?.champions || []).map((c) => (
            <option key={c.apiName} value={c.apiName} className="bg-[#131926]">
              [{c.cost} vàng] {c.name}
            </option>
          ))}
        </select>

        <select
          value={filters.traitName}
          onChange={(e) => onChange({ ...filters, traitName: e.target.value })}
          className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5 text-slate-200 outline-none focus:border-[#F5B942]/60 max-w-[180px]"
        >
          <option value="" className="bg-[#131926]">+ Kích Tộc/Hệ...</option>
          {(catalog?.traits || []).map((t) => (
            <option key={t.apiName} value={t.name} className="bg-[#131926]">
              {t.name}
            </option>
          ))}
        </select>

        <select
          value={filters.itemApi}
          onChange={(e) => onChange({ ...filters, itemApi: e.target.value })}
          className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5 text-slate-200 outline-none focus:border-[#F5B942]/60 max-w-[210px]"
        >
          <option value="" className="bg-[#131926]">+ Dùng Trang bị BIS...</option>
          {(catalog?.items || []).map((it) => (
            <option key={it.apiName} value={it.apiName} className="bg-[#131926]">
              {it.name}
            </option>
          ))}
        </select>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={resetAll}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FB7185]/15 text-[#FB7185] hover:bg-[#FB7185]/25 transition cursor-pointer font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Xóa lọc
          </button>
        )}

        <div className="ml-auto text-slate-400 tabular-nums">
          Hiển thị <span className="text-slate-100 font-semibold">{totalShown}</span> / {totalComps} đội hình
        </div>
      </div>
    </div>
  );
};
