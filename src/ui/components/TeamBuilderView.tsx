import React, { useEffect, useMemo, useState } from 'react';
import {
  ChampionMeta,
  ItemMeta,
  MetaComp,
  MetaSnapshot,
  TraitMeta,
} from '../../engine/types';
import {
  predictHeadToHeadWinChance,
  StructuredBoardSide,
} from '../../engine/verifiedAnalytics';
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
  Swords,
  X,
} from 'lucide-react';

export interface BuilderSlot {
  championApi: string;
  star: 1 | 2 | 3;
  items: string[]; // up to 3 item apiNames
}

interface Props {
  catalog: CatalogResponse | null;
  comps: MetaComp[];
  snapshot?: MetaSnapshot | null;
  seedComp?: MetaComp | null;
  onConsumedSeed?: () => void;
}

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-400/80',
  2: 'border-[#34D399]/90',
  3: 'border-[#38BDF8]/90',
  4: 'border-fuchsia-400/90',
  5: 'border-[#F5B942] shadow-sm shadow-[#F5B942]/25',
  7: 'border-cyan-300 shadow-sm shadow-cyan-400/25',
};

const TRAIT_BADGE_STYLE: Record<number, string> = {
  0: 'bg-[#0B0F17]/80 border-[#1F293B] text-slate-500',
  1: 'bg-amber-950/55 border-amber-700/50 text-amber-200',
  2: 'bg-slate-700/60 border-slate-500/45 text-slate-100',
  3: 'bg-orange-500/15 border-orange-400/50 text-orange-200',
  4: 'bg-[#F5B942]/15 border-[#F5B942]/50 text-[#F5B942]',
  5: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200',
  6: 'bg-fuchsia-500/20 border-cyan-300/60 text-cyan-200',
};

function encodeBuildParam(board: Record<number, BuilderSlot>): string {
  const parts: string[] = [];
  for (const [cellStr, slot] of Object.entries(board)) {
    parts.push(
      `${cellStr}:${slot.championApi}:${slot.star}:${slot.items.join('~')}`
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
      const parsedStar = Number(starStr);
      const star: 1 | 2 | 3 = parsedStar === 1 ? 1 : parsedStar === 3 ? 3 : 2;
      out[cell] = {
        championApi,
        star,
        items: itemsStr ? itemsStr.split('~').filter(Boolean).slice(0, 3) : [],
      };
    }
  }
  return out;
}

function buildBoardFromComp(comp: MetaComp): Record<number, BuilderSlot> {
  const pos = computeRecommendedPositions(comp);
  const next: Record<number, BuilderSlot> = {};
  for (const [cell, unit] of pos.entries()) {
    next[cell] = {
      championApi: unit.apiName,
      star: unit.prioritizeThreeStar ? 3 : 2,
      items: unit.bisItems.slice(0, 3).map((i) => i.apiName),
    };
  }
  return next;
}

