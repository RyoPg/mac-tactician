import React, { useMemo, useState } from 'react';
import { ItemMeta, MetaComp, TierGrade } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { Search, Swords, Shield, ArrowUpDown } from 'lucide-react';

interface Props {
  comps: MetaComp[];
  catalog: CatalogResponse | null;
}

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-gradient-to-br from-rose-500 to-amber-400 text-slate-950 shadow-md shadow-rose-500/20',
  A: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white',
  B: 'bg-gradient-to-br from-sky-400 to-blue-600 text-slate-950',
  C: 'bg-slate-700 text-slate-100',
  F: 'bg-red-950/90 text-red-400 border border-red-700/70',
};

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-500',
  2: 'border-emerald-500',
  3: 'border-sky-400',
  4: 'border-fuchsia-500',
  5: 'border-amber-400',
};

function placeColor(avg: number): string {
  if (avg <= 4.1) return 'text-emerald-400';
  if (avg <= 4.35) return 'text-teal-300';
  if (avg <= 4.6) return 'text-amber-300';
  return 'text-rose-400';
}

function assignPercentileTiers<T extends { avgPlacement: number; tier: TierGrade }>(rows: T[]) {
  rows.sort((a, b) => a.avgPlacement - b.avgPlacement);
  const total = Math.max(1, rows.length);
  for (let i = 0; i < rows.length; i++) {
    const pct = i / total;
    const avg = rows[i].avgPlacement;
    if (avg <= 4.02 || pct < 0.16) rows[i].tier = 'S';
    else if (avg <= 4.28 || pct < 0.42) rows[i].tier = 'A';
    else if (avg <= 4.52 || pct < 0.70) rows[i].tier = 'B';
    else if (avg <= 4.78 || pct < 0.88) rows[i].tier = 'C';
    else rows[i].tier = 'F';
  }
}

