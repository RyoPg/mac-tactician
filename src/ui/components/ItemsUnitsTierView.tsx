import React, { useMemo, useState } from 'react';
import {
  ItemMeta,
  MetaSnapshot,
  TierGrade,
} from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { Search, ArrowUpDown } from 'lucide-react';

interface Props {
  snapshot: MetaSnapshot | null;
  catalog: CatalogResponse | null;
}

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-[#F5B942] to-[#D99B26] text-[#0B0F17] shadow-sm shadow-[#F5B942]/20',
  A: 'bg-indigo-500/90 text-white shadow-sm shadow-indigo-500/20',
  B: 'bg-[#38BDF8]/90 text-[#0B0F17]',
  C: 'bg-slate-700/90 text-slate-100',
  F: 'bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/35',
};

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-500/80',
  2: 'border-[#34D399]/90',
  3: 'border-[#38BDF8]/90',
  4: 'border-fuchsia-400/90',
  5: 'border-[#F5B942]',
  7: 'border-cyan-300',
};

const TIER_ORDER: Record<TierGrade, number> = { S: 0, A: 1, B: 2, C: 3, F: 4 };

const TRAIT_STYLE_TAG: Record<number, { label: string; cls: string }> = {
  1: { label: 'Đồng', cls: 'bg-amber-950/60 border-amber-700/50 text-amber-200' },
  2: { label: 'Bạc', cls: 'bg-slate-700/60 border-slate-500/45 text-slate-100' },
  3: { label: 'Độc nhất', cls: 'bg-orange-500/15 border-orange-400/50 text-orange-200' },
  4: { label: 'Vàng', cls: 'bg-[#F5B942]/15 border-[#F5B942]/50 text-[#F5B942]' },
  5: { label: 'Kim Cương', cls: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200' },
  6: { label: 'Kim Cương', cls: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200' },
};

function placeColor(avg: number): string {
  if (avg <= 4.1) return 'text-[#34D399]';
  if (avg <= 4.35) return 'text-teal-300';
  if (avg <= 4.6) return 'text-[#F5B942]';
  return 'text-[#FB7185]';
}

export const ItemsUnitsTierView: React.FC<Props> = ({ snapshot, catalog }) => {
  const [subTab, setSubTab] = useState<'units' | 'items' | 'traits'>('units');
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<TierGrade | 'ALL'>('ALL');
  const [componentFilter, setComponentFilter] = useState<string>('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [sortBy, setSortBy] = useState<'avg_place' | 'picks' | 'win'>('avg_place');

  const componentById = useMemo(() => {
    const map = new Map<string, ItemMeta>();
    for (const c of catalog?.components || []) map.set(c.apiName, c);
    for (const it of catalog?.items || []) {
      if (!map.has(it.apiName)) map.set(it.apiName, it);
    }
    return map;
  }, [catalog]);

  const unitStats = snapshot?.unitStats || [];
  const itemStats = snapshot?.itemStats || [];
  const traitStats = snapshot?.traitStats || [];

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = unitStats.filter((u) => {
      if (tierFilter !== 'ALL' && u.tier !== tierFilter) return false;
      if (costFilter > 0 && u.cost !== costFilter) return false;
      if (q) {
        const hit =
          u.name.toLowerCase().includes(q) ||
          u.traits.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'picks') return b.sampleCount - a.sampleCount;
      if (sortBy === 'win') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      return TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.avgPlacement - b.avgPlacement;
    });
    return list;
  }, [unitStats, search, tierFilter, costFilter, sortBy]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = itemStats.filter((r) => {
      if (tierFilter !== 'ALL' && r.tier !== tierFilter) return false;
      if (componentFilter && !r.composition.includes(componentFilter)) return false;
      if (q) {
        const hitName = r.name.toLowerCase().includes(q);
        const hitHolder = r.bestHolders.some((h) => h.name.toLowerCase().includes(q));
        if (!hitName && !hitHolder) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'picks') return b.sampleCount - a.sampleCount;
      if (sortBy === 'win') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      return TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.avgPlacement - b.avgPlacement;
    });
    return list;
  }, [itemStats, search, tierFilter, componentFilter, sortBy]);

  const filteredTraits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = traitStats.filter((t) => {
      if (tierFilter !== 'ALL' && t.tier !== tierFilter) return false;
      if (q && !t.name.toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'picks') return b.sampleCount - a.sampleCount;
      if (sortBy === 'win') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      return TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.avgPlacement - b.avgPlacement;
    });
    return list;
  }, [traitStats, search, tierFilter, sortBy]);

  return (
    <div className="space-y-4">
      {/* Sub-navigation & Filters */}
      <div className="obsidian-card rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] flex-wrap gap-0.5">
            <button
              type="button"
              onClick={() => setSubTab('units')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                subTab === 'units'
                  ? 'bg-[#F5B942] text-[#0B0F17]'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Tướng
            </button>
            <button
              type="button"
              onClick={() => setSubTab('items')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                subTab === 'items'
                  ? 'bg-[#F5B942] text-[#0B0F17]'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Trang Bị
            </button>
            <button
              type="button"
              onClick={() => setSubTab('traits')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                subTab === 'traits'
                  ? 'bg-[#F5B942] text-[#0B0F17]'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Tộc / Hệ
            </button>
          </div>

          <div className="flex items-center gap-0.5 bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] overflow-x-auto">
            {(['ALL', 'S', 'A', 'B', 'C', 'F'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  tierFilter === t
                    ? 'bg-[#1F293B] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : `Bậc ${t}`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2.5 py-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#F5B942]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'avg_place' | 'picks' | 'win')}
              className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
            >
              <option value="avg_place" className="bg-[#131926]">
                Hạng TB tốt nhất (S → F)
              </option>
              <option value="win" className="bg-[#131926]">
                Tỉ lệ Thắng (Top 1%) cao nhất
              </option>
              <option value="picks" className="bg-[#131926]">
                Số bàn xuất hiện nhiều nhất
              </option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                subTab === 'items'
                  ? 'Tìm tên trang bị hoặc tướng cầm đồ...'
                  : subTab === 'traits'
                    ? 'Tìm tên Tộc / Hệ (K/DA, Vệ Sĩ, Pentakill...)...'
                    : 'Tìm tên tướng hoặc tộc/hệ...'
              }
              className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition"
            />
          </div>

          {subTab === 'units' && (
            <div className="flex items-center gap-1 bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] flex-wrap">
              {[0, 1, 2, 3, 4, 5, 7].map((cost) => (
                <button
                  key={cost}
                  type="button"
                  onClick={() => setCostFilter(cost)}
                  className={`px-2.5 py-1 rounded text-xs font-semibold tabular-nums cursor-pointer transition ${
                    costFilter === cost
                      ? 'bg-[#F5B942] text-[#0B0F17]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cost === 0 ? 'Mọi giá' : `${cost} vàng`}
                </button>
              ))}
            </div>
          )}
        </div>

        {subTab === 'items' && (catalog?.components?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            <span className="text-[11px] text-slate-400 shrink-0 mr-1">Ghép từ mảnh:</span>
            <button
              type="button"
              onClick={() => setComponentFilter('')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition ${
                componentFilter === ''
                  ? 'bg-[#F5B942] text-[#0B0F17]'
                  : 'bg-[#0B0F17] border border-[#1F293B] text-slate-300'
              }`}
            >
              Tất cả
            </button>
            {(catalog?.components || []).slice(0, 12).map((comp) => (
              <button
                key={comp.apiName}
                type="button"
                onClick={() =>
                  setComponentFilter((prev) => (prev === comp.apiName ? '' : comp.apiName))
                }
                title={comp.name}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] shrink-0 transition cursor-pointer ${
                  componentFilter === comp.apiName
                    ? 'bg-[#F5B942]/15 border-[#F5B942]/60 text-[#F5B942] font-semibold'
                    : 'bg-[#0B0F17] border-[#1F293B] text-slate-300 hover:border-slate-600'
                }`}
              >
                {comp.iconUrl && (
                  <img src={comp.iconUrl} alt={comp.name} className="w-4 h-4 rounded" />
                )}
                <span className="max-w-[90px] truncate">{comp.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 1. VERIFIED UNITS TABLE (with 1* / 2* / 3* Avg Placement & Item Delta!) */}
      {subTab === 'units' && (
        <div className="obsidian-card rounded-xl overflow-hidden">
          <div className="hidden lg:grid grid-cols-[50px_1.3fr_195px_190px_80px_80px_80px] gap-2 px-4 py-3 bg-[#0E131D] border-b border-[#1F293B] text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
            <div>Bậc</div>
            <div>Tướng</div>
            <div>Theo Cấp Sao</div>
            <div>Trang bị tối ưu</div>
            <div className="text-right">Top 4%</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-[#1F293B]/70 max-h-[650px] overflow-y-auto">
            {filteredUnits.map((u) => (
              <div
                key={u.apiName}
                className="grid grid-cols-1 lg:grid-cols-[50px_1.3fr_195px_190px_80px_80px_80px] gap-2.5 px-4 py-2.5 items-center hover:bg-[#192132]/70 transition"
              >
                <div>
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-extrabold ${TIER_BADGE[u.tier]}`}
                  >
                    {u.tier}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-lg border-2 overflow-hidden bg-slate-900 shrink-0 ${
                      COST_BORDER[u.cost] || COST_BORDER[1]
                    }`}
                  >
                    {u.iconUrl && (
                      <img src={u.iconUrl} alt={u.name} className="w-full h-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-sm text-slate-100 truncate">{u.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#0B0F17] border border-[#1F293B] text-[10px] text-[#F5B942] tabular-nums">
                        {u.cost} vàng
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate tabular-nums">
                      Tỉ lệ chọn {u.pickRate}% • 3★: {u.threeStarRate}%
                    </div>
                  </div>
                </div>

                {/* 1* / 2* / 3* verified breakdown */}
                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                  {u.starBreakdown.map((sb) => (
                    <div
                      key={sb.star}
                      title={`${sb.star}★: ${sb.sampleCount} bàn • Thắng ${sb.winRate}% • Top 4 ${sb.top4Rate}%`}
                      className="px-2 py-1 rounded-md bg-[#0B0F17] border border-[#1F293B] text-[11px]"
                    >
                      <span className="text-[#F5B942] font-semibold">{sb.star}★</span>{' '}
                      <span className={`font-semibold ${placeColor(sb.avgPlacement)}`}>
                        #{sb.avgPlacement}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Best items with exact Item Delta */}
                <div className="flex items-center gap-1.5 tabular-nums">
                  {u.bestItems.slice(0, 3).map((it) => (
                    <div
                      key={it.apiName}
                      title={`${it.name} (${it.sampleCount} bàn) — Hạng TB #${it.avgPlacement} (${
                        it.delta <= 0 ? it.delta : `+${it.delta}`
                      } so với trung bình tướng)`}
                      className="flex flex-col items-center bg-[#0B0F17] border border-[#1F293B] rounded-md px-1.5 py-1"
                    >
                      {it.iconUrl && (
                        <img src={it.iconUrl} alt={it.name} className="w-6 h-6 rounded" />
                      )}
                      <span
                        className={`text-[9px] font-bold mt-0.5 ${
                          it.delta <= 0 ? 'text-[#34D399]' : 'text-[#FB7185]'
                        }`}
                      >
                        {it.delta <= 0 ? it.delta.toFixed(2) : `+${it.delta.toFixed(2)}`}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="text-right font-semibold text-sm text-[#34D399] tabular-nums">
                  {u.top4Rate.toFixed(1)}%
                </div>

                <div className="text-right font-semibold text-sm text-[#F5B942] tabular-nums">
                  {u.winRate.toFixed(1)}%
                </div>

                <div className={`text-right font-bold text-sm tabular-nums ${placeColor(u.avgPlacement)}`}>
                  #{u.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. VERIFIED ITEMS TABLE */}
      {subTab === 'items' && (
        <div className="obsidian-card rounded-xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[54px_1.3fr_120px_1.3fr_82px_82px_82px] gap-2 px-4 py-3 bg-[#0E131D] border-b border-[#1F293B] text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
            <div>Bậc</div>
            <div>Trang bị</div>
            <div>Công thức</div>
            <div>Tướng phù hợp</div>
            <div className="text-right">Top 4%</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-[#1F293B]/70 max-h-[650px] overflow-y-auto">
            {filteredItems.map((row) => (
              <div
                key={row.apiName}
                className="grid grid-cols-1 md:grid-cols-[54px_1.3fr_120px_1.3fr_82px_82px_82px] gap-2.5 px-4 py-2.5 items-center hover:bg-[#192132]/70 transition"
              >
                <div>
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-extrabold ${TIER_BADGE[row.tier]}`}
                  >
                    {row.tier}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 min-w-0">
                  {row.iconUrl ? (
                    <img
                      src={row.iconUrl}
                      alt={row.name}
                      loading="lazy"
                      className="w-9 h-9 rounded-lg border border-[#1F293B] bg-slate-900 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-100 truncate">{row.name}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      Tỉ lệ chọn {row.pickRate}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {row.composition.length === 2 ? (
                    row.composition.map((cid, idx) => {
                      const cMeta = componentById.get(cid);
                      return (
                        <React.Fragment key={`${cid}_${idx}`}>
                          {idx === 1 && <span className="text-slate-500 text-xs">+</span>}
                          <div
                            title={cMeta?.name || cid}
                            className="bg-[#0B0F17] border border-[#1F293B] rounded p-1"
                          >
                            {cMeta?.iconUrl && (
                              <img src={cMeta.iconUrl} alt={cMeta.name} className="w-5 h-5 rounded" />
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <span className="text-[11px] text-slate-500">Ấn / Đặc biệt</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                  {row.bestHolders.map((h) => {
                    const d = typeof h.delta === 'number' ? h.delta : null;
                    return (
                      <div
                        key={h.apiName}
                        title={`${h.name}: Hạng TB #${h.avgPlacement}${
                          d !== null ? ` (${d <= 0 ? d.toFixed(2) : `+${d.toFixed(2)}`} Δ)` : ''
                        }`}
                        className="flex items-center gap-1 bg-[#0B0F17] border border-[#1F293B] rounded-md pr-2 overflow-hidden"
                      >
                        {h.iconUrl && (
                          <img src={h.iconUrl} alt={h.name} className="w-6 h-6 object-cover" />
                        )}
                        <span className="text-[11px] text-slate-200">{h.name}</span>
                        {d !== null ? (
                          <span
                            className={`text-[10px] font-bold ${
                              d <= 0 ? 'text-[#34D399]' : 'text-[#FB7185]'
                            }`}
                          >
                            {d <= 0 ? d.toFixed(2) : `+${d.toFixed(2)}`}
                          </span>
                        ) : (
                          <span className={`text-[10px] font-bold ${placeColor(h.avgPlacement)}`}>
                            #{h.avgPlacement}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="text-right text-sm font-semibold text-[#34D399] tabular-nums">
                  {row.top4Rate.toFixed(1)}%
                </div>

                <div className="text-right text-sm font-semibold text-[#F5B942] tabular-nums">
                  {row.winRate.toFixed(1)}%
                </div>

                <div className={`text-right text-sm font-bold tabular-nums ${placeColor(row.avgPlacement)}`}>
                  #{row.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. VERIFIED TRAITS BREAKPOINT TABLE (like metatft.com/traits) */}
      {subTab === 'traits' && (
        <div className="obsidian-card rounded-xl overflow-hidden overflow-x-auto">
          <div className="min-w-[660px]">
            <div className="grid grid-cols-[54px_1fr_110px_100px_90px_90px_90px] gap-2 px-4 py-3 bg-[#0E131D] border-b border-[#1F293B] text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
              <div>Bậc</div>
              <div>Mốc Tộc / Hệ</div>
              <div>Bậc Mốc</div>
              <div className="text-right">Tỉ lệ chọn</div>
              <div className="text-right">Top 4%</div>
              <div className="text-right">Thắng %</div>
              <div className="text-right">Hạng TB</div>
            </div>

            <div className="divide-y divide-[#1F293B]/70 max-h-[650px] overflow-y-auto">
              {filteredTraits.map((tr) => {
                const stTag = TRAIT_STYLE_TAG[tr.style] || TRAIT_STYLE_TAG[1];
                return (
                  <div
                    key={`${tr.apiName}_${tr.style}`}
                    className="grid grid-cols-[54px_1fr_110px_100px_90px_90px_90px] gap-2 px-4 py-2.5 items-center hover:bg-[#192132]/70 transition"
                  >
                    <div>
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-extrabold ${TIER_BADGE[tr.tier]}`}
                      >
                        {tr.tier}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 min-w-0">
                      {tr.iconUrl && (
                        <div className="w-7 h-7 rounded-md bg-[#0B0F17] border border-[#1F293B] flex items-center justify-center shrink-0">
                          <img
                            src={tr.iconUrl}
                            alt={tr.name}
                            className={`w-4.5 h-4.5 opacity-95 ${
                              tr.iconUrl.includes('communitydragon')
                                ? 'invert brightness-200'
                                : 'brightness-110'
                            }`}
                          />
                        </div>
                      )}
                      <span className="font-semibold text-sm text-slate-100 truncate">
                        {tr.apiName === 'DA_KDA19'
                          ? `${tr.name} (${stTag.label})`
                          : `${tr.numUnits} ${tr.name}`}
                      </span>
                    </div>

                    <div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${stTag.cls}`}
                      >
                        {stTag.label}
                      </span>
                    </div>

                    <div className="text-right text-xs text-slate-300 font-medium tabular-nums">
                      {tr.pickRate}%
                    </div>

                    <div className="text-right text-sm font-semibold text-[#34D399] tabular-nums">
                      {tr.top4Rate.toFixed(1)}%
                    </div>

                    <div className="text-right text-sm font-semibold text-[#F5B942] tabular-nums">
                      {tr.winRate.toFixed(1)}%
                    </div>

                    <div className={`text-right text-sm font-bold tabular-nums ${placeColor(tr.avgPlacement)}`}>
                      #{tr.avgPlacement.toFixed(2)}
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
