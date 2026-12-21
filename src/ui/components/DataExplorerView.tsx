import React, { useEffect, useMemo, useState } from 'react';
import { ChampionMeta, ItemMeta, MetaSnapshot, TraitMeta } from '../../engine/types';
import { ExplorerDataset } from '../../engine/verifiedAnalytics';
import { CatalogResponse, fetchExplorerDataset } from '../apiClient';
import {
  Database,
  Plus,
  RotateCcw,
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
  if (avg <= 4.1) return 'text-[#4ADE80]';
  if (avg <= 4.35) return 'text-[#86EFAC]';
  if (avg <= 4.55) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
}

function deltaColor(delta: number): string {
  if (delta <= -0.25) return 'text-[#4ADE80]';
  if (delta < 0) return 'text-[#86EFAC]';
  if (delta <= 0.15) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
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
    const list = [...(catalog?.traits || [])].filter((t) => t.name && t.name.trim().length > 0);
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [catalog]);

  const availableItems = useMemo(() => {
    const seen = new Set<string>();
    const list: ItemMeta[] = [];
    for (const it of catalog?.items || []) {
      if (!it.name || it.name.startsWith('tft_item_name_')) continue;
      const k = it.name.trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(it);
    }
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
    const placeHist = [0, 0, 0, 0, 0, 0, 0, 0];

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
      <div className="bg-[#22252A] border border-[#30343B] rounded-md p-8 text-center text-xs text-[#9AA0A8]">
        Đang tải dữ liệu Data Explorer...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Query Builder Card */}
      <section className="bg-[#22252A] border border-[#30343B] rounded-md p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#30343B]">
          <h2 className="text-sm font-bold text-[#E6E8EB] tracking-tight">
            Data Explorer
          </h2>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={addUnitCondition}
              disabled={unitConds.length >= 4}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#F0C65E] text-xs font-semibold disabled:opacity-40 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm Tướng
            </button>
            <button
              type="button"
              onClick={addTraitCondition}
              disabled={traitConds.length >= 3}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#E6E8EB] text-xs font-semibold disabled:opacity-40 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm Tộc/Hệ
            </button>
            <button
              type="button"
              onClick={() => {
                setUnitConds([]);
                setTraitConds([]);
                setLevelFilter(0);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#E06C75] text-xs font-medium transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Xóa lọc
            </button>
          </div>
        </div>

        {/* Active Filter Conditions */}
        <div className="space-y-1.5">
          {unitConds.map((uc) => {
            const ch = champById.get(uc.championApi);
            return (
              <div
                key={uc.id}
                className="flex flex-wrap items-center gap-2 bg-[#1B1D21] border border-[#30343B] rounded px-2.5 py-1.5 text-xs"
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
                  className={`rounded-sm px-2 py-1 font-semibold outline-none border bg-[#22252A] border-[#30343B] cursor-pointer ${
                    uc.mode === 'include' ? 'text-[#4ADE80]' : 'text-[#E06C75]'
                  }`}
                >
                  <option value="include" className="bg-[#22252A]">CÓ TƯỚNG</option>
                  <option value="exclude" className="bg-[#22252A]">KHÔNG CÓ</option>
                </select>

                {ch?.iconUrl && (
                  <img src={ch.iconUrl} alt={ch.name} className="w-6 h-6 rounded-sm border border-[#30343B]" />
                )}

                <select
                  value={uc.championApi}
                  onChange={(e) =>
                    setUnitConds((prev) =>
                      prev.map((x) => (x.id === uc.id ? { ...x, championApi: e.target.value } : x))
                    )
                  }
                  className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-[#E6E8EB] font-semibold outline-none cursor-pointer"
                >
                  {availableChampions.map((c) => (
                    <option key={c.apiName} value={c.apiName}>
                      [{c.cost}v] {c.name}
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
                  className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-[#F0C65E] font-semibold outline-none cursor-pointer"
                >
                  <option value={0}>Mọi sao</option>
                  <option value={1}>1★</option>
                  <option value={2}>2★</option>
                  <option value={3}>3★</option>
                </select>

                {uc.mode === 'include' && (
                  <select
                    value={uc.itemApi}
                    onChange={(e) =>
                      setUnitConds((prev) =>
                        prev.map((x) => (x.id === uc.id ? { ...x, itemApi: e.target.value } : x))
                      )
                    }
                    className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-[#E6E8EB] outline-none max-w-[210px] cursor-pointer"
                  >
                    <option value="">Mọi trang bị</option>
                    {availableItems.map((it) => (
                      <option key={it.apiName} value={it.apiName}>
                        Cầm: {it.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setUnitConds((prev) => prev.filter((x) => x.id !== uc.id))}
                  className="ml-auto p-1 rounded-sm text-[#9AA0A8] hover:text-[#E06C75] hover:bg-[#2A2E35] cursor-pointer"
                  title="Xóa điều kiện"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          {traitConds.map((tc) => {
            const tr = traitByApi.get(tc.traitApi);
            return (
              <div
                key={tc.id}
                className="flex flex-wrap items-center gap-2 bg-[#1B1D21] border border-[#30343B] rounded px-2.5 py-1.5 text-xs"
              >
                <span className="px-2 py-1 rounded-sm bg-[#22252A] border border-[#30343B] text-[#E6E8EB] font-semibold">
                  TỘC / HỆ
                </span>

                <select
                  value={tc.traitApi}
                  onChange={(e) =>
                    setTraitConds((prev) =>
                      prev.map((x) => (x.id === tc.id ? { ...x, traitApi: e.target.value } : x))
                    )
                  }
                  className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-[#E6E8EB] font-semibold outline-none cursor-pointer"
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
                  className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-[#F0C65E] font-semibold outline-none cursor-pointer"
                >
                  {(tr?.effects?.length
                    ? tr.effects.map((ef) => ef.minUnits)
                    : [1, 2, 3, 4, 5, 6]
                  ).map((m) => (
                    <option key={m} value={m}>
                      Mốc ≥ {m}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setTraitConds((prev) => prev.filter((x) => x.id !== tc.id))}
                  className="ml-auto p-1 rounded-sm text-[#9AA0A8] hover:text-[#E06C75] hover:bg-[#2A2E35] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-[#9AA0A8]">Cấp độ:</span>
            <div className="inline-flex bg-[#1B1D21] p-0.5 rounded border border-[#30343B]">
              {[0, 6, 7, 8, 9, 10].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setLevelFilter(lv)}
                  className={`px-2 py-0.5 rounded-sm text-xs font-semibold tabular-nums cursor-pointer transition ${
                    levelFilter === lv
                      ? 'bg-[#2A2E35] text-[#F0C65E]'
                      : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
                  }`}
                >
                  {lv === 0 ? 'Tất cả' : `Lv${lv}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Empirical Query Results */}
      {!result ? (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md p-6 text-center text-xs text-[#9AA0A8]">
          Chưa có dữ liệu bàn đấu để truy vấn.
        </div>
      ) : result.matchedCount === 0 ? (
        <div className="bg-[#22252A] border border-[#30343B] rounded-md p-8 text-center space-y-1.5">
          <Database className="w-5 h-5 text-[#74849A] mx-auto" />
          <div className="text-xs font-semibold text-[#E6E8EB] tabular-nums">
            0 / {result.totalBoards.toLocaleString('vi-VN')} bàn khớp với điều kiện lọc
          </div>
          <div className="text-[11px] text-[#9AA0A8]">
            Nới lỏng cấp sao hoặc trang bị để mở rộng mẫu.
          </div>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 tabular-nums">
            <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3">
              <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Xuất Hiện</div>
              <div className="text-lg font-bold text-[#E6E8EB] mt-0.5">
                {result.pickRate}%
              </div>
              <div className="text-[10px] text-[#74849A]">
                {result.matchedCount.toLocaleString('vi-VN')} trận
              </div>
            </div>

            <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3">
              <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Hạng TB</div>
              <div className={`text-lg font-bold mt-0.5 ${placeColor(result.avgPlacement)}`}>
                #{result.avgPlacement.toFixed(2)}
              </div>
              <div className={`text-[10px] font-semibold ${deltaColor(result.delta)}`}>
                {result.delta > 0 ? `+${result.delta.toFixed(2)}` : result.delta.toFixed(2)} vs #4.50
              </div>
            </div>

            <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3">
              <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Thắng %</div>
              <div className="text-lg font-bold text-[#F0C65E] mt-0.5">
                {result.winRate.toFixed(1)}%
              </div>
              <div className="text-[10px] text-[#74849A]">Chuẩn 12.5%</div>
            </div>

            <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3">
              <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Top 4%</div>
              <div className="text-lg font-bold text-[#4ADE80] mt-0.5">
                {result.top4Rate.toFixed(1)}%
              </div>
              <div className="text-[10px] text-[#74849A]">Chuẩn 50.0%</div>
            </div>

            {/* Placement Distribution #1..#8 */}
            <div className="col-span-2 md:col-span-1 bg-[#22252A] border border-[#30343B] rounded-md p-3 flex flex-col justify-between">
              <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Phân Bố #1–#8</div>
              <div className="grid grid-cols-8 gap-0.5 items-end h-10 pt-1">
                {result.placeHist.map((cnt, i) => {
                  const maxCnt = Math.max(1, ...result.placeHist);
                  const hPct = Math.max(8, Math.round((cnt / maxCnt) * 100));
                  return (
                    <div key={i} className="flex flex-col items-center gap-0.5 h-full justify-end">
                      <div className="w-full h-7 bg-[#1B1D21] flex items-end overflow-hidden">
                        <div
                          style={{ height: `${hPct}%` }}
                          title={`#${i + 1}: ${cnt} bàn`}
                          className={`w-full ${
                            i === 0
                              ? 'bg-[#F0C65E]'
                              : i < 4
                                ? 'bg-[#4ADE80]'
                                : 'bg-[#74849A]'
                          }`}
                        />
                      </div>
                      <span className="text-[9px] text-[#74849A] leading-none">{i + 1}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Co-occurring Best Units & Best Items Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[11px] font-bold text-[#E6E8EB] uppercase tracking-wider">
                Tướng Đi Kèm
              </div>
              <div className="divide-y divide-[#30343B]">
                {result.topCoUnits.map((u) => (
                  <div key={u.apiName} className="px-3 py-1.5 flex items-center justify-between text-xs hover:bg-[#2A2E35] transition-colors">
                    <div className="flex items-center gap-2 min-w-0">
                      {u.iconUrl && (
                        <img
                          src={u.iconUrl}
                          alt={u.name}
                          className="w-7 h-7 rounded-sm border border-[#30343B] object-cover"
                        />
                      )}
                      <div className="truncate">
                        <div className="font-semibold text-[#E6E8EB] truncate">{u.name}</div>
                        <div className="text-[10px] text-[#9AA0A8] tabular-nums">
                          {u.sampleCount} bàn ({u.freqPct}%)
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className={`font-semibold text-[11px] ${deltaColor(u.delta)}`}>
                        {u.delta > 0 ? `+${u.delta.toFixed(2)}` : u.delta.toFixed(2)} Δ
                      </span>
                      <span className={`font-bold text-xs ${placeColor(u.avgPlacement)}`}>
                        #{u.avgPlacement.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[11px] font-bold text-[#E6E8EB] uppercase tracking-wider">
                Trang Bị Hiệu Quả
              </div>
              <div className="divide-y divide-[#30343B]">
                {result.topCoItems.map((it) => (
                  <div key={it.apiName} className="px-3 py-1.5 flex items-center justify-between text-xs hover:bg-[#2A2E35] transition-colors">
                    <div className="flex items-center gap-2 min-w-0">
                      {it.iconUrl && (
                        <img
                          src={it.iconUrl}
                          alt={it.name}
                          className="w-7 h-7 rounded-sm border border-[#30343B] object-cover"
                        />
                      )}
                      <div className="truncate">
                        <div className="font-semibold text-[#E6E8EB] truncate">{it.name}</div>
                        <div className="text-[10px] text-[#9AA0A8] tabular-nums">
                          {it.sampleCount} bàn ({it.freqPct}%)
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className={`font-semibold text-[11px] ${deltaColor(it.delta)}`}>
                        {it.delta > 0 ? `+${it.delta.toFixed(2)}` : it.delta.toFixed(2)} Δ
                      </span>
                      <span className={`font-bold text-xs ${placeColor(it.avgPlacement)}`}>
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