export const ItemsUnitsTierView: React.FC<Props> = ({ comps, catalog }) => {
  const [subTab, setSubTab] = useState<'items' | 'units'>('items');
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<TierGrade | 'ALL'>('ALL');
  const [componentFilter, setComponentFilter] = useState<string>('');
  const [costFilter, setCostFilter] = useState<number | 0>(0);
  const [sortBy, setSortBy] = useState<'avg_place' | 'picks' | 'win'>('avg_place');

  const componentById = useMemo(() => {
    const map = new Map<string, ItemMeta>();
    for (const c of catalog?.components || []) map.set(c.apiName, c);
    for (const it of catalog?.items || []) {
      if (!map.has(it.apiName)) map.set(it.apiName, it);
    }
    return map;
  }, [catalog]);

  const catalogItemById = useMemo(() => {
    const map = new Map<string, ItemMeta>();
    for (const it of catalog?.items || []) map.set(it.apiName, it);
    return map;
  }, [catalog]);

  // Aggregate real live Item stats across MetaComps
  const itemRows = useMemo(() => {
    const agg = new Map<
      string,
      {
        apiName: string;
        name: string;
        iconUrl: string;
        totalCount: number;
        placeSum: number;
        winWeightedSum: number;
        holders: Map<string, { name: string; iconUrl: string; cost: number; count: number }>;
      }
    >();

    for (const comp of comps) {
      for (const u of comp.units) {
        for (const it of [...u.bisItems, ...u.altItems]) {
          const cur = agg.get(it.apiName) || {
            apiName: it.apiName,
            name: it.name,
            iconUrl: it.iconUrl,
            totalCount: 0,
            placeSum: 0,
            winWeightedSum: 0,
            holders: new Map(),
          };
          const c = Math.max(1, it.count);
          cur.totalCount += c;
          cur.placeSum += it.avgPlacement * c;
          cur.winWeightedSum += comp.winRate * c;
          const prevHolder = cur.holders.get(u.apiName) || {
            name: u.name,
            iconUrl: u.iconUrl,
            cost: u.cost,
            count: 0,
          };
          prevHolder.count += c;
          cur.holders.set(u.apiName, prevHolder);
          agg.set(it.apiName, cur);
        }
      }
    }

    // Also include craftable catalog items even if low sample so recipe lookup is 100% complete
    for (const catIt of catalog?.items || []) {
      if (!agg.has(catIt.apiName) && catIt.composition?.length === 2) {
        agg.set(catIt.apiName, {
          apiName: catIt.apiName,
          name: catIt.name,
          iconUrl: catIt.iconUrl,
          totalCount: 0,
          placeSum: 4.55,
          winWeightedSum: 11.5,
          holders: new Map(),
        });
      }
    }

    const rows = [...agg.values()].map((r) => {
      const catMeta = catalogItemById.get(r.apiName);
      const denom = Math.max(1, r.totalCount);
      const avgPlacement = Number(
        (r.totalCount > 0 ? r.placeSum / denom : 4.55).toFixed(2)
      );
      const winRate = Number(
        (r.totalCount > 0 ? r.winWeightedSum / denom : 11.5).toFixed(1)
      );
      const topHolders = [...r.holders.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);

      return {
        apiName: r.apiName,
        name: catMeta?.name || r.name,
        iconUrl: catMeta?.iconUrl || r.iconUrl,
        composition: catMeta?.composition || [],
        tier: 'B' as TierGrade,
        avgPlacement,
        winRate,
        totalCount: r.totalCount,
        topHolders,
      };
    });

    assignPercentileTiers(rows);
    return rows;
  }, [comps, catalog, catalogItemById]);

  // Aggregate real live Champion stats across MetaComps
  const unitRows = useMemo(() => {
    const agg = new Map<
      string,
      {
        apiName: string;
        name: string;
        cost: number;
        iconUrl: string;
        traits: string[];
        boards: number;
        placeWeighted: number;
        winWeighted: number;
        threeStarMax: number;
        isCarryAny: boolean;
        isTankAny: boolean;
        items: Map<string, { apiName: string; name: string; iconUrl: string; weight: number }>;
        compNames: string[];
      }
    >();

    for (const comp of comps) {
      for (const u of comp.units) {
        const boards = Math.max(1, Math.round(comp.sampleCount * u.frequency));
        const cur = agg.get(u.apiName) || {
          apiName: u.apiName,
          name: u.name,
          cost: u.cost,
          iconUrl: u.iconUrl,
          traits: u.traits,
          boards: 0,
          placeWeighted: 0,
          winWeighted: 0,
          threeStarMax: 0,
          isCarryAny: false,
          isTankAny: false,
          items: new Map(),
          compNames: [],
        };
        cur.boards += boards;
        cur.placeWeighted += comp.avgPlacement * boards;
        cur.winWeighted += comp.winRate * boards;
        cur.threeStarMax = Math.max(cur.threeStarMax, u.threeStarRate);
        if (u.isCarry) cur.isCarryAny = true;
        if (u.isMainTank) cur.isTankAny = true;
        if (cur.compNames.length < 2 && !cur.compNames.includes(comp.name)) {
          cur.compNames.push(comp.name);
        }
        for (const it of u.bisItems) {
          const prevIt = cur.items.get(it.apiName) || {
            apiName: it.apiName,
            name: it.name,
            iconUrl: it.iconUrl,
            weight: 0,
          };
          prevIt.weight += it.count;
          cur.items.set(it.apiName, prevIt);
        }
        agg.set(u.apiName, cur);
      }
    }

    const rows = [...agg.values()].map((u) => {
      const denom = Math.max(1, u.boards);
      return {
        apiName: u.apiName,
        name: u.name,
        cost: u.cost,
        iconUrl: u.iconUrl,
        traits: u.traits,
        tier: 'B' as TierGrade,
        avgPlacement: Number((u.placeWeighted / denom).toFixed(2)),
        winRate: Number((u.winWeighted / denom).toFixed(1)),
        threeStarPct: Math.round(u.threeStarMax * 100),
        boards: u.boards,
        isCarryAny: u.isCarryAny,
        isTankAny: u.isTankAny,
        bisItems: [...u.items.values()].sort((a, b) => b.weight - a.weight).slice(0, 3),
        compNames: u.compNames,
      };
    });

    assignPercentileTiers(rows);
    return rows;
  }, [comps]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = itemRows.filter((r) => {
      if (tierFilter !== 'ALL' && r.tier !== tierFilter) return false;
      if (componentFilter && !r.composition.includes(componentFilter)) return false;
      if (q) {
        const hitName = r.name.toLowerCase().includes(q);
        const hitHolder = r.topHolders.some((h) => h.name.toLowerCase().includes(q));
        if (!hitName && !hitHolder) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'picks') return b.totalCount - a.totalCount || a.avgPlacement - b.avgPlacement;
      if (sortBy === 'win') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      return a.avgPlacement - b.avgPlacement || b.totalCount - a.totalCount;
    });
    return list;
  }, [itemRows, search, tierFilter, componentFilter, sortBy]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = unitRows.filter((u) => {
      if (tierFilter !== 'ALL' && u.tier !== tierFilter) return false;
      if (costFilter > 0 && u.cost !== costFilter) return false;
      if (q) {
        const hit =
          u.name.toLowerCase().includes(q) ||
          u.traits.some((t) => t.toLowerCase().includes(q)) ||
          u.compNames.some((cn) => cn.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'picks') return b.boards - a.boards || a.avgPlacement - b.avgPlacement;
      if (sortBy === 'win') return b.winRate - a.winRate || a.avgPlacement - b.avgPlacement;
      return a.avgPlacement - b.avgPlacement || b.boards - a.boards;
    });
    return list;
  }, [unitRows, search, tierFilter, costFilter, sortBy]);

  return (
    <div className="space-y-4">
      {/* Sub-navigation & Filters */}
      <div className="bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setSubTab('items')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                subTab === 'items'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Trang Bị & Công Thức Ghép ({itemRows.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('units')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                subTab === 'units'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Tướng Chủ Lực ({unitRows.length})
            </button>
          </div>

          {/* Tier Filter */}
          <div className="flex items-center bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
            {(['ALL', 'S', 'A', 'B', 'C', 'F'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                  tierFilter === t
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : `Bậc ${t}`}
              </button>
            ))}
          </div>

          {/* Sort */}
          <div className="flex items-center gap-1.5 bg-[#0b0e14] border border-slate-800 rounded-lg px-2.5 py-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'avg_place' | 'picks' | 'win')}
              className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
            >
              <option value="avg_place" className="bg-[#121722]">
                Bậc S → F (Hạng TB tốt nhất)
              </option>
              <option value="win" className="bg-[#121722]">
                Tỉ lệ thắng (Win%) cao nhất
              </option>
              <option value="picks" className="bg-[#121722]">
                Độ phổ biến cao nhất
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
                  : 'Tìm tên tướng, tộc/hệ hoặc đội hình...'
              }
              className="w-full bg-[#0b0e14] border border-slate-800 focus:border-amber-500/70 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none"
            />
          </div>

          {subTab === 'units' && (
            <div className="flex items-center gap-1 bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
              {[0, 1, 2, 3, 4, 5].map((cost) => (
                <button
                  key={cost}
                  type="button"
                  onClick={() => setCostFilter(cost)}
                  className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    costFilter === cost
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cost === 0 ? 'Mọi giá' : `${cost}★ vàng`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Base Component Quick Recipe Bar */}
        {subTab === 'items' && (catalog?.components?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
            <span className="text-[11px] text-slate-400 shrink-0 mr-1">Ghép từ mảnh:</span>
            <button
              type="button"
              onClick={() => setComponentFilter('')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                componentFilter === ''
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0b0e14] border border-slate-800 text-slate-300'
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
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                    : 'bg-[#0b0e14] border-slate-800 text-slate-300 hover:border-slate-700'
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

      {/* Table Content */}
      {subTab === 'items' ? (
        <div className="bg-[#121722] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[54px_1.3fr_150px_1.2fr_90px_90px] gap-2 px-4 py-2.5 bg-[#0d111a] border-b border-slate-800 text-[11px] font-semibold text-slate-400 uppercase">
            <div>Bậc</div>
            <div>Trang bị</div>
            <div>Công thức ghép</div>
            <div>Tướng dùng tốt nhất</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-slate-800/60 max-h-[640px] overflow-y-auto">
            {filteredItems.map((row) => (
              <div
                key={row.apiName}
                className="grid grid-cols-1 md:grid-cols-[54px_1.3fr_150px_1.2fr_90px_90px] gap-2.5 px-4 py-2.5 items-center hover:bg-slate-800/35 transition"
              >
                <div className="flex items-center gap-2.5 md:block">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black ${TIER_BADGE[row.tier]}`}
                  >
                    {row.tier}
                  </span>
                  <span className="md:hidden font-bold text-sm text-white">{row.name}</span>
                </div>

                <div className="flex items-center gap-2.5 min-w-0">
                  {row.iconUrl ? (
                    <img
                      src={row.iconUrl}
                      alt={row.name}
                      loading="lazy"
                      className="w-9 h-9 rounded-lg border border-slate-700 bg-slate-900 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="hidden md:block font-bold text-sm text-slate-100 truncate">
                      {row.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {row.totalCount > 0 ? `${row.totalCount} lượt ghép trong Meta` : 'Đồ ghép cơ bản'}
                    </div>
                  </div>
                </div>

                {/* 2-component recipe */}
                <div className="flex items-center gap-1.5">
                  {row.composition.length === 2 ? (
                    row.composition.map((cid, idx) => {
                      const cMeta = componentById.get(cid);
                      return (
                        <React.Fragment key={`${cid}_${idx}`}>
                          {idx === 1 && <span className="text-slate-500 text-xs">+</span>}
                          <div
                            title={cMeta?.name || cid}
                            className="flex items-center gap-1 bg-[#0b0e14] border border-slate-800 rounded-md px-1.5 py-1"
                          >
                            {cMeta?.iconUrl && (
                              <img
                                src={cMeta.iconUrl}
                                alt={cMeta.name}
                                className="w-5 h-5 rounded"
                              />
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <span className="text-[11px] text-slate-500">Ấn / Đặc biệt</span>
                  )}
                </div>

                {/* Top holders */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {row.topHolders.map((h) => (
                    <div
                      key={h.name}
                      title={h.name}
                      className="flex items-center gap-1 bg-[#0b0e14] border border-slate-800 rounded-md pr-2 overflow-hidden"
                    >
                      {h.iconUrl && (
                        <img src={h.iconUrl} alt={h.name} className="w-6 h-6 object-cover" />
                      )}
                      <span className="text-[11px] text-slate-200">{h.name}</span>
                    </div>
                  ))}
                </div>

                <div className="flex md:block justify-between text-right text-sm font-bold text-amber-300">
                  <span className="md:hidden text-xs text-slate-400">Thắng:</span>
                  {row.winRate.toFixed(1)}%
                </div>

                <div
                  className={`flex md:block justify-between text-right text-sm font-bold ${placeColor(
                    row.avgPlacement
                  )}`}
                >
                  <span className="md:hidden text-xs text-slate-400">Hạng TB:</span>
                  #{row.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-[#121722] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[54px_1.4fr_130px_1fr_86px_86px] gap-2 px-4 py-2.5 bg-[#0d111a] border-b border-slate-800 text-[11px] font-semibold text-slate-400 uppercase">
            <div>Bậc</div>
            <div>Tướng</div>
            <div>3 Đồ chuẩn BIS</div>
            <div>Đội hình tiêu biểu</div>
            <div className="text-right">Thắng %</div>
            <div className="text-right">Hạng TB</div>
          </div>

          <div className="divide-y divide-slate-800/60 max-h-[640px] overflow-y-auto">
            {filteredUnits.map((u) => (
              <div
                key={u.apiName}
                className="grid grid-cols-1 md:grid-cols-[54px_1.4fr_130px_1fr_86px_86px] gap-2.5 px-4 py-2.5 items-center hover:bg-slate-800/35 transition"
              >
                <div>
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black ${TIER_BADGE[u.tier]}`}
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
                      <span className="font-bold text-sm text-slate-100 truncate">{u.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-amber-300">
                        {u.cost} vàng
                      </span>
                      {u.isCarryAny && <Swords className="w-3.5 h-3.5 text-rose-400" />}
                      {u.isTankAny && <Shield className="w-3.5 h-3.5 text-sky-400" />}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {u.traits.join(' • ') || 'Tướng Mùa hiện tại'}
                      {u.threeStarPct >= 25 ? ` • 3★: ${u.threeStarPct}%` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {u.bisItems.length > 0 ? (
                    u.bisItems.map((it) => (
                      <img
                        key={it.apiName}
                        src={it.iconUrl}
                        alt={it.name}
                        title={it.name}
                        className="w-7 h-7 rounded-md border border-slate-700 bg-slate-900"
                      />
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-500">Linh hoạt</span>
                  )}
                </div>

                <div className="text-xs text-slate-300 truncate" title={u.compNames.join(' | ')}>
                  {u.compNames[0] || 'Flex'}
                </div>

                <div className="text-right font-bold text-sm text-amber-300">
                  {u.winRate.toFixed(1)}%
                </div>

                <div className={`text-right font-bold text-sm ${placeColor(u.avgPlacement)}`}>
                  #{u.avgPlacement.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
