import React, { useEffect, useMemo, useState } from 'react';
import { ChampionMeta, ItemMeta, MetaSnapshot, TraitMeta } from '../../engine/types';
import { ExplorerDataset } from '../../engine/verifiedAnalytics';
import { CatalogResponse, fetchExplorerDataset } from '../apiClient';
import {
  Database,
  Filter,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

interface UnitCondition {
  id: string;
  mode: 'include' | 'exclude';
  championApi: string;
  star: 0 | 1 | 2 | 3; // 0 = any star
  itemApi: string; // '' = any item
}

interface TraitCondition {
  id: string;
  traitApi: string;
  minUnits: number;
}

interface Props {
  snapshot: MetaSnapshot | null;
  catalog: CatalogResponse | null;
}

function placeColor(avg: number): string {
  if (avg <= 4.1) return 'text-emerald-400';
  if (avg <= 4.35) return 'text-teal-300';
  if (avg <= 4.55) return 'text-amber-300';
  return 'text-rose-400';
}

function deltaColor(delta: number): string {
  if (delta <= -0.25) return 'text-emerald-400';
  if (delta < 0) return 'text-teal-300';
  if (delta <= 0.15) return 'text-amber-300';
  return 'text-rose-400';
}

export const DataExplorerView: React.FC<Props> = ({ snapshot, catalog }) => {
  const [dataset, setDataset] = useState<ExplorerDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [unitConds, setUnitConds] = useState<UnitCondition[]>([]);
  const [traitConds, setTraitConds] = useState<TraitCondition[]>([]);
  const [levelFilter, setLevelFilter] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchExplorerDataset()
      .then((d) => {
        if (!alive) return;
        setDataset(d);
        // Seed first unit condition with top Meta carry if none set
        if (d && d.champions.length > 0 && snapshot?.unitStats?.length) {
          const topCarry =
            snapshot.unitStats.find((u) => u.cost >= 4 && d.champions.includes(u.apiName)) ||
            snapshot.unitStats[0];
          if (topCarry) {
            setUnitConds([
              {
                id: 'u_init',
                mode: 'include',
                championApi: topCarry.apiName,
                star: 2,
                itemApi: '',
              },
            ]);
          }
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const champById = useMemo(() => {
    const map = new Map<string, ChampionMeta>();
    for (const c of catalog?.champions || []) map.set(c.apiName, c);
    return map;
  }, [catalog]);

  const itemById = useMemo(() => {
    const map = new Map<string, ItemMeta>();
    for (const it of catalog?.items || []) map.set(it.apiName, it);
    return map;
  }, [catalog]);

  const traitByApi = useMemo(() => {
    const map = new Map<string, TraitMeta>();
    for (const t of catalog?.traits || []) map.set(t.apiName, t);
    return map;
  }, [catalog]);

  const availableChampions = useMemo(() => {
    const list = [...(catalog?.champions || [])];
    list.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
    return list;
  }, [catalog]);

  const availableTraits = useMemo(() => {
    const list = [...(catalog?.traits || [])];
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [catalog]);

  const availableItems = useMemo(() => {
    const list = [...(catalog?.items || [])];
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [catalog]);

  const addUnitCondition = () => {
    const defaultChamp = availableChampions[0]?.apiName || '';
    if (!defaultChamp || unitConds.length >= 4) return;
    setUnitConds((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}_${prev.length}`,
        mode: 'include',
        championApi: defaultChamp,
        star: 0,
        itemApi: '',
      },
    ]);
  };

  const addTraitCondition = () => {
    const defaultTrait = availableTraits[0]?.apiName || '';
    if (!defaultTrait || traitConds.length >= 3) return;
    setTraitConds((prev) => [
      ...prev,
      {
        id: `t_${Date.now()}_${prev.length}`,
        traitApi: defaultTrait,
        minUnits: 2,
      },
    ]);
  };

  // Real-time empirical board scan across all 16,000+ boards!
  const result = useMemo(() => {
    if (!dataset || !dataset.boards.length) return null;

    const champIdxMap = new Map<string, number>();
    dataset.champions.forEach((api, idx) => champIdxMap.set(api, idx));
    const itemIdxMap = new Map<string, number>();
    dataset.items.forEach((api, idx) => itemIdxMap.set(api, idx));
    const traitIdxMap = new Map<string, number>();
    dataset.traits.forEach((api, idx) => traitIdxMap.set(api, idx));

    const compiledUnits = unitConds
      .map((uc) => ({
        mode: uc.mode,
        cIdx: champIdxMap.get(uc.championApi) ?? -1,
        star: uc.star,
        itIdx: uc.itemApi ? (itemIdxMap.get(uc.itemApi) ?? -1) : -1,
        requireItem: Boolean(uc.itemApi),
      }))
      .filter((x) => x.cIdx >= 0);

    const compiledTraits = traitConds
      .map((tc) => ({
        tIdx: traitIdxMap.get(tc.traitApi) ?? -1,
        minUnits: tc.minUnits,
      }))
      .filter((x) => x.tIdx >= 0);

    let matchedCount = 0;
    let placeSum = 0;
    let top4Count = 0;
    let winCount = 0;
    const placeHist = [0, 0, 0, 0, 0, 0, 0, 0]; // #1..#8

    const coUnits = new Map<number, { n: number; placeSum: number }>();
    const coItems = new Map<number, { n: number; placeSum: number }>();
    const includedChampIdxs = new Set(
      compiledUnits.filter((u) => u.mode === 'include').map((u) => u.cIdx)
    );

    for (const [pl, lv, units, traits] of dataset.boards) {
      if (levelFilter > 0 && lv !== levelFilter) continue;

      let ok = true;
      for (const cu of compiledUnits) {
        const hit = units.some((u) => {
          if (u[0] !== cu.cIdx) return false;
          if (cu.star > 0 && u[1] !== cu.star) return false;
          if (cu.requireItem) {
            if (cu.itIdx < 0) return false;
            return u.slice(2).includes(cu.itIdx);
          }
          return true;
        });
        if (cu.mode === 'include' && !hit) {
          ok = false;
          break;
        }
        if (cu.mode === 'exclude' && hit) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      for (const ct of compiledTraits) {
        const hit = traits.some((t) => t[0] === ct.tIdx && t[1] >= ct.minUnits);
        if (!hit) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      matchedCount++;
      placeSum += pl;
      if (pl <= 4) top4Count++;
      if (pl === 1) winCount++;
      if (pl >= 1 && pl <= 8) placeHist[pl - 1]++;

      const seenU = new Set<number>();
      const seenIt = new Set<number>();
      for (const u of units) {
        if (!includedChampIdxs.has(u[0]) && !seenU.has(u[0])) {
          seenU.add(u[0]);
          const prev = coUnits.get(u[0]) || { n: 0, placeSum: 0 };
          prev.n++;
          prev.placeSum += pl;
          coUnits.set(u[0], prev);
        }
        for (let k = 2; k < u.length; k++) {
          const itIdx = u[k];
          if (!seenIt.has(itIdx)) {
            seenIt.add(itIdx);
            const prevIt = coItems.get(itIdx) || { n: 0, placeSum: 0 };
            prevIt.n++;
            prevIt.placeSum += pl;
            coItems.set(itIdx, prevIt);
          }
        }
      }
    }

    const avgPlacement = matchedCount > 0 ? Number((placeSum / matchedCount).toFixed(2)) : 4.5;
    const delta = Number((avgPlacement - 4.5).toFixed(2));
    const top4Rate = matchedCount > 0 ? Number(((top4Count / matchedCount) * 100).toFixed(1)) : 0;
    const winRate = matchedCount > 0 ? Number(((winCount / matchedCount) * 100).toFixed(1)) : 0;
    const pickRate = Number(((matchedCount / Math.max(1, dataset.totalBoards)) * 100).toFixed(2));

    const minCoSample = Math.max(3, Math.floor(matchedCount * 0.04));
    const topCoUnits = [...coUnits.entries()]
      .filter(([cIdx, st]) => st.n >= minCoSample && champById.has(dataset.champions[cIdx]))
      .map(([cIdx, st]) => {
        const api = dataset.champions[cIdx];
        const meta = champById.get(api)!;
        const uAvg = Number((st.placeSum / st.n).toFixed(2));
        return {
          apiName: api,
          name: meta.name,
          cost: meta.cost,
          iconUrl: meta.iconUrl,
          sampleCount: st.n,
          freqPct: Number(((st.n / matchedCount) * 100).toFixed(1)),
          avgPlacement: uAvg,
          delta: Number((uAvg - avgPlacement).toFixed(2)),
        };
      })
      .sort((a, b) => a.avgPlacement - b.avgPlacement || b.sampleCount - a.sampleCount)
      .slice(0, 8);

    const topCoItems = [...coItems.entries()]
      .filter(([itIdx, st]) => st.n >= minCoSample && itemById.has(dataset.items[itIdx]))
      .map(([itIdx, st]) => {
        const api = dataset.items[itIdx];
        const meta = itemById.get(api)!;
        const itAvg = Number((st.placeSum / st.n).toFixed(2));
        return {
          apiName: api,
          name: meta.name,
          iconUrl: meta.iconUrl,
          sampleCount: st.n,
          freqPct: Number(((st.n / matchedCount) * 100).toFixed(1)),
          avgPlacement: itAvg,
          delta: Number((itAvg - avgPlacement).toFixed(2)),
        };
      })
      .sort((a, b) => a.avgPlacement - b.avgPlacement || b.sampleCount - a.sampleCount)
      .slice(0, 8);

    return {
      matchedCount,
      totalBoards: dataset.totalBoards,
      totalMatches: dataset.totalMatches,
      pickRate,
      avgPlacement,
      delta,
      top4Rate,
      winRate,
      placeHist,
      topCoUnits,
      topCoItems,
    };
  }, [dataset, unitConds, traitConds, levelFilter, champById, itemById]);

  if (loading) {
    return (
      <div className="bg-[#121722] border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
        Đang tải kho bàn đấu thực tế cho Data Explorer...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Query Builder Card */}
      <section className="bg-gradient-to-br from-[#141b29] via-[#121722] to-[#171422] border border-amber-500/35 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Filter className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-extrabold text-white">
              Data Explorer — Truy Vấn Thống Kê Đa Điều Kiện (Giống MetaTFT Explorer)
            </h2>
            {dataset && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Quét trực tiếp {dataset.totalBoards.toLocaleString('vi-VN')} bàn thật ({dataset.totalMatches.toLocaleString('vi-VN')} trận Patch {dataset.patchVersion})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={addUnitCondition}
              disabled={unitConds.length >= 4}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm điều kiện Tướng
            </button>
            <button
              type="button"
              onClick={addTraitCondition}
              disabled={traitConds.length >= 3}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-300 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm điều kiện Tộc/Hệ
            </button>
            <button
              type="button"
              onClick={() => {
                setUnitConds([]);
                setTraitConds([]);
                setLevelFilter(0);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Xóa lọc
            </button>
          </div>
        </div>

        {/* Active Filter Conditions */}
        <div className="space-y-2">
          {unitConds.map((uc) => {
            const ch = champById.get(uc.championApi);
            return (
              <div
                key={uc.id}
                className="flex flex-wrap items-center gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-xs"
              >
                <select
                  value={uc.mode}
                  onChange={(e) =>
                    setUnitConds((prev) =>
                      prev.map((x) =>
                        x.id === uc.id ? { ...x, mode: e.target.value as 'include' | 'exclude' } : x
                      )
                    )
                  }
                  className={`rounded-lg px-2.5 py-1.5 font-bold outline-none border ${
                    uc.mode === 'include'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  }`}
                >
                  <option value="include" className="bg-[#121722]">CÓ TƯỚNG</option>
                  <option value="exclude" className="bg-[#121722]">KHÔNG CÓ TƯỚNG</option>
                </select>

                {ch?.iconUrl && (
                  <img src={ch.iconUrl} alt={ch.name} className="w-7 h-7 rounded-lg border border-slate-700" />
                )}

                <select
                  value={uc.championApi}
                  onChange={(e) =>
                    setUnitConds((prev) =>
                      prev.map((x) => (x.id === uc.id ? { ...x, championApi: e.target.value } : x))
                    )
                  }
                  className="bg-[#121722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-semibold outline-none"
                >
                  {availableChampions.map((c) => (
                    <option key={c.apiName} value={c.apiName}>
                      [{c.cost} vàng] {c.name}
                    </option>
                  ))}
                </select>

                <select
                  value={uc.star}
                  onChange={(e) =>
                    setUnitConds((prev) =>
                      prev.map((x) =>
                        x.id === uc.id ? { ...x, star: Number(e.target.value) as 0 | 1 | 2 | 3 } : x
                      )
                    )
                  }
                  className="bg-[#121722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-amber-300 font-bold outline-none"
                >
                  <option value={0}>Mọi cấp sao (1★–3★)</option>
                  <option value={1}>Đúng 1 Sao (1★)</option>
                  <option value={2}>Đúng 2 Sao (2★)</option>
                  <option value={3}>Đúng 3 Sao (3★)</option>
                </select>

                {uc.mode === 'include' && (
                  <select
                    value={uc.itemApi}
                    onChange={(e) =>
                      setUnitConds((prev) =>
                        prev.map((x) => (x.id === uc.id ? { ...x, itemApi: e.target.value } : x))
                      )
                    }
                    className="bg-[#121722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 outline-none max-w-[230px]"
                  >
                    <option value="">Mọi trang bị (Không bắt buộc)</option>
                    {availableItems.map((it) => (
                      <option key={it.apiName} value={it.apiName}>
                        Đang cầm: {it.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setUnitConds((prev) => prev.filter((x) => x.id !== uc.id))}
                  className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                  title="Xóa điều kiện này"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}

          {traitConds.map((tc) => {
            const tr = traitByApi.get(tc.traitApi);
            return (
              <div
                key={tc.id}
                className="flex flex-wrap items-center gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-xs"
              >
                <span className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/40 text-indigo-300 font-bold">
                  KÍCH HOẠT TỘC / HỆ
                </span>

                <select
                  value={tc.traitApi}
                  onChange={(e) =>
                    setTraitConds((prev) =>
                      prev.map((x) => (x.id === tc.id ? { ...x, traitApi: e.target.value } : x))
                    )
                  }
                  className="bg-[#121722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-semibold outline-none"
                >
                  {availableTraits.map((t) => (
                    <option key={t.apiName} value={t.apiName}>
                      {t.name}
                    </option>
                  ))}
                </select>

                <select
                  value={tc.minUnits}
                  onChange={(e) =>
                    setTraitConds((prev) =>
                      prev.map((x) =>
                        x.id === tc.id ? { ...x, minUnits: Number(e.target.value) } : x
                      )
                    )
                  }
                  className="bg-[#121722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-amber-300 font-bold outline-none"
                >
                  {(tr?.effects?.length
                    ? tr.effects.map((ef) => ef.minUnits)
                    : [1, 2, 3, 4, 5, 6]
                  ).map((m) => (
                    <option key={m} value={m}>
                      Từ mốc ≥ {m} tướng
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setTraitConds((prev) => prev.filter((x) => x.id !== tc.id))}
                  className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}

          <div className="flex items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400">Lọc theo Cấp độ kết thúc trận:</span>
            <div className="inline-flex bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
              {[0, 6, 7, 8, 9, 10].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setLevelFilter(lv)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    levelFilter === lv ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lv === 0 ? 'Mọi Cấp' : `Lv${lv}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Empirical Query Results */}
      {!result ? (
        <div className="bg-[#121722] border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
          Chưa có dữ liệu bàn đấu thực tế để truy vấn.
        </div>
      ) : result.matchedCount === 0 ? (
        <div className="bg-[#121722] border border-slate-800 rounded-xl p-10 text-center space-y-2">
          <Database className="w-6 h-6 text-slate-500 mx-auto" />
          <div className="text-sm font-bold text-slate-200">
            0 / {result.totalBoards.toLocaleString('vi-VN')} bàn khớp với tổ hợp điều kiện này
          </div>
          <div className="text-xs text-slate-500">
            Hãy nới lỏng điều kiện cấp sao hoặc trang bị để có kích thước mẫu đủ lớn.
          </div>
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-[#121722] border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400">Số bàn khớp thật</div>
              <div className="text-xl font-black text-white mt-0.5">
                {result.matchedCount.toLocaleString('vi-VN')}
              </div>
              <div className="text-[11px] text-slate-500">
                Tỉ lệ chọn: {result.pickRate}% / {result.totalBoards.toLocaleString('vi-VN')} bàn
              </div>
            </div>

            <div className="bg-[#121722] border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400">Hạng Trung Bình</div>
              <div className={`text-xl font-black mt-0.5 ${placeColor(result.avgPlacement)}`}>
                #{result.avgPlacement.toFixed(2)}
              </div>
              <div className={`text-[11px] font-bold ${deltaColor(result.delta)}`}>
                Delta: {result.delta > 0 ? `+${result.delta.toFixed(2)}` : result.delta.toFixed(2)} vs #4.50
              </div>
            </div>

            <div className="bg-[#121722] border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400">Tỉ lệ Thắng (Top 1)</div>
              <div className="text-xl font-black text-amber-300 mt-0.5">
                {result.winRate.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500">Chuẩn trung bình: 12.5%</div>
            </div>

            <div className="bg-[#121722] border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400">Tỉ lệ vào Top 4</div>
              <div className="text-xl font-black text-emerald-300 mt-0.5">
                {result.top4Rate.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500">Chuẩn trung bình: 50.0%</div>
            </div>

            {/* Placement Distribution Mini Histogram #1..#8 */}
            <div className="col-span-2 md:col-span-1 bg-[#121722] border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
              <div className="text-[11px] text-slate-400">Phân bố Hạng #1 → #8</div>
              <div className="flex items-end gap-1 h-11 pt-1">
                {result.placeHist.map((cnt, i) => {
                  const maxCnt = Math.max(1, ...result.placeHist);
                  const hPct = Math.max(8, Math.round((cnt / maxCnt) * 100));
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-0.5">
                      <div
                        style={{ height: `${hPct}%` }}
                        title={`Hạng #${i + 1}: ${cnt} bàn`}
                        className={`w-full rounded-t ${
                          i === 0
                            ? 'bg-amber-400'
                            : i < 4
                              ? 'bg-emerald-400/80'
                              : 'bg-slate-600'
                        }`}
                      />
                      <span className="text-[9px] text-slate-500">{i + 1}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Co-occurring Best Units & Best Items Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#121722] border border-slate-800/80 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#0d111a] border-b border-slate-800 text-xs font-bold text-slate-200">
                Tướng Đi Kèm Hiệu Quả Nhất (Trong {result.matchedCount.toLocaleString('vi-VN')} bàn khớp)
              </div>
              <div className="divide-y divide-slate-800/60">
                {result.topCoUnits.map((u) => (
                  <div key={u.apiName} className="px-4 py-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {u.iconUrl && (
                        <img
                          src={u.iconUrl}
                          alt={u.name}
                          className="w-8 h-8 rounded-lg border border-slate-700 object-cover"
                        />
                      )}
                      <div className="truncate">
                        <div className="font-bold text-slate-100 truncate">{u.name}</div>
                        <div className="text-[11px] text-slate-500">
                          Đi cùng {u.sampleCount} bàn ({u.freqPct}%)
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className={`font-bold ${deltaColor(u.delta)}`}>
                        {u.delta > 0 ? `+${u.delta.toFixed(2)}` : u.delta.toFixed(2)} Δ
                      </span>
                      <span className={`font-black text-sm ${placeColor(u.avgPlacement)}`}>
                        #{u.avgPlacement.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#121722] border border-slate-800/80 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#0d111a] border-b border-slate-800 text-xs font-bold text-slate-200">
                Trang Bị Xuất Hiện Hiệu Quả Nhất (Trong {result.matchedCount.toLocaleString('vi-VN')} bàn khớp)
              </div>
              <div className="divide-y divide-slate-800/60">
                {result.topCoItems.map((it) => (
                  <div key={it.apiName} className="px-4 py-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {it.iconUrl && (
                        <img
                          src={it.iconUrl}
                          alt={it.name}
                          className="w-8 h-8 rounded-lg border border-slate-700 object-cover"
                        />
                      )}
                      <div className="truncate">
                        <div className="font-bold text-slate-100 truncate">{it.name}</div>
                        <div className="text-[11px] text-slate-500">
                          Có mặt {it.sampleCount} bàn ({it.freqPct}%)
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className={`font-bold ${deltaColor(it.delta)}`}>
                        {it.delta > 0 ? `+${it.delta.toFixed(2)}` : it.delta.toFixed(2)} Δ
                      </span>
                      <span className={`font-black text-sm ${placeColor(it.avgPlacement)}`}>
                        #{it.avgPlacement.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
