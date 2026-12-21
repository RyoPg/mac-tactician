import React, { useMemo, useState } from 'react';
import {
  AugmentCategory,
  AugmentRarity,
  AugmentStat,
  TierGrade,
} from '../../engine/types';
import {
  Search,
  Trophy,
  X,
  Plus,
  Check,
  RotateCcw,
  ArrowUpDown,
  LayoutGrid,
  List,
} from 'lucide-react';

interface Props {
  augments: AugmentStat[];
}

type ViewMode = 'tier' | 'table';
type TableSort = 'avg_place' | 'win_rate' | 'top4';

const TIER_ORDER: TierGrade[] = ['S', 'A', 'B', 'C', 'F'];

const TIER_RAIL_BG: Record<TierGrade, string> = {
  S: '#E06C75',
  A: '#F0A44E',
  B: '#E3C754',
  C: '#7DC879',
  F: '#74849A',
};

const RARITY_META: Record<
  AugmentRarity,
  { label: string; color: string; border: string; activeBg: string }
> = {
  silver: {
    label: 'Bạc',
    color: '#9CA3AF',
    border: '#94A3B8',
    activeBg: '#2E323A',
  },
  gold: {
    label: 'Vàng',
    color: '#E5B84B',
    border: '#EAB308',
    activeBg: '#332C1E',
  },
  prismatic: {
    label: 'Kim Cương',
    color: '#C084FC',
    border: '#C084FC',
    activeBg: '#2E2338',
  },
};

const CATEGORY_LABEL: Record<AugmentCategory, string> = {
  trait: 'Tộc / Hệ',
  econ: 'Kinh tế / XP',
  combat: 'Chiến đấu',
  item: 'Trang bị',
  reroll: 'Reroll',
};

function placeColor(avg: number): string {
  if (avg <= 4.1) return '#4ADE80';
  if (avg <= 4.35) return '#7DC879';
  if (avg <= 4.6) return '#E5B84B';
  return '#E06C75';
}

function formatTooltip(aug: AugmentStat): string {
  const parts = [
    `${aug.name} (${RARITY_META[aug.rarity].label} • Bậc ${aug.tier})`,
    `Thắng: ${aug.winRate.toFixed(1)}% | Top 4: ${aug.top4Rate.toFixed(1)}% | Hạng TB: #${aug.avgPlacement.toFixed(2)}`,
  ];
  if (aug.description) {
    parts.push(aug.description);
  }
  return parts.join('\n');
}

