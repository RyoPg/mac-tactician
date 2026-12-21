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
  S: 'bg-[#E06C75] text-[#111317]',
  A: 'bg-[#F0A44E] text-[#111317]',
  B: 'bg-[#E3C754] text-[#111317]',
  C: 'bg-[#7DC879] text-[#111317]',
  F: 'bg-[#74849A] text-[#111317]',
};

const COST_BORDER: Record<number, string> = {
  1: 'border-[#74849A]',
  2: 'border-[#4ADE80]',
  3: 'border-[#38BDF8]',
  4: 'border-[#C084FC]',
  5: 'border-[#F0C65E]',
  7: 'border-[#F0A44E]',
};

const TIER_ORDER: Record<TierGrade, number> = { S: 0, A: 1, B: 2, C: 3, F: 4 };

const TRAIT_STYLE_TAG: Record<number, { label: string; cls: string }> = {
  1: { label: 'Đồng', cls: 'bg-[#2A221C] border-[#785335] text-[#D7A981]' },
  2: { label: 'Bạc', cls: 'bg-[#26292E] border-[#66707C] text-[#D1D5DB]' },
  3: { label: 'Độc nhất', cls: 'bg-[#2E2318] border-[#B46E2F] text-[#F0A44E]' },
  4: { label: 'Vàng', cls: 'bg-[#2D2819] border-[#B89435] text-[#F0C65E]' },
  5: { label: 'Kim Cương', cls: 'bg-[#2A2030] border-[#9B6FB0] text-[#E9D5FF]' },
  6: { label: 'Kim Cương', cls: 'bg-[#2A2030] border-[#9B6FB0] text-[#E9D5FF]' },
};

