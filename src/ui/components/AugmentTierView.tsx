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
  ShieldCheck,
  Info,
} from 'lucide-react';

interface Props {
  augments: AugmentStat[];
}

const TIERS: Array<TierGrade | 'ALL'> = ['ALL', 'S', 'A', 'B', 'C', 'F'];

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-400 text-slate-950 shadow-md shadow-rose-500/25',
  A: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md shadow-violet-500/20',
  B: 'bg-gradient-to-br from-sky-400 to-blue-600 text-slate-950',
  C: 'bg-slate-700 text-slate-100',
  F: 'bg-red-950/90 text-red-400 border border-red-700/70',
};

const TIER_BTN_ACTIVE: Record<string, string> = {
  ALL: 'data-[active=true]:bg-slate-700 data-[active=true]:text-white',
  S: 'data-[active=true]:bg-gradient-to-r data-[active=true]:from-rose-500 data-[active=true]:to-amber-400 data-[active=true]:text-slate-950 font-bold',
  A: 'data-[active=true]:bg-violet-500 data-[active=true]:text-white font-bold',
  B: 'data-[active=true]:bg-sky-500 data-[active=true]:text-slate-950 font-bold',
  C: 'data-[active=true]:bg-slate-600 data-[active=true]:text-white font-bold',
  F: 'data-[active=true]:bg-red-900/90 data-[active=true]:text-red-200 font-bold',
};