export const AugmentTierView: React.FC<Props> = ({ augments }) => {
  const [viewMode, setViewMode] = useState<ViewMode>('tier');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [rarityFilter, setRarityFilter] = useState<AugmentRarity | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<AugmentCategory | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<TableSort>('avg_place');
  const [quickPickQuery, setQuickPickQuery] = useState('');

  const augmentById = useMemo(() => {
    const map = new Map<string, AugmentStat>();
    for (const a of augments) map.set(a.apiName, a);
    return map;
  }, [augments]);

  const selectedAugments = useMemo(
    () =>
      selectedIds
        .map((id) => augmentById.get(id))
        .filter((a): a is AugmentStat => Boolean(a)),
    [selectedIds, augmentById]
  );

  const bestSelectedId = useMemo(() => {
    if (selectedAugments.length < 2) return null;
    const sorted = [...selectedAugments].sort(
      (a, b) => a.avgPlacement - b.avgPlacement || b.winRate - a.winRate
    );
    return sorted[0]?.apiName ?? null;
  }, [selectedAugments]);

  const toggleSelect = (apiName: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(apiName)) {
        return prev.filter((id) => id !== apiName);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), apiName];
      }
      return [...prev, apiName];
    });
  };

  const toggleRarity = (rarity: AugmentRarity) => {
    setRarityFilter((prev) => (prev === rarity ? 'ALL' : rarity));
  };

  const quickPickSuggestions = useMemo(() => {
    const q = quickPickQuery.trim().toLowerCase();
    if (!q) return [];
    return augments
      .filter(
        (a) =>
          !selectedIds.includes(a.apiName) &&
          (a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [augments, quickPickQuery, selectedIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = augments.filter((a) => {
      if (rarityFilter !== 'ALL' && a.rarity !== rarityFilter) return false;
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (q) {
        const hit =
          a.name.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          (a.associatedTraitName || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'win_rate') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      if (sortBy === 'top4') return b.top4Rate - a.top4Rate || a.avgPlacement - b.avgPlacement;
      return a.avgPlacement - b.avgPlacement || b.winRate - a.winRate;
    });
    return list;
  }, [augments, search, rarityFilter, categoryFilter, sortBy]);

  const groupedByTier = useMemo(() => {
    const groups: Record<TierGrade, AugmentStat[]> = {
      S: [],
      A: [],
      B: [],
      C: [],
      F: [],
    };
    for (const a of filtered) {
      groups[a.tier].push(a);
    }
    return groups;
  }, [filtered]);

  return (
    <div className="space-y-3 text-[#E6E8EB]">
      {/* Top Compact Toolbar */}
      <div className="bg-[#22252A] border border-[#30343B] rounded-md px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[17px] font-bold tracking-tight text-[#E6E8EB] leading-none">
              Bảng Phân Hạng Nâng Cấp
            </h1>
            <span className="text-[11px] text-[#9AA0A8] tabular-nums">
              {filtered.length}/{augments.length}
            </span>
          </div>

          {/* View mode toggle */}
          <div className="inline-flex items-center bg-[#1B1D21] border border-[#30343B] rounded p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('tier')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                viewMode === 'tier'
                  ? 'bg-[#2E323A] text-[#E6E8EB]'
                  : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Theo Bậc Xếp Hạng
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[#2E323A] text-[#E6E8EB]'
                  : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Theo Nâng Cấp
            </button>
          </div>
        </div>

        {/* Controls row */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Rarity quick filter buttons */}
          <div className="inline-flex items-center gap-1">
            {(['silver', 'gold', 'prismatic'] as AugmentRarity[]).map((r) => {
              const meta = RARITY_META[r];
              const isActive = rarityFilter === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRarity(r)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border transition cursor-pointer"
                  style={{
                    backgroundColor: isActive ? meta.activeBg : '#1B1D21',
                    borderColor: isActive ? meta.color : '#30343B',
                    color: isActive ? meta.color : '#C9CDD4',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.color }}
                  />
                  {meta.label}
                </button>
              );
            })}
          </div>

          {/* Category select */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AugmentCategory | 'ALL')}
            className="bg-[#1B1D21] border border-[#30343B] focus:border-[#F0A44E] rounded px-2.5 py-1.5 text-xs text-[#E6E8EB] outline-none cursor-pointer"
          >
            <option value="ALL" className="bg-[#1B1D21]">Mọi nhóm</option>
            <option value="trait" className="bg-[#1B1D21]">Tộc / Hệ</option>
            <option value="combat" className="bg-[#1B1D21]">Chiến đấu</option>
            <option value="econ" className="bg-[#1B1D21]">Kinh tế / XP</option>
            <option value="item" className="bg-[#1B1D21]">Trang bị</option>
            <option value="reroll" className="bg-[#1B1D21]">Reroll</option>
          </select>

          {viewMode === 'table' && (
            <div className="inline-flex items-center gap-1.5 bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#9AA0A8]" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as TableSort)}
                className="bg-transparent text-xs text-[#E6E8EB] outline-none cursor-pointer"
              >
                <option value="avg_place" className="bg-[#1B1D21]">Hạng TB</option>
                <option value="win_rate" className="bg-[#1B1D21]">Thắng %</option>
                <option value="top4" className="bg-[#1B1D21]">Top 4%</option>
              </select>
            </div>
          )}

          {/* Compact search input */}
          <div className="relative flex-1 min-w-[200px] sm:max-w-[260px] ml-auto">
            <Search className="w-3.5 h-3.5 text-[#9AA0A8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm kiếm Nâng Cấp..."
              className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#F0A44E] rounded pl-8 pr-7 py-1.5 text-xs text-[#E6E8EB] placeholder:text-[#6E747E] outline-none transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                title="Xóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9AA0A8] hover:text-[#E6E8EB] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Toggleable 3-Augment Comparison Strip (only shown when >= 1 selected) */}
      {selectedAugments.length > 0 && (
        <section className="bg-[#1B1D21] border border-[#30343B] rounded-md p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#E6E8EB]">
                So sánh ({selectedAugments.length}/3)
              </span>
              <span className="text-[11px] text-[#9AA0A8]">
                Chọn tối đa 3 Nâng Cấp
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-52">
                <Search className="w-3 h-3 text-[#9AA0A8] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={quickPickQuery}
                  onChange={(e) => setQuickPickQuery(e.target.value)}
                  placeholder="Thêm nhanh..."
                  className="w-full bg-[#22252A] border border-[#30343B] focus:border-[#F0A44E] rounded pl-7 pr-2.5 py-1 text-[11px] text-[#E6E8EB] placeholder:text-[#6E747E] outline-none"
                />
                {quickPickSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#1B1D21] border border-[#30343B] rounded overflow-hidden">
                    {quickPickSuggestions.map((s) => (
                      <button
                        key={s.apiName}
                        type="button"
                        onClick={() => {
                          toggleSelect(s.apiName);
                          setQuickPickQuery('');
                        }}
                        className="w-full px-2 py-1.5 flex items-center gap-2 hover:bg-[#2A2E35] text-left text-[11px] cursor-pointer"
                      >
                        <span
                          className="w-4 h-4 rounded-sm flex items-center justify-center text-[10px] font-black text-[#111317] shrink-0"
                          style={{ backgroundColor: TIER_RAIL_BG[s.tier] }}
                        >
                          {s.tier}
                        </span>
                        <span className="text-[#E6E8EB] truncate flex-1">{s.name}</span>
                        <span className="text-[#E5B84B] tabular-nums shrink-0">
                          {s.winRate.toFixed(1)}%
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#22252A] border border-[#30343B] hover:border-[#E06C75] text-[11px] text-[#C9CDD4] hover:text-[#E06C75] transition cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Xóa hết
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-stretch">
            {[0, 1, 2].map((slotIdx) => {
              const aug = selectedAugments[slotIdx];
              if (!aug) {
                return (
                  <div
                    key={`empty-${slotIdx}`}
                    className="border border-dashed border-[#30343B] rounded bg-[#22252A]/50 flex items-center justify-center gap-1.5 px-3 py-4 text-[11px] text-[#6E747E] h-full min-h-[112px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ô #{slotIdx + 1}
                  </div>
                );
              }

              const isBest = bestSelectedId === aug.apiName;
              const rarity = RARITY_META[aug.rarity];

              return (
                <div
                  key={aug.apiName}
                  className={`bg-[#22252A] rounded p-2.5 border flex flex-col justify-between gap-2 h-full ${
                    isBest ? 'border-[#4ADE80]' : 'border-[#30343B]'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <div
                      className="w-7 h-7 rounded-sm flex items-center justify-center text-sm font-black text-[#111317] shrink-0"
                      style={{ backgroundColor: TIER_RAIL_BG[aug.tier] }}
                    >
                      {aug.tier}
                    </div>

                    {aug.iconUrl ? (
                      <img
                        src={aug.iconUrl}
                        alt={aug.name}
                        className="w-8 h-8 rounded-sm bg-[#1B1D21] object-cover shrink-0"
                        style={{ border: `1.5px solid ${rarity.border}` }}
                      />
                    ) : (
                      <div
                        className="w-8 h-8 rounded-sm bg-[#1B1D21] shrink-0"
                        style={{ border: `1.5px solid ${rarity.border}` }}
                      />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-xs font-bold text-[#E6E8EB] truncate"
                          title={aug.name}
                        >
                          {aug.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                        <span style={{ color: rarity.color }}>{rarity.label}</span>
                        <span className="text-[#4B515B]">•</span>
                        <span className="text-[#9AA0A8] truncate">
                          {CATEGORY_LABEL[aug.category]}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isBest && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#1B2D22] border border-[#4ADE80]/60 text-[#4ADE80] text-[9px] font-bold tracking-wide whitespace-nowrap">
                          <Trophy className="w-2.5 h-2.5" />
                          TỐT NHẤT
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleSelect(aug.apiName)}
                        title="Bỏ chọn"
                        className="p-0.5 rounded-sm text-[#9AA0A8] hover:text-[#E06C75] hover:bg-[#2E323A] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 tabular-nums">
                    <div className="bg-[#1B1D21] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase tracking-wide text-[#9AA0A8]">
                        Thắng %
                      </div>
                      <div className="text-xs font-bold text-[#E5B84B]">
                        {aug.winRate.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-[#1B1D21] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase tracking-wide text-[#9AA0A8]">
                        Top 4%
                      </div>
                      <div className="text-xs font-bold text-[#4ADE80]">
                        {aug.top4Rate.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-[#1B1D21] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase tracking-wide text-[#9AA0A8]">
                        Hạng TB
                      </div>
                      <div
                        className="text-xs font-bold"
                        style={{ color: placeColor(aug.avgPlacement) }}
                      >
                        #{aug.avgPlacement.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Content */}
      {filtered.length === 0 ? (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md py-12 text-center text-xs text-[#9AA0A8]">
          Không tìm thấy Nâng Cấp phù hợp.
        </div>
      ) : viewMode === 'tier' ? (
        /* Classic Horizontal TierMaker Rows */
        <div className="border border-[#30343B] rounded-md overflow-hidden divide-y divide-[#30343B]">
          {TIER_ORDER.map((tier) => {
            const list = groupedByTier[tier];
            if (list.length === 0) return null;

            return (
              <div key={tier} className="flex w-full min-h-[82px]">
                {/* Solid Left Tier Rail */}
                <div
                  className="w-16 sm:w-24 shrink-0 flex items-center justify-center font-black text-2xl text-[#111317] select-none border-r border-[#30343B]"
                  style={{ backgroundColor: TIER_RAIL_BG[tier] }}
                >
                  {tier}
                </div>

                {/* Dense Icon Grid */}
                <div className="flex-1 flex flex-wrap gap-2 p-2.5 bg-[#22252A]">
                  {list.map((aug) => {
                    const isPicked = selectedIds.includes(aug.apiName);
                    const rarity = RARITY_META[aug.rarity];

                    return (
                      <button
                        key={aug.apiName}
                        type="button"
                        onClick={() => toggleSelect(aug.apiName)}
                        title={formatTooltip(aug)}
                        className={`w-[68px] flex flex-col items-center gap-1 p-1 rounded transition cursor-pointer group focus:outline-none ${
                          isPicked
                            ? 'bg-[#2C2820] ring-2 ring-[#F0A44E]'
                            : 'hover:bg-[#2A2E35]'
                        }`}
                      >
                        <div className="relative w-12 h-12 shrink-0">
                          {aug.iconUrl ? (
                            <img
                              src={aug.iconUrl}
                              alt={aug.name}
                              loading="lazy"
                              className="w-12 h-12 rounded-sm bg-[#1B1D21] object-cover block"
                              style={{ border: `1.5px solid ${rarity.border}` }}
                            />
                          ) : (
                            <div
                              className="w-12 h-12 rounded-sm bg-[#1B1D21] flex items-center justify-center text-[10px] font-bold text-[#9AA0A8]"
                              style={{ border: `1.5px solid ${rarity.border}` }}
                            >
                              {aug.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          {isPicked && (
                            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-sm bg-[#F0A44E] text-[#111317] flex items-center justify-center">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <span className="w-full text-[10px] leading-tight text-[#C9CDD4] group-hover:text-[#E6E8EB] truncate text-center">
                          {aug.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Flat Table Mode ("Theo Nâng Cấp") */
        <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden overflow-x-auto">
          <div className="min-w-[660px]">
            <div className="grid grid-cols-[52px_1fr_88px_88px_88px_88px] gap-2 px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[11px] font-semibold text-[#9AA0A8] uppercase tracking-wide select-none">
              <div>Bậc</div>
              <div>Nâng Cấp</div>
              <button
                type="button"
                onClick={() => setSortBy('win_rate')}
                className={`text-right cursor-pointer hover:text-[#E6E8EB] ${
                  sortBy === 'win_rate' ? 'text-[#E5B84B]' : ''
                }`}
              >
                Thắng %
              </button>
              <button
                type="button"
                onClick={() => setSortBy('top4')}
                className={`text-right cursor-pointer hover:text-[#E6E8EB] ${
                  sortBy === 'top4' ? 'text-[#4ADE80]' : ''
                }`}
              >
                Top 4%
              </button>
              <button
                type="button"
                onClick={() => setSortBy('avg_place')}
                className={`text-right cursor-pointer hover:text-[#E6E8EB] ${
                  sortBy === 'avg_place' ? 'text-[#E6E8EB]' : ''
                }`}
              >
                Hạng TB
              </button>
              <div className="text-center">So sánh</div>
            </div>

            <div className="divide-y divide-[#30343B] max-h-[680px] overflow-y-auto">
              {filtered.map((aug) => {
                const isPicked = selectedIds.includes(aug.apiName);
                const rarity = RARITY_META[aug.rarity];

                return (
                  <div
                    key={aug.apiName}
                    onClick={() => toggleSelect(aug.apiName)}
                    title={formatTooltip(aug)}
                    className={`grid grid-cols-[52px_1fr_88px_88px_88px_88px] gap-2 px-3 py-2 items-center cursor-pointer transition ${
                      isPicked
                        ? 'bg-[#2C2820] border-l-2 border-l-[#F0A44E]'
                        : 'hover:bg-[#2A2E35]'
                    }`}
                  >
                    <div>
                      <span
                        className="w-7 h-7 rounded-sm flex items-center justify-center text-xs font-black text-[#111317]"
                        style={{ backgroundColor: TIER_RAIL_BG[aug.tier] }}
                      >
                        {aug.tier}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 min-w-0">
                      {aug.iconUrl ? (
                        <img
                          src={aug.iconUrl}
                          alt={aug.name}
                          loading="lazy"
                          className="w-8 h-8 rounded-sm bg-[#1B1D21] object-cover shrink-0"
                          style={{ border: `1.5px solid ${rarity.border}` }}
                        />
                      ) : (
                        <div
                          className="w-8 h-8 rounded-sm bg-[#1B1D21] shrink-0"
                          style={{ border: `1.5px solid ${rarity.border}` }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-[#E6E8EB] truncate">
                            {aug.name}
                          </span>
                          <span
                            className="text-[10px] font-medium px-1.5 py-0.5 rounded-sm bg-[#1B1D21] border border-[#30343B] shrink-0"
                            style={{ color: rarity.color }}
                          >
                            {rarity.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9AA0A8] truncate">
                          {aug.description || CATEGORY_LABEL[aug.category]}
                        </div>
                      </div>
                    </div>

                    <div className="text-right text-[13px] font-semibold text-[#E5B84B] tabular-nums">
                      {aug.winRate.toFixed(1)}%
                    </div>

                    <div className="text-right text-[13px] font-semibold text-[#4ADE80] tabular-nums">
                      {aug.top4Rate.toFixed(1)}%
                    </div>

                    <div
                      className="text-right text-[13px] font-bold tabular-nums"
                      style={{ color: placeColor(aug.avgPlacement) }}
                    >
                      #{aug.avgPlacement.toFixed(2)}
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(aug.apiName);
                        }}
                        className={`px-2 py-1 rounded-sm text-[11px] font-semibold inline-flex items-center gap-1 border transition cursor-pointer ${
                          isPicked
                            ? 'bg-[#F0A44E] border-[#F0A44E] text-[#111317]'
                            : 'bg-[#1B1D21] border-[#30343B] text-[#C9CDD4] hover:border-[#F0A44E] hover:text-[#F0A44E]'
                        }`}
                      >
                        {isPicked ? (
                          <>
                            <Check className="w-3 h-3" /> Chọn
                          </>
                        ) : (
                          <>
                            <Plus className="w-3 h-3" /> So sánh
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
