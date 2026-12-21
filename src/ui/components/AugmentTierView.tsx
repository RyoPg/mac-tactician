import React, { useMemo, useState } from 'react';
import {
  AugmentCategory,
  AugmentRarity,
  AugmentStat,
  TierGrade,
} from '../../engine/types';
import {
  Search,
  Sparkles,
  Trophy,
  X,
  Plus,
  Check,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';

interface Props {
  augments: AugmentStat[];
}

const TIERS: Array<TierGrade | 'ALL'> = ['ALL', 'S', 'A', 'B', 'C', 'F'];

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-[#F5B942] to-[#D99B26] text-[#0B0F17] shadow-sm shadow-[#F5B942]/20',
  A: 'bg-indigo-500/90 text-white shadow-sm shadow-indigo-500/20',
  B: 'bg-[#38BDF8]/90 text-[#0B0F17]',
  C: 'bg-slate-700/90 text-slate-100',
  F: 'bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/35',
};

const TIER_BTN_ACTIVE: Record<string, string> = {
  ALL: 'data-[active=true]:bg-[#1F293B] data-[active=true]:text-slate-50',
  S: 'data-[active=true]:bg-[#F5B942] data-[active=true]:text-[#0B0F17] font-semibold',
  A: 'data-[active=true]:bg-indigo-500/90 data-[active=true]:text-white font-semibold',
  B: 'data-[active=true]:bg-[#38BDF8]/90 data-[active=true]:text-[#0B0F17] font-semibold',
  C: 'data-[active=true]:bg-slate-600 data-[active=true]:text-slate-50 font-semibold',
  F: 'data-[active=true]:bg-[#FB7185]/20 data-[active=true]:text-[#FB7185] font-semibold',
};

const RARITY_LABEL: Record<AugmentRarity, { label: string; cls: string }> = {
  silver: {
    label: 'Bạc',
    cls: 'bg-slate-700/50 text-slate-200 border-slate-500/40',
  },
  gold: {
    label: 'Vàng',
    cls: 'bg-[#F5B942]/15 text-[#F5B942] border-[#F5B942]/40',
  },
  prismatic: {
    label: 'Kim Cương',
    cls: 'bg-fuchsia-500/15 text-cyan-200 border-cyan-300/50',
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
  if (avg <= 4.1) return 'text-[#34D399]';
  if (avg <= 4.35) return 'text-teal-300';
  if (avg <= 4.6) return 'text-[#F5B942]';
  return 'text-[#FB7185]';
}

export const AugmentTierView: React.FC<Props> = ({ augments }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<TierGrade | 'ALL'>('ALL');
  const [rarityFilter, setRarityFilter] = useState<AugmentRarity | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<AugmentCategory | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<'avg_place' | 'win_rate' | 'top4'>('avg_place');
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
    if (selectedAugments.length < 2) return selectedAugments[0]?.apiName ?? null;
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
      if (tierFilter !== 'ALL' && a.tier !== tierFilter) return false;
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
  }, [augments, search, tierFilter, rarityFilter, categoryFilter, sortBy]);

  return (
    <div className="space-y-4">
      {/* 3-Augment Comparator */}
      <section className="obsidian-card rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#F5B942]" />
            <h2 className="text-sm font-bold text-slate-50 tracking-tight">
              So sánh Lõi Công Nghệ
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={quickPickQuery}
                onChange={(e) => setQuickPickQuery(e.target.value)}
                placeholder="Gõ tên Lõi để thêm nhanh..."
                className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none transition"
              />
              {quickPickSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#0E131D] border border-[#1F293B] rounded-lg shadow-2xl overflow-hidden">
                  {quickPickSuggestions.map((s) => (
                    <button
                      key={s.apiName}
                      type="button"
                      onClick={() => {
                        toggleSelect(s.apiName);
                        setQuickPickQuery('');
                      }}
                      className="w-full px-2.5 py-2 flex items-center gap-2 hover:bg-[#192132] text-left text-xs transition cursor-pointer"
                    >
                      <span
                        className={`w-5 h-5 rounded flex items-center justify-center text-[11px] font-bold shrink-0 ${TIER_BADGE[s.tier]}`}
                      >
                        {s.tier}
                      </span>
                      <span className="text-slate-100 font-medium truncate flex-1">{s.name}</span>
                      <span className="text-[#F5B942] font-semibold shrink-0 tabular-nums">
                        {s.winRate.toFixed(1)}%
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FB7185]/15 hover:bg-[#FB7185]/25 text-[#FB7185] text-xs font-medium transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Chọn lại
              </button>
            )}
          </div>
        </div>

        {/* 3 Comparison Slots */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[0, 1, 2].map((slotIdx) => {
            const aug = selectedAugments[slotIdx];
            if (!aug) {
              return (
                <div
                  key={slotIdx}
                  className="border border-dashed border-[#1F293B] rounded-xl p-4 flex flex-col items-center justify-center text-center min-h-[128px] bg-[#0B0F17]/50"
                >
                  <Plus className="w-5 h-5 text-slate-600 mb-1" />
                  <div className="text-xs font-medium text-slate-400">
                    Ô Lõi #{slotIdx + 1}
                  </div>
                </div>
              );
            }

            const isBest = bestSelectedId === aug.apiName && selectedAugments.length >= 2;
            return (
              <div
                key={aug.apiName}
                className={`relative rounded-xl p-3.5 border transition flex flex-col justify-between ${
                  isBest
                    ? 'bg-[#0C241E]/60 border-[#34D399]/60 ring-1 ring-[#34D399]/25'
                    : 'bg-[#0E131D] border-[#1F293B]'
                }`}
              >
                <div>
                  <button
                    type="button"
                    onClick={() => toggleSelect(aug.apiName)}
                    title="Bỏ chọn"
                    className="absolute top-2 right-2 p-1 rounded-md hover:bg-[#1F293B] text-slate-400 hover:text-[#FB7185] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  {isBest && (
                    <div className="absolute top-2.5 right-9 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#34D399]/15 border border-[#34D399]/40 text-[#34D399] text-[10px] font-semibold">
                      <Trophy className="w-3 h-3" />
                      TỐT NHẤT
                    </div>
                  )}

                  <div className="flex items-start gap-2.5 pr-24">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg font-extrabold shrink-0 ${TIER_BADGE[aug.tier]}`}
                  >
                    {aug.tier}
                  </div>
                  {aug.iconUrl && (
                    <img
                      src={aug.iconUrl}
                      alt={aug.name}
                      className="w-10 h-10 rounded-lg border border-[#1F293B] bg-slate-900 object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-white truncate" title={aug.name}>
                      {aug.name}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${RARITY_LABEL[aug.rarity].cls}`}
                      >
                        {RARITY_LABEL[aug.rarity].label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#1F293B]/80 text-slate-300 text-[10px]">
                        {CATEGORY_LABEL[aug.category]}
                      </span>
                    </div>
                  </div>
                </div>
                </div>

                <div>
                  <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-[#1F293B] text-center tabular-nums">
                  <div className="bg-[#0B0F17] rounded-lg py-1.5 border border-[#1F293B]/70">
                    <div className="text-[10px] text-slate-400 uppercase tracking-wide">Thắng</div>
                    <div className="text-sm font-bold text-[#F5B942]">
                      {aug.winRate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-[#0B0F17] rounded-lg py-1.5 border border-[#1F293B]/70">
                    <div className="text-[10px] text-slate-400 uppercase tracking-wide">Top 4</div>
                    <div className="text-sm font-semibold text-[#34D399]">
                      {aug.top4Rate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-[#0B0F17] rounded-lg py-1.5 border border-[#1F293B]/70">
                    <div className="text-[10px] text-slate-400 uppercase tracking-wide">Hạng TB</div>
                    <div className={`text-sm font-bold ${placeColor(aug.avgPlacement)}`}>
                      #{aug.avgPlacement.toFixed(2)}
                    </div>
                  </div>
                </div>

                  {aug.description && (
                    <p className="text-[11px] text-slate-400 mt-2 line-clamp-2 leading-relaxed" title={aug.description}>
                      {aug.description}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Filter Bar */}
      <div className="obsidian-card rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm Lõi Công Nghệ..."
              className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition"
            />
          </div>

          <div className="flex items-center gap-0.5 bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] overflow-x-auto">
            {TIERS.map((t) => (
              <button
                key={t}
                type="button"
                data-active={tierFilter === t}
                onClick={() => setTierFilter(t)}
                className={`px-2.5 py-1 rounded-md text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer whitespace-nowrap ${TIER_BTN_ACTIVE[t]}`}
              >
                {t === 'ALL' ? 'Tất cả' : `Bậc ${t}`}
              </button>
            ))}
          </div>

          <select
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value as AugmentRarity | 'ALL')}
            className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-[#F5B942]/60"
          >
            <option value="ALL">Mọi bậc hiếm</option>
            <option value="silver">Lõi Bạc</option>
            <option value="gold">Lõi Vàng</option>
            <option value="prismatic">Lõi Kim Cương</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AugmentCategory | 'ALL')}
            className="bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-[#F5B942]/60"
          >
            <option value="ALL">Mọi nhóm Lõi</option>
            <option value="trait">Tộc / Hệ</option>
            <option value="combat">Chiến đấu</option>
            <option value="econ">Kinh tế / XP</option>
            <option value="item">Trang bị</option>
            <option value="reroll">Reroll</option>
          </select>

          <div className="flex items-center gap-1.5 bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#F5B942]" />
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'avg_place' | 'win_rate' | 'top4')
              }
              className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
            >
              <option value="avg_place" className="bg-[#131926]">
                Bậc S → F (Hạng TB)
              </option>
              <option value="win_rate" className="bg-[#131926]">
                Tỉ lệ thắng cao nhất
              </option>
              <option value="top4" className="bg-[#131926]">
                Tỉ lệ Top 4% cao nhất
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* Augment Tier Table */}
      <div className="obsidian-card rounded-xl overflow-hidden overflow-x-auto">
        <div className="min-w-[660px]">
          <div className="grid grid-cols-[54px_1fr_92px_92px_92px_96px] gap-2 px-4 py-3 bg-[#0E131D] border-b border-[#1F293B] text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
            <div>Bậc</div>
            <div>Lõi Công Nghệ</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Top 4%</div>
            <div className="text-right">Hạng TB</div>
            <div className="text-center">So sánh</div>
          </div>

          <div className="divide-y divide-[#1F293B]/70 max-h-[620px] overflow-y-auto">
            {filtered.map((aug) => {
              const isPicked = selectedIds.includes(aug.apiName);
              return (
                <div
                  key={aug.apiName}
                  onClick={() => toggleSelect(aug.apiName)}
                  className={`grid grid-cols-[54px_1fr_92px_92px_92px_96px] gap-2 px-4 py-2.5 items-center cursor-pointer transition ${
                    isPicked
                      ? 'bg-[#F5B942]/10 hover:bg-[#F5B942]/15'
                      : 'hover:bg-[#192132]/70'
                  }`}
                >
                  <div>
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-extrabold ${TIER_BADGE[aug.tier]}`}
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
                        className="w-9 h-9 rounded-lg border border-[#1F293B] bg-slate-900 object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-slate-100 truncate">
                          {aug.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${RARITY_LABEL[aug.rarity].cls}`}
                        >
                          {RARITY_LABEL[aug.rarity].label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate" title={aug.description}>
                        {aug.description || CATEGORY_LABEL[aug.category]}
                      </div>
                    </div>
                  </div>

                  <div className="text-right font-semibold text-sm text-[#F5B942] tabular-nums">
                    {aug.winRate.toFixed(1)}%
                  </div>

                  <div className="text-right font-semibold text-sm text-[#34D399] tabular-nums">
                    {aug.top4Rate.toFixed(1)}%
                  </div>

                  <div className={`text-right font-bold text-sm tabular-nums ${placeColor(aug.avgPlacement)}`}>
                    #{aug.avgPlacement.toFixed(2)}
                  </div>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(aug.apiName);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
                        isPicked
                          ? 'bg-[#F5B942] text-[#0B0F17]'
                          : 'bg-[#0B0F17] border border-[#1F293B] text-slate-300 hover:border-[#F5B942]/60 hover:text-[#F5B942]'
                      }`}
                    >
                      {isPicked ? (
                        <>
                          <Check className="w-3 h-3" /> Đã chọn
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" /> Chọn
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
    </div>
  );
};