function placeColor(avg: number): string {
  if (avg <= 4.1) return 'text-[#4ADE80]';
  if (avg <= 4.35) return 'text-[#86EFAC]';
  if (avg <= 4.6) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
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
    <div className="space-y-3">
      {/* Sub-navigation & Filters */}
      <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-[#1B1D21] p-0.5 rounded border border-[#30343B] flex-wrap gap-0.5">
            {([
              { id: 'units', label: 'Tướng' },
              { id: 'items', label: 'Trang Bị' },
              { id: 'traits', label: 'Tộc / Hệ' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1 rounded-sm text-xs font-semibold transition cursor-pointer ${
                  subTab === tab.id
                    ? 'bg-[#2A2E35] text-[#F0C65E]'
                    : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-[#1B1D21] p-0.5 rounded border border-[#30343B] overflow-x-auto">
            {(['ALL', 'S', 'A', 'B', 'C', 'F'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`px-2 py-1 rounded-sm text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  tierFilter === t
                    ? t === 'ALL'
                      ? 'bg-[#2A2E35] text-[#E6E8EB]'
                      : TIER_BADGE[t]
                    : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#9AA0A8]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'avg_place' | 'picks' | 'win')}
              className="bg-transparent text-xs text-[#E6E8EB] outline-none cursor-pointer"
            >
              <option value="avg_place" className="bg-[#22252A]">
                Hạng TB (S → F)
              </option>
              <option value="win" className="bg-[#22252A]">
                Thắng % (Top 1)
              </option>
              <option value="picks" className="bg-[#22252A]">
                Số trận xuất hiện
              </option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#9AA0A8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                subTab === 'items'
                  ? 'Tìm trang bị hoặc tướng cầm...'
                  : subTab === 'traits'
                    ? 'Tìm Tộc / Hệ...'
                    : 'Tìm tướng hoặc tộc/hệ...'
              }
              className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#9AA0A8] rounded pl-8 pr-3 py-1.5 text-xs text-[#E6E8EB] placeholder:text-[#74849A] outline-none"
            />
          </div>

          {subTab === 'units' && (
            <div className="flex items-center gap-0.5 bg-[#1B1D21] p-0.5 rounded border border-[#30343B] flex-wrap">
              {[0, 1, 2, 3, 4, 5, 7].map((cost) => (
                <button
                  key={cost}
                  type="button"
                  onClick={() => setCostFilter(cost)}
                  className={`px-2 py-1 rounded-sm text-xs font-semibold tabular-nums cursor-pointer transition ${
                    costFilter === cost
                      ? 'bg-[#2A2E35] text-[#F0C65E]'
                      : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
                  }`}
                >
                  {cost === 0 ? 'Tất cả' : `${cost}v`}
                </button>
              ))}
            </div>
          )}
        </div>

        {subTab === 'items' && (catalog?.components?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1 flex-wrap pt-0.5">
            <span className="text-[11px] text-[#9AA0A8] shrink-0 mr-1">Mảnh ghép:</span>
            <button
              type="button"
              onClick={() => setComponentFilter('')}
              className={`px-2 py-0.5 rounded-sm border text-[11px] font-semibold shrink-0 cursor-pointer transition ${
                componentFilter === ''
                  ? 'bg-[#2A2E35] border-[#9AA0A8] text-[#F0C65E]'
                  : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB]'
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
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-sm border text-[11px] shrink-0 transition cursor-pointer ${
                  componentFilter === comp.apiName
                    ? 'bg-[#2A2E35] border-[#F0C65E] text-[#F0C65E] font-semibold'
                    : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB]'
                }`}
              >
                {comp.iconUrl && (
                  <img src={comp.iconUrl} alt={comp.name} className="w-3.5 h-3.5 rounded-sm" />
                )}
                <span className="max-w-[84px] truncate">{comp.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 1. UNITS TABLE */}
      {subTab === 'units' && (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
          <div className="hidden lg:grid grid-cols-[44px_1.3fr_185px_180px_72px_72px_72px] gap-2 px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[10px] font-bold text-[#9AA0A8] uppercase tracking-wider">
            <div>Bậc</div>
            <div>Tướng</div>
            <div>Theo Cấp Sao</div>
            <div>Trang Bị Tối Ưu</div>
            <div className="text-right">Top 4%</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-[#30343B] max-h-[650px] overflow-y-auto">
            {filteredUnits.map((u) => (
              <div
                key={u.apiName}
                className="grid grid-cols-1 lg:grid-cols-[44px_1.3fr_185px_180px_72px_72px_72px] gap-2 px-3 py-2 items-center hover:bg-[#2A2E35] transition-colors"
              >
                <div>
                  <span
                    className={`w-6 h-6 rounded-sm flex items-center justify-center text-xs font-extrabold ${TIER_BADGE[u.tier]}`}
                  >
                    {u.tier}
                  </span>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded border-2 overflow-hidden bg-[#18191D] shrink-0 ${
                      COST_BORDER[u.cost] || COST_BORDER[1]
                    }`}
                  >
                    {u.iconUrl && (
                      <img src={u.iconUrl} alt={u.name} className="w-full h-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-xs text-[#E6E8EB] truncate">{u.name}</span>
                      <span className="px-1 py-0 rounded-sm bg-[#1B1D21] border border-[#30343B] text-[10px] text-[#F0C65E] tabular-nums">
                        {u.cost}v
                      </span>
                    </div>
                    <div className="text-[10px] text-[#9AA0A8] truncate tabular-nums">
                      Chọn {u.pickRate}% · 3★ {u.threeStarRate}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-wrap tabular-nums">
                  {u.starBreakdown.map((sb) => (
                    <div
                      key={sb.star}
                      title={`${sb.star}★: ${sb.sampleCount} bàn • Thắng ${sb.winRate}% • Top 4 ${sb.top4Rate}%`}
                      className="px-1.5 py-0.5 rounded-sm bg-[#1B1D21] border border-[#30343B] text-[10px]"
                    >
                      <span className="text-[#F0C65E] font-semibold">{sb.star}★</span>{' '}
                      <span className={`font-semibold ${placeColor(sb.avgPlacement)}`}>
                        #{sb.avgPlacement}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-1 tabular-nums">
                  {u.bestItems.slice(0, 3).map((it) => (
                    <div
                      key={it.apiName}
                      title={`${it.name} (${it.sampleCount} bàn) — Hạng TB #${it.avgPlacement} (${
                        it.delta <= 0 ? it.delta : `+${it.delta}`
                      })`}
                      className="flex flex-col items-center bg-[#1B1D21] border border-[#30343B] rounded-sm px-1 py-0.5"
                    >
                      {it.iconUrl && (
                        <img src={it.iconUrl} alt={it.name} className="w-5 h-5 rounded-sm" />
                      )}
                      <span
                        className={`text-[9px] font-bold mt-0.5 ${
                          it.delta <= 0 ? 'text-[#4ADE80]' : 'text-[#E06C75]'
                        }`}
                      >
                        {it.delta <= 0 ? it.delta.toFixed(2) : `+${it.delta.toFixed(2)}`}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="text-right font-semibold text-xs text-[#4ADE80] tabular-nums">
                  {u.top4Rate.toFixed(1)}%
                </div>

                <div className="text-right font-semibold text-xs text-[#F0C65E] tabular-nums">
                  {u.winRate.toFixed(1)}%
                </div>

                <div className={`text-right font-bold text-xs tabular-nums ${placeColor(u.avgPlacement)}`}>
                  #{u.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. ITEMS TABLE */}
      {subTab === 'items' && (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
          <div className="hidden md:grid grid-cols-[44px_1.3fr_100px_1.3fr_72px_72px_72px] gap-2 px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[10px] font-bold text-[#9AA0A8] uppercase tracking-wider">
            <div>Bậc</div>
            <div>Trang Bị</div>
            <div>Công Thức</div>
            <div>Tướng Phù Hợp</div>
            <div className="text-right">Top 4%</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-[#30343B] max-h-[650px] overflow-y-auto">
            {filteredItems.map((row) => (
              <div
                key={row.apiName}
                className="grid grid-cols-1 md:grid-cols-[44px_1.3fr_100px_1.3fr_72px_72px_72px] gap-2 px-3 py-2 items-center hover:bg-[#2A2E35] transition-colors"
              >
                <div>
                  <span
                    className={`w-6 h-6 rounded-sm flex items-center justify-center text-xs font-extrabold ${TIER_BADGE[row.tier]}`}
                  >
                    {row.tier}
                  </span>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  {row.iconUrl ? (
                    <img
                      src={row.iconUrl}
                      alt={row.name}
                      loading="lazy"
                      className="w-7 h-7 rounded-sm border border-[#30343B] bg-[#18191D] shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-sm bg-[#1B1D21] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-xs text-[#E6E8EB] truncate">{row.name}</div>
                    <div className="text-[10px] text-[#9AA0A8] tabular-nums">
                      Chọn {row.pickRate}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {row.composition.length === 2 ? (
                    row.composition.map((cid, idx) => {
                      const cMeta = componentById.get(cid);
                      return (
                        <React.Fragment key={`${cid}_${idx}`}>
                          {idx === 1 && <span className="text-[#9AA0A8] text-[10px]">+</span>}
                          <div
                            title={cMeta?.name || cid}
                            className="bg-[#1B1D21] border border-[#30343B] rounded-sm p-0.5"
                          >
                            {cMeta?.iconUrl && (
                              <img src={cMeta.iconUrl} alt={cMeta.name} className="w-4 h-4 rounded-sm" />
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <span className="text-[10px] text-[#74849A]">Đặc biệt</span>
                  )}
                </div>

                <div className="flex items-center gap-1 flex-wrap tabular-nums">
                  {row.bestHolders.map((h) => {
                    const d = typeof h.delta === 'number' ? h.delta : null;
                    return (
                      <div
                        key={h.apiName}
                        title={`${h.name}: #${h.avgPlacement}${
                          d !== null ? ` (${d <= 0 ? d.toFixed(2) : `+${d.toFixed(2)}`} Δ)` : ''
                        }`}
                        className="flex items-center gap-1 bg-[#1B1D21] border border-[#30343B] rounded-sm pr-1.5 overflow-hidden"
                      >
                        {h.iconUrl && (
                          <img src={h.iconUrl} alt={h.name} className="w-5 h-5 object-cover" />
                        )}
                        <span className="text-[10px] text-[#E6E8EB]">{h.name}</span>
                        {d !== null ? (
                          <span
                            className={`text-[10px] font-bold ${
                              d <= 0 ? 'text-[#4ADE80]' : 'text-[#E06C75]'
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

                <div className="text-right text-xs font-semibold text-[#4ADE80] tabular-nums">
                  {row.top4Rate.toFixed(1)}%
                </div>

                <div className="text-right text-xs font-semibold text-[#F0C65E] tabular-nums">
                  {row.winRate.toFixed(1)}%
                </div>

                <div className={`text-right text-xs font-bold tabular-nums ${placeColor(row.avgPlacement)}`}>
                  #{row.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. TRAITS TABLE */}
      {subTab === 'traits' && (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden overflow-x-auto">
          <div className="min-w-[620px]">
            <div className="grid grid-cols-[44px_1fr_100px_90px_80px_80px_80px] gap-2 px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[10px] font-bold text-[#9AA0A8] uppercase tracking-wider">
              <div>Bậc</div>
              <div>Mốc Tộc / Hệ</div>
              <div>Bậc Mốc</div>
              <div className="text-right">Chọn %</div>
              <div className="text-right">Top 4%</div>
              <div className="text-right">Thắng %</div>
              <div className="text-right">Hạng TB</div>
            </div>

            <div className="divide-y divide-[#30343B] max-h-[650px] overflow-y-auto">
              {filteredTraits.map((tr) => {
                const stTag = TRAIT_STYLE_TAG[tr.style] || TRAIT_STYLE_TAG[1];
                return (
                  <div
                    key={`${tr.apiName}_${tr.style}`}
                    className="grid grid-cols-[44px_1fr_100px_90px_80px_80px_80px] gap-2 px-3 py-2 items-center hover:bg-[#2A2E35] transition-colors"
                  >
                    <div>
                      <span
                        className={`w-6 h-6 rounded-sm flex items-center justify-center text-xs font-extrabold ${TIER_BADGE[tr.tier]}`}
                      >
                        {tr.tier}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 min-w-0">
                      {tr.iconUrl && (
                        <div className="w-6 h-6 rounded-sm bg-[#1B1D21] border border-[#30343B] flex items-center justify-center shrink-0">
                          <img
                            src={tr.iconUrl}
                            alt={tr.name}
                            className={`w-4 h-4 ${
                              tr.iconUrl.includes('communitydragon')
                                ? 'invert brightness-200'
                                : 'brightness-110'
                            }`}
                          />
                        </div>
                      )}
                      <span className="font-semibold text-xs text-[#E6E8EB] truncate">
                        {tr.apiName === 'DA_KDA19'
                          ? `${tr.name} (${stTag.label})`
                          : `${tr.numUnits} ${tr.name}`}
                      </span>
                    </div>

                    <div>
                      <span
                        className={`px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold ${stTag.cls}`}
                      >
                        {stTag.label}
                      </span>
                    </div>

                    <div className="text-right text-xs text-[#9AA0A8] tabular-nums">
                      {tr.pickRate}%
                    </div>

                    <div className="text-right text-xs font-semibold text-[#4ADE80] tabular-nums">
                      {tr.top4Rate.toFixed(1)}%
                    </div>

                    <div className="text-right text-xs font-semibold text-[#F0C65E] tabular-nums">
                      {tr.winRate.toFixed(1)}%
                    </div>

                    <div className={`text-right text-xs font-bold tabular-nums ${placeColor(tr.avgPlacement)}`}>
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
