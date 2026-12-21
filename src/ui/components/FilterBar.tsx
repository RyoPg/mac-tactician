import React from 'react';
import { PlaystyleTag, TierGrade } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { Search, RotateCcw, ArrowUpDown } from 'lucide-react';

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
  { value: 'ALL', label: 'Mọi cấp' },
  { value: 'Fast 9', label: 'Fast 9' },
  { value: 'Fast 8', label: 'Fast 8' },
  { value: 'Standard Lv8', label: 'Chuẩn Lv8' },
  { value: 'Slow Roll Lv7', label: 'Reroll Lv7' },
  { value: 'Slow Roll Lv6', label: 'Reroll Lv6' },
  { value: 'Slow Roll Lv5', label: 'Reroll Lv5' },
];

const TIER_BTN_STYLE: Record<string, string> = {
  ALL: 'data-[active=true]:bg-[#30343B] data-[active=true]:text-[#E6E8EB]',
  S: 'data-[active=true]:bg-[#E06C75] data-[active=true]:text-[#111317]',
  A: 'data-[active=true]:bg-[#F0A44E] data-[active=true]:text-[#111317]',
  B: 'data-[active=true]:bg-[#E3C754] data-[active=true]:text-[#111317]',
  C: 'data-[active=true]:bg-[#7DC879] data-[active=true]:text-[#111317]',
  F: 'data-[active=true]:bg-[#74849A] data-[active=true]:text-[#111317]',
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
    <div className="bg-[#22252A] border border-[#30343B] rounded-md px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
      {/* Search box */}
      <div className="relative flex-1 min-w-[180px] max-w-[280px]">
        <Search className="w-3.5 h-3.5 text-[#9AA0A8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Tìm đội hình, tướng, tộc/hệ..."
          className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#F0A44E] rounded pl-8 pr-2.5 py-1.5 text-xs text-[#E6E8EB] placeholder:text-[#74849A] outline-none transition"
        />
      </div>

      {/* Tier pills */}
      <div className="flex items-center gap-0.5 bg-[#1B1D21] p-0.5 rounded border border-[#30343B] overflow-x-auto">
        {TIERS.map((t) => (
          <button
            key={t}
            type="button"
            data-active={filters.tier === t}
            onClick={() => onChange({ ...filters, tier: t })}
            className={`px-2 py-1 rounded-[3px] text-[11px] font-bold text-[#9AA0A8] hover:text-[#E6E8EB] transition cursor-pointer whitespace-nowrap ${TIER_BTN_STYLE[t]}`}
          >
            {t === 'ALL' ? 'Tất cả' : t}
          </button>
        ))}
      </div>

      {/* Playstyle */}
      <select
        value={filters.playstyle}
        onChange={(e) =>
          onChange({ ...filters, playstyle: e.target.value as PlaystyleTag | 'ALL' })
        }
        className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5 text-xs text-[#E6E8EB] outline-none focus:border-[#F0A44E] cursor-pointer"
      >
        {PLAYSTYLES.map((p) => (
          <option key={p.value} value={p.value} className="bg-[#22252A]">
            {p.label}
          </option>
        ))}
      </select>

      {/* Champion */}
      <select
        value={filters.championApi}
        onChange={(e) => onChange({ ...filters, championApi: e.target.value })}
        className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5 text-xs text-[#E6E8EB] outline-none focus:border-[#F0A44E] max-w-[140px] cursor-pointer"
      >
        <option value="" className="bg-[#22252A]">Tướng</option>
        {(catalog?.champions || []).map((c) => (
          <option key={c.apiName} value={c.apiName} className="bg-[#22252A]">
            {c.cost}g • {c.name}
          </option>
        ))}
      </select>

      {/* Trait */}
      <select
        value={filters.traitName}
        onChange={(e) => onChange({ ...filters, traitName: e.target.value })}
        className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5 text-xs text-[#E6E8EB] outline-none focus:border-[#F0A44E] max-w-[130px] cursor-pointer"
      >
        <option value="" className="bg-[#22252A]">Tộc/Hệ</option>
        {(catalog?.traits || []).map((t) => (
          <option key={t.apiName} value={t.name} className="bg-[#22252A]">
            {t.name}
          </option>
        ))}
      </select>

      {/* Item */}
      <select
        value={filters.itemApi}
        onChange={(e) => onChange({ ...filters, itemApi: e.target.value })}
        className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5 text-xs text-[#E6E8EB] outline-none focus:border-[#F0A44E] max-w-[140px] cursor-pointer"
      >
        <option value="" className="bg-[#22252A]">Trang bị</option>
        {(catalog?.items || []).map((it) => (
          <option key={it.apiName} value={it.apiName} className="bg-[#22252A]">
            {it.name}
          </option>
        ))}
      </select>

      {/* Sort */}
      <div className="flex items-center gap-1 bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5">
        <ArrowUpDown className="w-3 h-3 text-[#9AA0A8] shrink-0" />
        <select
          value={filters.sortBy}
          onChange={(e) => onChange({ ...filters, sortBy: e.target.value as SortField })}
          className="bg-transparent text-xs text-[#E6E8EB] outline-none cursor-pointer"
        >
          <option value="meta_score" className="bg-[#22252A]">Xếp hạng Meta</option>
          <option value="avg_place" className="bg-[#22252A]">Hạng TB</option>
          <option value="top4" className="bg-[#22252A]">Tỷ lệ Top 4</option>
          <option value="win" className="bg-[#22252A]">Tỷ lệ Thắng</option>
          <option value="pick" className="bg-[#22252A]">Tỷ lệ Chọn</option>
        </select>
      </div>

      {hasActiveFilter && (
        <button
          type="button"
          onClick={resetAll}
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-[#E06C75]/15 text-[#E06C75] hover:bg-[#E06C75]/25 border border-[#E06C75]/35 transition cursor-pointer font-medium"
        >
          <RotateCcw className="w-3 h-3" />
          Đặt lại
        </button>
      )}

      <div className="ml-auto text-[11px] text-[#9AA0A8] tabular-nums whitespace-nowrap">
        <span className="text-[#E6E8EB] font-semibold">{totalShown}</span>/{totalComps}
      </div>
    </div>
  );
};
