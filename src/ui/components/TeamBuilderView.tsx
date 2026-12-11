import React, { useEffect, useMemo, useState } from 'react';
import { ChampionMeta, ItemMeta, MetaComp, TraitMeta } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { computeRecommendedPositions } from './HexBoardPreview';
import {
  Copy,
  Check,
  Share2,
  Trash2,
  Search,
  Star,
  Sparkles,
  X,
} from 'lucide-react';

export interface BuilderSlot {
  championApi: string;
  threeStar: boolean;
  items: string[]; // up to 3 item apiNames
}

interface Props {
  catalog: CatalogResponse | null;
  comps: MetaComp[];
  seedComp?: MetaComp | null;
  onConsumedSeed?: () => void;
}

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-400',
  2: 'border-emerald-400',
  3: 'border-sky-400',
  4: 'border-fuchsia-500',
  5: 'border-amber-400 shadow-sm shadow-amber-500/30',
};

const TRAIT_BADGE_STYLE: Record<number, string> = {
  0: 'bg-slate-900/80 border-slate-800 text-slate-500',
  1: 'bg-amber-950/60 border-amber-700/70 text-amber-200',
  3: 'bg-slate-700/70 border-slate-400/60 text-slate-100',
  4: 'bg-orange-500/20 border-orange-400/70 text-orange-200',
  5: 'bg-amber-500/20 border-amber-400/80 text-amber-300',
  6: 'bg-fuchsia-500/25 border-cyan-300/80 text-cyan-200',
};

function encodeBuildParam(board: Record<number, BuilderSlot>): string {
  // Format: cell:champApi:star:item1~item2|...
  const parts: string[] = [];
  for (const [cellStr, slot] of Object.entries(board)) {
    parts.push(
      `${cellStr}:${slot.championApi}:${slot.threeStar ? 3 : 2}:${slot.items.join('~')}`
    );
  }
  return parts.join('|');
}

function decodeBuildParam(raw: string): Record<number, BuilderSlot> {
  const out: Record<number, BuilderSlot> = {};
  if (!raw) return out;
  for (const seg of raw.split('|')) {
    const [cellStr, championApi, starStr, itemsStr] = seg.split(':');
    const cell = Number(cellStr);
    if (Number.isInteger(cell) && cell >= 0 && cell < 28 && championApi) {
      out[cell] = {
        championApi,
        threeStar: starStr === '3',
        items: itemsStr ? itemsStr.split('~').filter(Boolean).slice(0, 3) : [],
      };
    }
  }
  return out;
}