function computeBoardSynergies(
  board: Record<number, BuilderSlot>,
  champById: Map<string, ChampionMeta>,
  traitByName: Map<string, TraitMeta>
) {
  const uniqueChamps = new Set<string>();
  for (const slot of Object.values(board)) uniqueChamps.add(slot.championApi);

  const counts = new Map<string, number>();
  for (const api of uniqueChamps) {
    const ch = champById.get(api);
    for (const trName of ch?.traits || []) {
      counts.set(trName, (counts.get(trName) ?? 0) + 1);
    }
  }

  const list: Array<{
    apiName: string;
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
    for (const eff of meta?.effects || []) {
      if (count >= eff.minUnits) {
        style = eff.style;
      }
    }
    const higher = bps.find((b) => b > count) ?? null;
    list.push({
      apiName: meta?.apiName || trName,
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
}

export const TeamBuilderView: React.FC<Props> = ({
  catalog,
  comps,
  snapshot,
  seedComp,
  onConsumedSeed,
}) => {
  const [myBoard, setMyBoard] = useState<Record<number, BuilderSlot>>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('build');
      if (param) return decodeBuildParam(param);
    }
    return {};
  });
  const [enemyBoard, setEnemyBoard] = useState<Record<number, BuilderSlot>>({});
  const [vsMode, setVsMode] = useState<boolean>(true);
  const [editingSide, setEditingSide] = useState<'my' | 'enemy'>('my');

  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [pickerTab, setPickerTab] = useState<'champions' | 'items'>('champions');
  const [search, setSearch] = useState('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedPlanner, setCopiedPlanner] = useState(false);

  const board = editingSide === 'my' ? myBoard : enemyBoard;
  const setBoard = editingSide === 'my' ? setMyBoard : setEnemyBoard;

  // Auto-seed enemy board with #2 Meta Comp the first time comps arrive if enemyBoard is empty
  useEffect(() => {
    if (comps.length >= 2 && Object.keys(enemyBoard).length === 0) {
      setEnemyBoard(buildBoardFromComp(comps[1]));
    }
    if (comps.length >= 1 && Object.keys(myBoard).length === 0 && !seedComp) {
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('build')) {
        return;
      }
      setMyBoard(buildBoardFromComp(comps[0]));
    }
  }, [comps]);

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

  const champCosts = useMemo(() => {
    const rec: Record<string, number> = {};
    for (const [k, v] of champById.entries()) rec[k] = v.cost;
    return rec;
  }, [champById]);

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

  const loadMetaCompToSide = (comp: MetaComp, side: 'my' | 'enemy') => {
    const next = buildBoardFromComp(comp);
    if (side === 'my') setMyBoard(next);
    else setEnemyBoard(next);
    if (editingSide === side) setSelectedCell(null);
  };

  useEffect(() => {
    if (seedComp) {
      setEditingSide('my');
      loadMetaCompToSide(seedComp, 'my');
      onConsumedSeed?.();
    }
  }, [seedComp]);

  const placedEntries = useMemo(
    () => Object.entries(board).map(([k, v]) => ({ cell: Number(k), slot: v })),
    [board]
  );

  const mySynergies = useMemo(
    () => computeBoardSynergies(myBoard, champById, traitByName),
    [myBoard, champById, traitByName]
  );
  const enemySynergies = useMemo(
    () => computeBoardSynergies(enemyBoard, champById, traitByName),
    [enemyBoard, champById, traitByName]
  );
  const activeSynergies = editingSide === 'my' ? mySynergies : enemySynergies;

  // Head-to-Head Verified Bradley-Terry Prediction
  const headToHead = useMemo(() => {
    const toStructured = (
      b: Record<number, BuilderSlot>,
      syns: ReturnType<typeof computeBoardSynergies>
    ): StructuredBoardSide => ({
      units: Object.values(b).map((slot) => ({
        apiName: slot.championApi,
        cost: champById.get(slot.championApi)?.cost ?? 2,
        star: slot.star,
        items: slot.items,
      })),
      traits: syns
        .filter((s) => s.style > 0)
        .map((s) => ({ apiName: s.apiName, name: s.name, style: s.style })),
    });

    const myStruct = toStructured(myBoard, mySynergies);
    const enemyStruct = toStructured(enemyBoard, enemySynergies);
    return predictHeadToHeadWinChance(
      myStruct,
      enemyStruct,
      snapshot?.combatModel,
      champCosts
    );
  }, [myBoard, enemyBoard, mySynergies, enemySynergies, snapshot?.combatModel, champById, champCosts]);

  const totalGoldCost = useMemo(() => {
    let sum = 0;
    for (const { slot } of placedEntries) {
      const ch = champById.get(slot.championApi);
      const c = ch?.cost ?? 1;
      const copies = slot.star === 3 ? 9 : slot.star === 2 ? 3 : 1;
      sum += c * copies;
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
        const free = Array.from({ length: 28 }, (_, i) => i).find((i) => !prev[i]);
        if (free === undefined) return prev;
        target = free;
      }
      setSelectedCell(target);
      return {
        ...prev,
        [target]: {
          championApi,
          star: 2,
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
    url.searchParams.set('build', encodeBuildParam(myBoard));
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

  const myCount = Object.keys(myBoard).length;
  const enemyCount = Object.keys(enemyBoard).length;
  const enemyWinRate = Number((100 - headToHead.winRate).toFixed(1));

  return (
    <div className="space-y-4">
      {/* Head-to-Head Combat Win% Simulator Banner */}
      <section className="obsidian-card rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-[#F5B942]" />
            <h2 className="text-sm font-bold text-slate-50 tracking-tight">
              Mô Phỏng Đối Đầu
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setVsMode((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-[#0B0F17] border border-[#1F293B] text-xs text-slate-300 hover:text-slate-100 hover:border-slate-600 transition cursor-pointer"
          >
            {vsMode ? 'Thu gọn bảng đối đầu' : 'Mở bảng đối đầu'}
          </button>
        </div>

        {vsMode && (
          <div className="space-y-3">
            {/* Win Probability Bar */}
            <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold flex-wrap gap-2 tabular-nums">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#34D399]" />
                  <span className="text-[#34D399]">ĐỘI HÌNH TÔI ({myCount} tướng)</span>
                  <span className="text-lg font-extrabold text-slate-50">{headToHead.winRate.toFixed(1)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold text-slate-50">{enemyWinRate.toFixed(1)}%</span>
                  <span className="text-[#FB7185]">ĐỘI HÌNH ĐỊCH ({enemyCount} tướng)</span>
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#FB7185]" />
                </div>
              </div>

              <div className="w-full h-3 rounded-full bg-[#FB7185]/70 overflow-hidden flex">
                <div
                  style={{ width: `${headToHead.winRate}%` }}
                  className="h-full bg-gradient-to-r from-[#34D399] to-teal-300 transition-all duration-300"
                />
              </div>

              {/* Factor Breakdown: Units+Stars, Items, Traits */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px] tabular-nums">
                <div className="bg-[#131926] border border-[#1F293B] rounded-lg px-3 py-1.5 flex items-center justify-between">
                  <span className="text-slate-400">Tướng & Cấp Sao:</span>
                  <span>
                    <strong className="text-[#34D399]">{headToHead.breakdown.myUnitsPower}</strong>
                    <span className="text-slate-500 mx-1">vs</span>
                    <strong className="text-[#FB7185]">{headToHead.breakdown.enemyUnitsPower}</strong>
                  </span>
                </div>
                <div className="bg-[#131926] border border-[#1F293B] rounded-lg px-3 py-1.5 flex items-center justify-between">
                  <span className="text-slate-400">Trang bị mang:</span>
                  <span>
                    <strong className="text-[#34D399]">{headToHead.breakdown.myItemsPower}</strong>
                    <span className="text-slate-500 mx-1">vs</span>
                    <strong className="text-[#FB7185]">{headToHead.breakdown.enemyItemsPower}</strong>
                  </span>
                </div>
                <div className="bg-[#131926] border border-[#1F293B] rounded-lg px-3 py-1.5 flex items-center justify-between">
                  <span className="text-slate-400">Tộc / Hệ kích hoạt:</span>
                  <span>
                    <strong className="text-[#34D399]">{headToHead.breakdown.myTraitsPower}</strong>
                    <span className="text-slate-500 mx-1">vs</span>
                    <strong className="text-[#FB7185]">{headToHead.breakdown.enemyTraitsPower}</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Side Switcher + Quick Meta Comp Loader for Both Sides */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div
                onClick={() => {
                  setEditingSide('my');
                  setSelectedCell(null);
                }}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition ${
                  editingSide === 'my'
                    ? 'bg-[#0C241E]/55 border-[#34D399]/60 ring-1 ring-[#34D399]/25'
                    : 'bg-[#0B0F17] border-[#1F293B] hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#34D399] text-[#0B0F17] text-[11px] font-bold">
                    ĐỘI TÔI
                  </span>
                  <span className="text-xs text-slate-200 font-medium">
                    {editingSide === 'my' ? 'Đang chỉnh sửa sân này' : 'Bấm để chỉnh Đội Tôi'}
                  </span>
                </div>
                <select
                  value=""
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const found = comps.find((c) => c.id === e.target.value);
                    if (found) loadMetaCompToSide(found, 'my');
                  }}
                  className="bg-[#131926] border border-[#1F293B] rounded-lg px-2 py-1 text-[11px] text-[#34D399] outline-none max-w-[210px]"
                >
                  <option value="">+ Nạp bài Meta cho Đội Tôi...</option>
                  {comps.map((c) => (
                    <option key={c.id} value={c.id}>
                      [Tier {c.tier}] {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div
                onClick={() => {
                  setEditingSide('enemy');
                  setSelectedCell(null);
                }}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition ${
                  editingSide === 'enemy'
                    ? 'bg-[#2B141C]/55 border-[#FB7185]/60 ring-1 ring-[#FB7185]/25'
                    : 'bg-[#0B0F17] border-[#1F293B] hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#FB7185] text-[#0B0F17] text-[11px] font-bold">
                    ĐỘI ĐỊCH
                  </span>
                  <span className="text-xs text-slate-200 font-medium">
                    {editingSide === 'enemy' ? 'Đang chỉnh sửa sân Địch' : 'Bấm để chỉnh Đội Địch'}
                  </span>
                </div>
                <select
                  value=""
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const found = comps.find((c) => c.id === e.target.value);
                    if (found) loadMetaCompToSide(found, 'enemy');
                  }}
                  className="bg-[#131926] border border-[#1F293B] rounded-lg px-2 py-1 text-[11px] text-[#FB7185] outline-none max-w-[210px]"
                >
                  <option value="">+ Nạp bài Meta cho Đội Địch...</option>
                  {comps.map((c) => (
                    <option key={c.id} value={c.id}>
                      [Tier {c.tier}] {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Top Toolbar for Currently Selected Board */}
      <div className="obsidian-card rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            className={`px-2 py-0.5 rounded text-xs font-bold ${
              editingSide === 'my'
                ? 'bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/35'
                : 'bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/35'
            }`}
          >
            {editingSide === 'my' ? 'SÂN ĐỘI TÔI' : 'SÂN ĐỘI ĐỊCH'}
          </span>
          <span className="text-sm font-bold text-slate-50 tabular-nums">
            {placedEntries.length}/10 tướng • {totalGoldCost} vàng
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {teamPlannerCode && (
            <button
              type="button"
              onClick={copyPlanner}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-semibold transition cursor-pointer"
            >
              {copiedPlanner ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedPlanner ? 'Đã chép mã!' : 'Chép Mã Team Planner'}
            </button>
          )}

          <button
            type="button"
            disabled={Object.keys(myBoard).length === 0}
            onClick={copyShareBuild}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#34D399]/15 hover:bg-[#34D399]/25 border border-[#34D399]/30 text-[#34D399] text-xs font-semibold disabled:opacity-40 transition cursor-pointer"
          >
            {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            {copiedShare ? 'Đã chép link chia sẻ!' : 'Chia sẻ link Đội Tôi'}
          </button>

          <button
            type="button"
            disabled={placedEntries.length === 0}
            onClick={() => {
              setBoard({});
              setSelectedCell(null);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FB7185]/15 hover:bg-[#FB7185]/25 text-[#FB7185] text-xs font-semibold disabled:opacity-40 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Xóa sân này
          </button>
        </div>
      </div>

      {/* Main Builder Grid: Synergies + 4x7 Arena + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 3 cols: Live Trait Synergies */}
        <div className="lg:col-span-3 obsidian-card rounded-xl p-3.5 space-y-2.5">
          <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F5B942]" />
            Tộc / Hệ ({activeSynergies.filter((s) => s.style > 0).length})
          </div>

          {activeSynergies.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center leading-relaxed">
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
                        className={`w-4 h-4 opacity-95 shrink-0 ${
                          syn.iconUrl.includes('communitydragon')
                            ? 'invert brightness-200'
                            : 'brightness-110'
                        }`}
                      />
                    )}
                    <span className="font-medium truncate">{syn.name}</span>
                  </div>
                  <span className="font-bold shrink-0 ml-2 tabular-nums">
                    {syn.count}
                    {syn.nextBp ? `/${syn.nextBp}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Center 6 cols: Interactive 4x7 Hex Arena */}
        <div
          className={`lg:col-span-6 obsidian-card rounded-xl p-4 flex flex-col items-center justify-center ${
            editingSide === 'my' ? 'border-[#34D399]/35' : 'border-[#FB7185]/35'
          }`}
        >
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
                        ch && slot
                          ? `${ch.name} (${slot.star}★) — Bấm để chỉnh sao/đồ, nhấp đúp để gỡ`
                          : `Ô (${row + 1}, ${col + 1}) — Bấm để chọn vị trí đặt tướng`
                      }
                      className={`relative w-11 h-11 sm:w-13 sm:h-13 rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                        isSelected
                          ? 'ring-2 ring-[#F5B942] scale-105 z-10'
                          : ''
                      } ${
                        ch
                          ? `border-2 bg-slate-900 ${COST_BORDER[ch.cost] || COST_BORDER[1]}`
                          : 'border border-[#1F293B] bg-[#0B0F17]/90 hover:border-slate-600'
                      }`}
                    >
                      {ch && slot && (
                        <>
                          <span
                            className={`absolute -top-2 left-1/2 -translate-x-1/2 px-1 rounded bg-[#0B0F17] text-[9px] font-bold z-10 ${
                              slot.star === 3
                                ? 'text-[#F5B942]'
                                : slot.star === 2
                                  ? 'text-slate-200'
                                  : 'text-amber-700'
                            }`}
                          >
                            {'★'.repeat(slot.star)}
                          </span>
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
                                    className="w-3.5 h-3.5 rounded-[2px] border border-[#0B0F17] bg-slate-900"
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
        </div>

        {/* Right 3 cols: Selected Unit Inspector */}
        <div className="lg:col-span-3 obsidian-card rounded-xl p-3.5 flex flex-col justify-between">
          {activeSlot && activeChamp && selectedCell !== null ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {activeChamp.iconUrl && (
                    <img
                      src={activeChamp.iconUrl}
                      alt={activeChamp.name}
                      className="w-10 h-10 rounded-lg border border-[#1F293B] object-cover"
                    />
                  )}
                  <div>
                    <div className="font-semibold text-sm text-white">{activeChamp.name}</div>
                    <div className="text-[11px] text-[#F5B942] tabular-nums">{activeChamp.cost} vàng</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeSlot(selectedCell)}
                  className="p-1.5 rounded-lg bg-[#FB7185]/15 text-[#FB7185] hover:bg-[#FB7185]/25 cursor-pointer"
                  title="Gỡ tướng khỏi bàn cờ"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* 1★ / 2★ / 3★ Selector */}
              <div className="space-y-1">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Star className="w-3 h-3 text-[#F5B942]" />
                  Cấp bậc Sao của tướng:
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 3] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        setBoard((prev) => ({
                          ...prev,
                          [selectedCell]: {
                            ...prev[selectedCell],
                            star: st,
                          },
                        }))
                      }
                      className={`py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                        activeSlot.star === st
                          ? 'bg-[#F5B942] text-[#0B0F17] border-[#F5B942]'
                          : 'bg-[#0B0F17] border-[#1F293B] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {`${st}★`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Trang bị đang gắn ({activeSlot.items.length}/3):</span>
                  <button
                    type="button"
                    onClick={() => setPickerTab('items')}
                    className="text-[#F5B942] hover:underline cursor-pointer"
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
                        className="flex items-center justify-between bg-[#0B0F17] border border-[#1F293B] rounded-lg px-2 py-1.5 text-xs"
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
                          className="text-slate-400 hover:text-[#FB7185] cursor-pointer"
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
            <div className="text-xs text-slate-500 py-8 text-center my-auto leading-relaxed">
              Bấm vào một tướng trên sân <strong>{editingSide === 'my' ? 'Đội Tôi' : 'Đội Địch'}</strong> để chỉnh{' '}
              <strong>1★ / 2★ / 3★</strong> và gắn <strong>Trang bị</strong>.
            </div>
          )}
        </div>
      </div>

      {/* Champion & Item Pool Picker */}
      <div className="obsidian-card rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] gap-0.5">
            <button
              type="button"
              onClick={() => setPickerTab('champions')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                pickerTab === 'champions'
                  ? 'bg-[#F5B942] text-[#0B0F17]'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Kho Tướng ({filteredChampions.length})
            </button>
            <button
              type="button"
              onClick={() => setPickerTab('items')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                pickerTab === 'items'
                  ? 'bg-[#F5B942] text-[#0B0F17]'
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
              className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 outline-none transition"
            />
          </div>

          {pickerTab === 'champions' && (
            <div className="flex items-center gap-1 bg-[#0B0F17] p-1 rounded-lg border border-[#1F293B] flex-wrap">
              {[0, 1, 2, 3, 4, 5, 7].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCostFilter(c)}
                  className={`px-2 py-0.5 rounded text-xs font-semibold tabular-nums cursor-pointer transition ${
                    costFilter === c ? 'bg-[#1F293B] text-slate-50' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c === 0 ? 'Tất cả' : `${c}v`}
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
                  className="w-10 h-10 rounded-lg border border-[#1F293B] bg-slate-900 group-hover:border-[#F5B942] transition"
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