const RARITY_LABEL: Record<AugmentRarity, { label: string; cls: string }> = {
  silver: {
    label: 'Bạc',
    cls: 'bg-slate-700/60 text-slate-200 border-slate-500/50',
  },
  gold: {
    label: 'Vàng',
    cls: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
  },
  prismatic: {
    label: 'Kim Cương',
    cls: 'bg-fuchsia-500/20 text-cyan-200 border-cyan-300/60',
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
  if (avg <= 4.1) return 'text-emerald-400';
  if (avg <= 4.35) return 'text-teal-300';
  if (avg <= 4.6) return 'text-amber-300';
  return 'text-rose-400';
}

export const AugmentTierView: React.FC<Props> = ({ augments }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<TierGrade | 'ALL'>('ALL');
  const [rarityFilter, setRarityFilter] = useState<AugmentRarity | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<AugmentCategory | 'ALL'>('ALL');
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'avg_place' | 'win_rate' | 'top4' | 'sample'>('avg_place');
  const [quickPickQuery, setQuickPickQuery] = useState('');

  const verifiedCount = useMemo(
    () => augments.filter((a) => a.dataBasis === 'live_trait_meta').length,
    [augments]
  );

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
      if (verifiedOnly && a.dataBasis !== 'live_trait_meta') return false;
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
      if (sortBy === 'sample') return b.sampleCount - a.sampleCount || a.avgPlacement - b.avgPlacement;
      if (sortBy === 'win_rate') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      if (sortBy === 'top4') return b.top4Rate - a.top4Rate || a.avgPlacement - b.avgPlacement;
      return a.avgPlacement - b.avgPlacement || b.winRate - a.winRate;
    });
    return list;
  }, [augments, verifiedOnly, search, tierFilter, rarityFilter, categoryFilter, sortBy]);

  return (
    <div className="space-y-4">
      {/* Transparency Notice on Riot Match-V1 Augment Policy */}
      <div className="bg-[#121722] border border-emerald-500/30 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-start sm:items-center gap-2 text-slate-300">
          <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            <strong className="text-emerald-300">Minh bạch dữ liệu thật 100%:</strong> Các Lõi Ấn / Vương Miện Tộc Hệ tính trực tiếp từ{' '}
            <strong className="text-white">số bàn thắng thực tế trên Riot API</strong>. Với lõi chung (Riot khóa trường{' '}
            <code className="text-amber-300">augments</code> khỏi Match-V1 API), hệ thống hiển thị rõ nhãn{' '}
            <strong className="text-slate-200">Riot ẩn API</strong> và lấy mức trung bình nhóm lối chơi — tuyệt đối không tự bịa số ngẫu nhiên.
          </span>
        </div>

        <div className="inline-flex bg-[#0b0e14] p-1 rounded-lg border border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setVerifiedOnly(false)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
              !verifiedOnly ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Tất cả Lõi ({augments.length})
          </button>
          <button
            type="button"
            onClick={() => setVerifiedOnly(true)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
              verifiedOnly
                ? 'bg-emerald-500 text-slate-950'
                : 'text-emerald-300/80 hover:text-emerald-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Chỉ Lõi có trận thật ({verifiedCount})
          </button>
        </div>
      </div>

      {/* 3-Augment In-Game Picker & Comparator */}
      <section className="bg-gradient-to-br from-[#141b29] via-[#121722] to-[#1a1525] border border-amber-500/35 rounded-xl p-4 shadow-xl shadow-black/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-extrabold text-white">
              So sánh 3 Lõi được chọn (Bậc S / A / B / C / F & Phần trăm thắng)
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
                className="w-full bg-[#0b0e14] border border-slate-700 focus:border-amber-400 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
              />
              {quickPickSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#0f1420] border border-slate-700 rounded-lg shadow-2xl overflow-hidden">
                  {quickPickSuggestions.map((s) => (
                    <button
                      key={s.apiName}
                      type="button"
                      onClick={() => {
                        toggleSelect(s.apiName);
                        setQuickPickQuery('');
                      }}
                      className="w-full px-2.5 py-2 flex items-center gap-2 hover:bg-slate-800 text-left text-xs transition cursor-pointer"
                    >
                      <span
                        className={`w-5 h-5 rounded flex items-center justify-center text-[11px] font-black shrink-0 ${TIER_BADGE[s.tier]}`}
                      >
                        {s.tier}
                      </span>
                      <span className="text-slate-100 font-medium truncate flex-1">{s.name}</span>
                      <span className="text-amber-300 font-bold shrink-0">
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
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Chọn lại
              </button>
            )}
          </div>
        </div>

        {/* 3 Comparison Slots */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[0, 1, 2].map((slotIdx) => {
            const aug = selectedAugments[slotIdx];
            if (!aug) {
              return (
                <div
                  key={slotIdx}
                  className="border border-dashed border-slate-700/80 rounded-xl p-4 flex flex-col items-center justify-center text-center min-h-[138px] bg-[#0b0e14]/50"
                >
                  <Plus className="w-5 h-5 text-slate-600 mb-1" />
                  <div className="text-xs font-semibold text-slate-400">
                    Ô Lõi #{slotIdx + 1}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Bấm vào Lõi ở bảng dưới hoặc gõ tên để so sánh
                  </div>
                </div>
              );
            }

            const isBest = bestSelectedId === aug.apiName && selectedAugments.length >= 2;
            const isVerified = aug.dataBasis === 'live_trait_meta';
            return (
              <div
                key={aug.apiName}
                className={`relative rounded-xl p-3.5 border transition ${
                  isBest
                    ? 'bg-emerald-950/35 border-emerald-400/70 ring-1 ring-emerald-400/30'
                    : 'bg-[#0e131e] border-slate-700/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSelect(aug.apiName)}
                  title="Bỏ chọn Lõi này"
                  className="absolute top-2 right-2 p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                {isBest && (
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold mb-2">
                    <Trophy className="w-3 h-3" />
                    KHUYÊN CHỌN TỐT NHẤT
                  </div>
                )}

                <div className="flex items-start gap-2.5 pr-5">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg font-black shrink-0 ${TIER_BADGE[aug.tier]}`}
                  >
                    {aug.tier}
                  </div>
                  {aug.iconUrl && (
                    <img
                      src={aug.iconUrl}
                      alt={aug.name}
                      className="w-10 h-10 rounded-lg border border-slate-700 bg-slate-900 object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm text-white truncate" title={aug.name}>
                      {aug.name}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${RARITY_LABEL[aug.rarity].cls}`}
                      >
                        {RARITY_LABEL[aug.rarity].label}
                      </span>
                      {isVerified ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold">
                          {aug.sampleCount.toLocaleString('vi-VN')} bàn thật ({aug.associatedTraitName})
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px]">
                          Riot ẩn API • TB nhóm {CATEGORY_LABEL[aug.category]}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-slate-800/80 text-center">
                  <div className="bg-[#0b0e14] rounded-lg py-1.5">
                    <div className="text-[10px] text-slate-400 uppercase">Thắng (Top 1)</div>
                    <div className="text-sm font-extrabold text-amber-300">
                      {aug.winRate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-[#0b0e14] rounded-lg py-1.5">
                    <div className="text-[10px] text-slate-400 uppercase">Top 4</div>
                    <div className="text-sm font-bold text-slate-100">
                      {aug.top4Rate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-[#0b0e14] rounded-lg py-1.5">
                    <div className="text-[10px] text-slate-400 uppercase">Hạng TB</div>
                    <div className={`text-sm font-bold ${placeColor(aug.avgPlacement)}`}>
                      #{aug.avgPlacement.toFixed(2)}
                    </div>
                  </div>
                </div>

                {aug.description && (
                  <p className="text-[11px] text-slate-400 mt-2 line-clamp-2" title={aug.description}>
                    {aug.description}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Filter Bar for Augment Tier List */}
      <div className="bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm Lõi Công Nghệ theo tên, tộc/hệ hoặc mô tả..."
              className="w-full bg-[#0b0e14] border border-slate-800 focus:border-amber-500/70 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none"
            />
          </div>

          <div className="flex items-center bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
            {TIERS.map((t) => (
              <button
                key={t}
                type="button"
                data-active={tierFilter === t}
                onClick={() => setTierFilter(t)}
                className={`px-2.5 py-1 rounded-md text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer ${TIER_BTN_ACTIVE[t]}`}
              >
                {t === 'ALL' ? 'Tất cả' : `Bậc ${t}`}
              </button>
            ))}
          </div>

          <select
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value as AugmentRarity | 'ALL')}
            className="bg-[#0b0e14] border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="ALL">Mọi bậc hiếm</option>
            <option value="silver">Lõi Bạc</option>
            <option value="gold">Lõi Vàng</option>
            <option value="prismatic">Lõi Kim Cương</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AugmentCategory | 'ALL')}
            className="bg-[#0b0e14] border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="ALL">Mọi nhóm Lõi</option>
            <option value="trait">Tộc / Hệ</option>
            <option value="combat">Chiến đấu</option>
            <option value="econ">Kinh tế / XP</option>
            <option value="item">Trang bị</option>
            <option value="reroll">Reroll</option>
          </select>

          <div className="flex items-center gap-1.5 bg-[#0b0e14] border border-slate-800 rounded-lg px-2.5 py-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'avg_place' | 'win_rate' | 'top4' | 'sample')
              }
              className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
            >
              <option value="avg_place" className="bg-[#121722]">
                Bậc S → F (Hạng TB)
              </option>
              <option value="sample" className="bg-[#121722]">
                Số bàn xác minh nhiều nhất
              </option>
              <option value="win_rate" className="bg-[#121722]">
                Tỉ lệ thắng (Win%) cao nhất
              </option>
              <option value="top4" className="bg-[#121722]">
                Tỉ lệ Top 4% cao nhất
              </option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>
            Hiển thị <strong className="text-slate-100">{filtered.length}</strong> /{' '}
            {augments.length} Lõi Công Nghệ • Bấm vào Lõi để đưa lên khung so sánh 3 Lõi
          </span>
          <span className="flex items-center gap-1 text-emerald-400 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            {verifiedCount} Lõi Tộc/Hệ có mẫu bàn đấu trực tiếp từ Riot API
          </span>
        </div>
      </div>

      {/* Augment Tier Table */}
      <div className="bg-[#121722] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="grid grid-cols-[50px_1fr_118px_86px_82px_82px_92px] gap-2 px-4 py-2.5 bg-[#0d111a] border-b border-slate-800 text-[11px] font-semibold text-slate-400 uppercase">
          <div>Bậc</div>
          <div>Lõi Công Nghệ</div>
          <div className="text-right">Mẫu xác minh</div>
          <div className="text-right">Thắng %</div>
          <div className="text-right">Top 4%</div>
          <div className="text-right">Hạng TB</div>
          <div className="text-center">So sánh</div>
        </div>

        <div className="divide-y divide-slate-800/60 max-h-[620px] overflow-y-auto">
          {filtered.map((aug) => {
            const isPicked = selectedIds.includes(aug.apiName);
            const isVerified = aug.dataBasis === 'live_trait_meta';
            return (
              <div
                key={aug.apiName}
                onClick={() => toggleSelect(aug.apiName)}
                className={`grid grid-cols-[50px_1fr_118px_86px_82px_82px_92px] gap-2 px-4 py-2.5 items-center cursor-pointer transition ${
                  isPicked
                    ? 'bg-amber-500/10 hover:bg-amber-500/15'
                    : 'hover:bg-slate-800/40'
                }`}
              >
                <div>
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black ${TIER_BADGE[aug.tier]}`}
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
                      className="w-9 h-9 rounded-lg border border-slate-700 bg-slate-900 object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-slate-100 truncate">
                        {aug.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${RARITY_LABEL[aug.rarity].cls}`}
                      >
                        {RARITY_LABEL[aug.rarity].label}
                      </span>
                      {isVerified && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-medium">
                          Tộc {aug.associatedTraitName}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate" title={aug.description}>
                      {aug.description || CATEGORY_LABEL[aug.category]}
                    </div>
                  </div>
                </div>

                <div className="text-right text-xs">
                  {isVerified ? (
                    <span className="font-bold text-emerald-300">
                      {aug.sampleCount.toLocaleString('vi-VN')} bàn
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500" title="Riot Match-V1 ẩn danh sách lõi từng người chơi">
                      TB nhóm {CATEGORY_LABEL[aug.category]}
                    </span>
                  )}
                </div>

                <div className="text-right font-bold text-sm text-amber-300">
                  {aug.winRate.toFixed(1)}%
                </div>

                <div className="text-right font-semibold text-sm text-slate-200">
                  {aug.top4Rate.toFixed(1)}%
                </div>

                <div className={`text-right font-bold text-sm ${placeColor(aug.avgPlacement)}`}>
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
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-[#0b0e14] border border-slate-700 text-slate-300 hover:border-amber-400 hover:text-amber-300'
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
  );
};