export const TeamBuilderView: React.FC<Props> = ({
  catalog,
  comps,
  seedComp,
  onConsumedSeed,
}) => {
  const [board, setBoard] = useState<Record<number, BuilderSlot>>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('build');
      if (param) return decodeBuildParam(param);
    }
    return {};
  });
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [pickerTab, setPickerTab] = useState<'champions' | 'items'>('champions');
  const [search, setSearch] = useState('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedPlanner, setCopiedPlanner] = useState(false);

  // Enrich champion dictionary with any traits discovered from live MetaComps
  const champById = useMemo(() => {
    const map = new Map<string, ChampionMeta>();
    for (const c of catalog?.champions || []) {
      map.set(c.apiName, { ...c, traits: [...(c.traits || [])] });
    }
    for (const comp of comps) {
      for (const u of comp.units) {
        const existing = map.get(u.apiName);
        if (existing) {
          if (existing.traits.length === 0 && u.traits.length > 0) {
            existing.traits = [...u.traits];
          }
        } else {
          map.set(u.apiName, {
            apiName: u.apiName,
            name: u.name,
            cost: u.cost,
            traits: u.traits,
            iconUrl: u.iconUrl,
            role: null,
            teamPlannerCode: null,
          });
        }
      }
    }
    return map;
  }, [catalog, comps]);

  const itemById = useMemo(() => {
    const map = new Map<string, ItemMeta>();
    for (const it of catalog?.items || []) map.set(it.apiName, it);
    return map;
  }, [catalog]);

  const traitByName = useMemo(() => {
    const map = new Map<string, TraitMeta>();
    for (const t of catalog?.traits || []) map.set(t.name, t);
    return map;
  }, [catalog]);

  const loadMetaComp = (comp: MetaComp) => {
    const pos = computeRecommendedPositions(comp);
    const next: Record<number, BuilderSlot> = {};
    for (const [cell, unit] of pos.entries()) {
      next[cell] = {
        championApi: unit.apiName,
        threeStar: unit.prioritizeThreeStar,
        items: unit.bisItems.slice(0, 3).map((i) => i.apiName),
      };
    }
    setBoard(next);
    setSelectedCell(null);
  };

  useEffect(() => {
    if (seedComp) {
      loadMetaComp(seedComp);
      onConsumedSeed?.();
    }
  }, [seedComp]);

  const placedEntries = useMemo(
    () => Object.entries(board).map(([k, v]) => ({ cell: Number(k), slot: v })),
    [board]
  );

  // Active trait synergies across unique champions on board
  const activeSynergies = useMemo(() => {
    const uniqueChamps = new Set<string>();
    for (const { slot } of placedEntries) uniqueChamps.add(slot.championApi);

    const counts = new Map<string, number>();
    for (const api of uniqueChamps) {
      const ch = champById.get(api);
      for (const trName of ch?.traits || []) {
        counts.set(trName, (counts.get(trName) ?? 0) + 1);
      }
    }

    const list: Array<{
      name: string;
      iconUrl: string;
      count: number;
      style: number;
      nextBp: number | null;
      breakpoints: number[];
    }> = [];

    for (const [trName, count] of counts.entries()) {
      const meta = traitByName.get(trName);
      const bps = (meta?.effects || []).map((e) => e.minUnits).sort((a, b) => a - b);
      let style = 0;
      let nextBp: number | null = bps[0] ?? null;
      for (const eff of meta?.effects || []) {
        if (count >= eff.minUnits) {
          style = eff.style;
        } else if (nextBp === null || eff.minUnits < nextBp) {
          nextBp = eff.minUnits;
        }
      }
      const higher = bps.find((b) => b > count) ?? null;
      list.push({
        name: trName,
        iconUrl: meta?.iconUrl || '',
        count,
        style,
        nextBp: higher,
        breakpoints: bps,
      });
    }

    list.sort((a, b) => b.style - a.style || b.count - a.count);
    return list;
  }, [placedEntries, champById, traitByName]);

  const totalGoldCost = useMemo(() => {
    let sum = 0;
    for (const { slot } of placedEntries) {
      const ch = champById.get(slot.championApi);
      const c = ch?.cost ?? 1;
      sum += slot.threeStar ? c * 9 : c * 3;
    }
    return sum;
  }, [placedEntries, champById]);

  const teamPlannerCode = useMemo(() => {
    const uniqueCodes: number[] = [];
    const seen = new Set<string>();
    for (const { slot } of placedEntries) {
      if (seen.has(slot.championApi)) continue;
      seen.add(slot.championApi);
      const code = champById.get(slot.championApi)?.teamPlannerCode;
      if (typeof code === 'number' && code > 0) uniqueCodes.push(code);
    }
    if (uniqueCodes.length < 1) return null;
    const padded = uniqueCodes.slice(0, 10);
    while (padded.length < 10) padded.push(0);
    const hex = padded.map((c) => c.toString(16).padStart(3, '0').toUpperCase()).join('');
    return `02${hex}TFTSet${catalog?.setNumber || 19}`;
  }, [placedEntries, champById, catalog]);

  const handleCellClick = (cellIdx: number) => {
    if (selectedCell === cellIdx) {
      setSelectedCell(null);
      return;
    }
    // If another occupied cell is currently selected and user clicks an empty cell -> move unit!
    if (selectedCell !== null && board[selectedCell] && !board[cellIdx]) {
      setBoard((prev) => {
        const next = { ...prev };
        next[cellIdx] = next[selectedCell];
        delete next[selectedCell];
        return next;
      });
      setSelectedCell(cellIdx);
      return;
    }
    setSelectedCell(cellIdx);
  };

  const placeChampion = (championApi: string) => {
    setBoard((prev) => {
      let target = selectedCell;
      if (target === null || prev[target]) {
        // Find first free cell (backline or frontline)
        const free = Array.from({ length: 28 }, (_, i) => i).find((i) => !prev[i]);
        if (free === undefined) return prev;
        target = free;
      }
      setSelectedCell(target);
      return {
        ...prev,
        [target]: {
          championApi,
          threeStar: false,
          items: prev[target]?.items || [],
        },
      };
    });
  };

  const equipItemOnSelected = (itemApi: string) => {
    if (selectedCell === null || !board[selectedCell]) return;
    setBoard((prev) => {
      const cur = prev[selectedCell];
      if (!cur || cur.items.length >= 3) return prev;
      return {
        ...prev,
        [selectedCell]: {
          ...cur,
          items: [...cur.items, itemApi],
        },
      };
    });
  };

  const removeSlot = (cellIdx: number) => {
    setBoard((prev) => {
      const next = { ...prev };
      delete next[cellIdx];
      return next;
    });
    if (selectedCell === cellIdx) setSelectedCell(null);
  };

  const copyShareBuild = async () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('comp');
    url.searchParams.set('build', encodeBuildParam(board));
    await navigator.clipboard.writeText(url.toString());
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const copyPlanner = async () => {
    if (!teamPlannerCode) return;
    await navigator.clipboard.writeText(teamPlannerCode);
    setCopiedPlanner(true);
    setTimeout(() => setCopiedPlanner(false), 1800);
  };

  const filteredChampions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...champById.values()]
      .filter((c) => {
        if (costFilter > 0 && c.cost !== costFilter) return false;
        if (q) {
          const inName = c.name.toLowerCase().includes(q);
          const inTraits = c.traits.some((t) => t.toLowerCase().includes(q));
          if (!inName && !inTraits) return false;
        }
        return true;
      })
      .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
  }, [champById, costFilter, search]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.items || []).filter((it) => !q || it.name.toLowerCase().includes(q));
  }, [catalog, search]);

  const activeSlot = selectedCell !== null ? board[selectedCell] : null;
  const activeChamp = activeSlot ? champById.get(activeSlot.championApi) : null;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-sm font-extrabold text-white">
            Bàn Cờ Xếp Đội Hình ({placedEntries.length}/10 tướng • ~{totalGoldCost} vàng)
          </span>

          <select
            value=""
            onChange={(e) => {
              const found = comps.find((c) => c.id === e.target.value);
              if (found) loadMetaComp(found);
            }}
            className="bg-[#0b0e14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 outline-none cursor-pointer"
          >
            <option value="">+ Nạp nhanh từ Đội hình Meta...</option>
            {comps.map((c) => (
              <option key={c.id} value={c.id}>
                [Tier {c.tier}] {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {teamPlannerCode && (
            <button
              type="button"
              onClick={copyPlanner}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-300 text-xs font-semibold cursor-pointer"
            >
              {copiedPlanner ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedPlanner ? 'Đã chép mã!' : 'Chép Mã Team Planner'}
            </button>
          )}

          <button
            type="button"
            disabled={placedEntries.length === 0}
            onClick={copyShareBuild}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            {copiedShare ? 'Đã chép link chia sẻ!' : 'Chia sẻ link đội hình'}
          </button>

          <button
            type="button"
            disabled={placedEntries.length === 0}
            onClick={() => {
              setBoard({});
              setSelectedCell(null);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Xóa bàn
          </button>
        </div>
      </div>

      {/* Main Builder Grid: Synergies + 4x7 Arena + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 3 cols: Live Trait Synergies */}
        <div className="lg:col-span-3 bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 space-y-2">
          <div className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Tộc / Hệ Kích Hoạt ({activeSynergies.filter((s) => s.style > 0).length})
          </div>

          {activeSynergies.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">
              Chọn tướng bên dưới để đặt lên bàn cờ và tính mốc Tộc/Hệ tự động.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
              {activeSynergies.map((syn) => (
                <div
                  key={syn.name}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                    TRAIT_BADGE_STYLE[syn.style] || TRAIT_BADGE_STYLE[0]
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {syn.iconUrl && (
                      <img
                        src={syn.iconUrl}
                        alt={syn.name}
                        className="w-4 h-4 invert brightness-200 opacity-90 shrink-0"
                      />
                    )}
                    <span className="font-semibold truncate">{syn.name}</span>
                  </div>
                  <span className="font-bold shrink-0 ml-2">
                    {syn.count}
                    {syn.nextBp ? `/${syn.nextBp}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Center 6 cols: Interactive 4x7 Hex Arena */}
        <div className="lg:col-span-6 bg-[#121722] border border-slate-800/80 rounded-xl p-4 flex flex-col items-center justify-center">
          <div className="space-y-2 overflow-x-auto max-w-full py-1">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className={`flex items-center gap-2 ${row % 2 === 1 ? 'pl-6' : 'pl-0'}`}
              >
                {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                  const idx = row * 7 + col;
                  const slot = board[idx];
                  const ch = slot ? champById.get(slot.championApi) : null;
                  const isSelected = selectedCell === idx;

                  return (
                    <div
                      key={col}
                      onClick={() => handleCellClick(idx)}
                      onDoubleClick={() => {
                        if (slot) removeSlot(idx);
                      }}
                      title={
                        ch
                          ? `${ch.name} — Bấm để gắn đồ/3★, nhấp đúp để gỡ`
                          : `Ô (${row + 1}, ${col + 1}) — Bấm để chọn vị trí đặt tướng`
                      }
                      className={`relative w-11 h-11 sm:w-13 sm:h-13 rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                        isSelected
                          ? 'ring-2 ring-amber-400 scale-105 z-10'
                          : ''
                      } ${
                        ch
                          ? `border-2 bg-slate-900 ${COST_BORDER[ch.cost] || COST_BORDER[1]}`
                          : 'border border-slate-800 bg-[#0b0e14]/90 hover:border-slate-600'
                      }`}
                    >
                      {ch && slot && (
                        <>
                          {slot.threeStar && (
                            <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1 rounded bg-slate-950 text-[9px] font-black text-amber-400 z-10">
                              ★★★
                            </span>
                          )}
                          {ch.iconUrl ? (
                            <img
                              src={ch.iconUrl}
                              alt={ch.name}
                              className="w-full h-full object-cover rounded-[14px]"
                            />
                          ) : (
                            <span className="text-[9px] text-slate-200 text-center px-0.5">
                              {ch.name}
                            </span>
                          )}
                          {slot.items.length > 0 && (
                            <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 z-10">
                              {slot.items.map((itApi, i) => {
                                const im = itemById.get(itApi);
                                return im?.iconUrl ? (
                                  <img
                                    key={`${itApi}_${i}`}
                                    src={im.iconUrl}
                                    alt={im.name}
                                    className="w-3.5 h-3.5 rounded-[2px] border border-slate-950 bg-slate-900"
                                  />
                                ) : null;
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="text-[11px] text-slate-500 mt-3 text-center">
            Mẹo: Bấm tướng bên dưới để đặt lên sân • Bấm tướng trên sân rồi bấm ô trống để đổi chỗ • Nhấp đúp để gỡ tướng
          </div>
        </div>

        {/* Right 3 cols: Selected Unit Inspector */}
        <div className="lg:col-span-3 bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 flex flex-col justify-between">
          {activeSlot && activeChamp && selectedCell !== null ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {activeChamp.iconUrl && (
                    <img
                      src={activeChamp.iconUrl}
                      alt={activeChamp.name}
                      className="w-10 h-10 rounded-lg border border-slate-700 object-cover"
                    />
                  )}
                  <div>
                    <div className="font-bold text-sm text-white">{activeChamp.name}</div>
                    <div className="text-[11px] text-amber-300">{activeChamp.cost} vàng</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeSlot(selectedCell)}
                  className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                  title="Gỡ tướng khỏi bàn cờ"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  setBoard((prev) => ({
                    ...prev,
                    [selectedCell]: {
                      ...prev[selectedCell],
                      threeStar: !prev[selectedCell].threeStar,
                    },
                  }))
                }
                className={`w-full py-1.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeSlot.threeStar
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#0b0e14] border-slate-700 text-slate-300'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                {activeSlot.threeStar ? 'Đang bật 3 Sao (★★★)' : 'Nâng lên 3 Sao (★★★)'}
              </button>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Trang bị đang gắn ({activeSlot.items.length}/3):</span>
                  <button
                    type="button"
                    onClick={() => setPickerTab('items')}
                    className="text-amber-300 hover:underline cursor-pointer"
                  >
                    + Chọn đồ bên dưới
                  </button>
                </div>
                <div className="space-y-1">
                  {activeSlot.items.map((itApi, idx) => {
                    const im = itemById.get(itApi);
                    return (
                      <div
                        key={`${itApi}_${idx}`}
                        className="flex items-center justify-between bg-[#0b0e14] border border-slate-800 rounded-lg px-2 py-1 text-xs"
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          {im?.iconUrl && (
                            <img src={im.iconUrl} alt={im.name} className="w-5 h-5 rounded" />
                          )}
                          <span className="text-slate-200 truncate">{im?.name || itApi}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setBoard((prev) => ({
                              ...prev,
                              [selectedCell]: {
                                ...prev[selectedCell],
                                items: prev[selectedCell].items.filter((_, i) => i !== idx),
                              },
                            }))
                          }
                          className="text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center my-auto">
              Bấm vào một tướng trên bàn cờ để nâng <strong>3★</strong>, gắn <strong>Trang bị</strong> hoặc đổi vị trí ô đứng.
            </div>
          )}
        </div>
      </div>

      {/* Champion & Item Pool Picker */}
      <div className="bg-[#121722] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setPickerTab('champions')}
              className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                pickerTab === 'champions'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Kho Tướng ({filteredChampions.length})
            </button>
            <button
              type="button"
              onClick={() => setPickerTab('items')}
              className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                pickerTab === 'items'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Kho Trang Bị ({filteredItems.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                pickerTab === 'champions' ? 'Tìm tướng hoặc tộc/hệ...' : 'Tìm trang bị để gắn...'
              }
              className="w-full bg-[#0b0e14] border border-slate-800 focus:border-amber-500/70 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 outline-none"
            />
          </div>

          {pickerTab === 'champions' && (
            <div className="flex items-center gap-1 bg-[#0b0e14] p-1 rounded-lg border border-slate-800">
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCostFilter(c)}
                  className={`px-2 py-0.5 rounded text-xs font-semibold cursor-pointer ${
                    costFilter === c ? 'bg-slate-700 text-white' : 'text-slate-400'
                  }`}
                >
                  {c === 0 ? 'Tất cả' : `${c} vàng`}
                </button>
              ))}
            </div>
          )}
        </div>

        {pickerTab === 'champions' ? (
          <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-11 lg:grid-cols-14 gap-2 max-h-[240px] overflow-y-auto p-1">
            {filteredChampions.map((c) => (
              <button
                key={c.apiName}
                type="button"
                onClick={() => placeChampion(c.apiName)}
                title={`${c.name} (${c.cost} vàng) — ${c.traits.join(', ')}`}
                className="flex flex-col items-center group cursor-pointer"
              >
                <div
                  className={`w-11 h-11 rounded-lg border-2 overflow-hidden bg-slate-900 group-hover:scale-105 transition ${
                    COST_BORDER[c.cost] || COST_BORDER[1]
                  }`}
                >
                  {c.iconUrl && (
                    <img
                      src={c.iconUrl}
                      alt={c.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <span className="text-[10px] text-slate-300 truncate w-full text-center mt-0.5">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-14 gap-2 max-h-[220px] overflow-y-auto p-1">
            {filteredItems.map((it) => (
              <button
                key={it.apiName}
                type="button"
                onClick={() => equipItemOnSelected(it.apiName)}
                title={`${it.name}${
                  activeChamp ? ` — Bấm để gắn cho ${activeChamp.name}` : ' — Hãy chọn 1 tướng trên bàn trước'
                }`}
                className="flex flex-col items-center group cursor-pointer"
              >
                <img
                  src={it.iconUrl}
                  alt={it.name}
                  loading="lazy"
                  className="w-10 h-10 rounded-lg border border-slate-700 bg-slate-900 group-hover:border-amber-400 transition"
                />
                <span className="text-[9px] text-slate-300 truncate w-full text-center mt-0.5">
                  {it.name}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
