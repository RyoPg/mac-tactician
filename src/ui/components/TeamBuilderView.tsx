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

const HEX_CLIP = 'polygon(50% 0%, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%)';

const COST_BORDER_COLOR: Record<number, string> = {
  1: 'border-[#74849A]',
  2: 'border-[#4ADE80]',
  3: 'border-[#38BDF8]',
  4: 'border-[#C084FC]',
  5: 'border-[#F0C65E]',
  7: 'border-[#F0A44E]',
};

const COST_HEX_BG: Record<number, string> = {
  1: '#74849A',
  2: '#4ADE80',
  3: '#38BDF8',
  4: '#C084FC',
  5: '#F0C65E',
  7: '#F0A44E',
};

const TRAIT_CHIP_STYLE: Record<number, string> = {
  0: 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8]',
  1: 'bg-[#2A221C] border-[#785335] text-[#D7A981]',
  2: 'bg-[#26292E] border-[#66707C] text-[#D1D5DB]',
  3: 'bg-[#2E2318] border-[#B46E2F] text-[#F0A44E]',
  4: 'bg-[#2D2819] border-[#B89435] text-[#F0C65E]',
  5: 'bg-[#2A2030] border-[#9B6FB0] text-[#E9D5FF]',
  6: 'bg-[#2A2030] border-[#9B6FB0] text-[#E9D5FF]',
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
  const [editingSide, setEditingSide] = useState<'my' | 'enemy'>('my');

  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [champSearch, setChampSearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedPlanner, setCopiedPlanner] = useState(false);

  const board = editingSide === 'my' ? myBoard : enemyBoard;
  const setBoard = editingSide === 'my' ? setMyBoard : setEnemyBoard;

  // Auto-seed enemy board with #2 Meta Comp and my board with #1 if empty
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
    const q = champSearch.trim().toLowerCase();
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
  }, [champById, costFilter, champSearch]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return (catalog?.items || []).filter((it) => !q || it.name.toLowerCase().includes(q));
  }, [catalog, itemSearch]);

  const activeSlot = selectedCell !== null ? board[selectedCell] : null;
  const activeChamp = activeSlot ? champById.get(activeSlot.championApi) : null;

  const myCount = Object.keys(myBoard).length;
  const enemyCount = Object.keys(enemyBoard).length;
  const enemyWinRate = Number((100 - headToHead.winRate).toFixed(1));

  return (
    <div className="space-y-3">
      {/* Compact Flat Top Toolbar + Matchup Bar */}
      <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
        {/* Toolbar row */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#30343B]">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[#E6E8EB] tracking-tight mr-1">
              Trình Tạo Đội Hình
            </h2>

            {/* Inline Side Switcher */}
            <div className="inline-flex bg-[#1B1D21] border border-[#30343B] rounded p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setEditingSide('my');
                  setSelectedCell(null);
                }}
                className={`px-2.5 py-1 rounded font-semibold transition cursor-pointer tabular-nums ${
                  editingSide === 'my'
                    ? 'bg-[#2A2E35] text-[#4ADE80] border border-[#30343B]'
                    : 'text-[#9AA0A8] hover:text-[#E6E8EB] border border-transparent'
                }`}
              >
                ĐỘI TÔI ({myCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingSide('enemy');
                  setSelectedCell(null);
                }}
                className={`px-2.5 py-1 rounded font-semibold transition cursor-pointer tabular-nums ${
                  editingSide === 'enemy'
                    ? 'bg-[#2A2E35] text-[#E06C75] border border-[#30343B]'
                    : 'text-[#9AA0A8] hover:text-[#E6E8EB] border border-transparent'
                }`}
              >
                ĐỘI ĐỊCH ({enemyCount})
              </button>
            </div>

            {/* Compact Quick-Load Comp Dropdowns */}
            <select
              value=""
              onChange={(e) => {
                const found = comps.find((c) => c.id === e.target.value);
                if (found) loadMetaCompToSide(found, editingSide);
              }}
              className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1 text-[11px] text-[#E6E8EB] outline-none max-w-[180px] cursor-pointer"
            >
              <option value="">
                Nạp comp ({editingSide === 'my' ? 'Đội Tôi' : 'Đội Địch'})...
              </option>
              {comps.map((c) => (
                <option key={c.id} value={c.id}>
                  [{c.tier}] {c.name}
                </option>
              ))}
            </select>

            <select
              value=""
              onChange={(e) => {
                const found = comps.find((c) => c.id === e.target.value);
                if (found) loadMetaCompToSide(found, editingSide === 'my' ? 'enemy' : 'my');
              }}
              className="bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1 text-[11px] text-[#9AA0A8] outline-none max-w-[170px] cursor-pointer"
            >
              <option value="">
                Nạp {editingSide === 'my' ? 'Đội Địch' : 'Đội Tôi'}...
              </option>
              {comps.map((c) => (
                <option key={c.id} value={c.id}>
                  [{c.tier}] {c.name}
                </option>
              ))}
            </select>

            <span className="text-[11px] text-[#9AA0A8] tabular-nums ml-1">
              {placedEntries.length}/10 tướng · <span className="text-[#F0C65E]">{totalGoldCost}v</span>
            </span>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={placedEntries.length === 0}
              onClick={() => {
                setBoard({});
                setSelectedCell(null);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#E06C75] text-xs font-medium disabled:opacity-40 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa Bàn Đấu
            </button>

            <button
              type="button"
              disabled={Object.keys(myBoard).length === 0}
              onClick={copyShareBuild}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#E6E8EB] text-xs font-medium disabled:opacity-40 transition cursor-pointer"
            >
              {copiedShare ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Share2 className="w-3.5 h-3.5 text-[#9AA0A8]" />}
              {copiedShare ? 'Đã Chép!' : 'Sao Chép Liên Kết'}
            </button>

            {teamPlannerCode && (
              <button
                type="button"
                onClick={copyPlanner}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B1D21] hover:bg-[#2A2E35] border border-[#30343B] text-[#E6E8EB] text-xs font-medium transition cursor-pointer"
              >
                {copiedPlanner ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5 text-[#9AA0A8]" />}
                {copiedPlanner ? 'Đã Chép Mã!' : 'Chép Mã Team Planner'}
              </button>
            )}
          </div>
        </div>

        {/* Sleek Compact Win% Matchup Bar */}
        <div className="px-3 py-2 bg-[#1B1D21] space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] tabular-nums">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[#4ADE80]">{headToHead.winRate.toFixed(1)}%</span>
              <span className="text-[#9AA0A8]">Đội Tôi</span>
            </div>

            <div className="flex items-center gap-3 sm:gap-5 text-[#9AA0A8]">
              <span>
                Tướng & Sao:{' '}
                <strong className="text-[#4ADE80]">{headToHead.breakdown.myUnitsPower}</strong>
                <span className="mx-1 text-[#74849A]">/</span>
                <strong className="text-[#E06C75]">{headToHead.breakdown.enemyUnitsPower}</strong>
              </span>
              <span>
                Trang bị:{' '}
                <strong className="text-[#4ADE80]">{headToHead.breakdown.myItemsPower}</strong>
                <span className="mx-1 text-[#74849A]">/</span>
                <strong className="text-[#E06C75]">{headToHead.breakdown.enemyItemsPower}</strong>
              </span>
              <span>
                Tộc / Hệ:{' '}
                <strong className="text-[#4ADE80]">{headToHead.breakdown.myTraitsPower}</strong>
                <span className="mx-1 text-[#74849A]">/</span>
                <strong className="text-[#E06C75]">{headToHead.breakdown.enemyTraitsPower}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[#9AA0A8]">Đội Địch</span>
              <span className="font-bold text-[#E06C75]">{enemyWinRate.toFixed(1)}%</span>
            </div>
          </div>

          <div className="w-full h-1.5 rounded-sm bg-[#E06C75] overflow-hidden flex">
            <div
              style={{ width: `${headToHead.winRate}%` }}
              className="h-full bg-[#4ADE80] transition-all duration-200"
            />
          </div>
        </div>
      </div>

      {/* 3-Column Flat Workspace: Tộc/Hệ | Hex Board | Inspector */}
      <div className="flex flex-col lg:flex-row gap-3">
        {/* Left: Compact Tộc/Hệ list */}
        <div className="w-full lg:w-[200px] shrink-0 bg-[#22252A] border border-[#30343B] rounded-md p-2.5 flex flex-col">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E6E8EB] uppercase tracking-wider pb-2 mb-2 border-b border-[#30343B]">
            <span>Tộc / Hệ</span>
            <span className="text-[#9AA0A8] tabular-nums">
              {activeSynergies.filter((s) => s.style > 0).length}
            </span>
          </div>

          {activeSynergies.length === 0 ? (
            <div className="text-[11px] text-[#9AA0A8] py-6 text-center leading-relaxed">
              Chọn tướng bên dưới để đặt lên bàn cờ.
            </div>
          ) : (
            <div className="space-y-1 max-h-[290px] overflow-y-auto pr-0.5">
              {activeSynergies.map((syn) => (
                <div
                  key={syn.name}
                  className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] ${
                    TRAIT_CHIP_STYLE[syn.style] || TRAIT_CHIP_STYLE[0]
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {syn.iconUrl && (
                      <img
                        src={syn.iconUrl}
                        alt={syn.name}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          syn.iconUrl.includes('communitydragon')
                            ? 'invert brightness-200'
                            : 'brightness-110'
                        }`}
                      />
                    )}
                    <span className="font-medium truncate">{syn.name}</span>
                  </div>
                  <span className="font-bold shrink-0 ml-1.5 tabular-nums">
                    {syn.count}
                    {syn.nextBp ? `/${syn.nextBp}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Center: TRUE Hexagonal 4x7 Board */}
        <div className="flex-1 min-w-0 bg-[#22252A] border border-[#30343B] rounded-md p-3 sm:p-4 flex flex-col items-center justify-center overflow-x-auto">
          <div className="flex flex-col items-start py-2">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className={`flex items-center gap-1 sm:gap-1.5 ${
                  row > 0 ? '-mt-2 sm:-mt-2.5' : ''
                } ${row % 2 === 1 ? 'ml-[27px] sm:ml-[33px]' : ''}`}
              >
                {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                  const idx = row * 7 + col;
                  const slot = board[idx];
                  const ch = slot ? champById.get(slot.championApi) : null;
                  const isSelected = selectedCell === idx;

                  const outerBg = isSelected
                    ? '#F0C65E'
                    : ch
                      ? COST_HEX_BG[ch.cost] || '#74849A'
                      : '#30343B';

                  return (
                    <div
                      key={col}
                      onClick={() => handleCellClick(idx)}
                      onDoubleClick={() => {
                        if (slot) removeSlot(idx);
                      }}
                      title={
                        ch && slot
                          ? `${ch.name} (${slot.star}★) — Bấm để chỉnh, nhấp đúp để gỡ`
                          : `Ô (${row + 1}, ${col + 1})`
                      }
                      className="relative w-[50px] h-[56px] sm:w-[60px] sm:h-[68px] shrink-0 cursor-pointer select-none group"
                    >
                      {/* Outer Hex Border */}
                      <div
                        className="w-full h-full flex items-center justify-center transition-colors"
                        style={{
                          clipPath: HEX_CLIP,
                          backgroundColor: outerBg,
                        }}
                      >
                        {/* Inner Hex Cell */}
                        <div
                          className="w-[calc(100%-3px)] h-[calc(100%-3px)] bg-[#181A1F] group-hover:bg-[#22252A] flex items-center justify-center overflow-hidden transition-colors"
                          style={{ clipPath: HEX_CLIP }}
                        >
                          {ch && slot && (
                            ch.iconUrl ? (
                              <img
                                src={ch.iconUrl}
                                alt={ch.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[9px] text-[#E6E8EB] text-center px-1 leading-tight">
                                {ch.name}
                              </span>
                            )
                          )}
                        </div>
                      </div>

                      {/* Star Indicator (outside clip-path so never clipped) */}
                      {ch && slot && (
                        <span
                          className={`absolute -top-0.5 left-1/2 -translate-x-1/2 px-1 rounded-sm bg-[#111317] border border-[#30343B] text-[9px] leading-tight font-bold z-10 tabular-nums ${
                            slot.star === 3
                              ? 'text-[#F0C65E]'
                              : slot.star === 2
                                ? 'text-[#E6E8EB]'
                                : 'text-[#9AA0A8]'
                          }`}
                        >
                          {'★'.repeat(slot.star)}
                        </span>
                      )}

                      {/* Equipped Item Icons (outside clip-path) */}
                      {ch && slot && slot.items.length > 0 && (
                        <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 flex items-center gap-[1px] z-10">
                          {slot.items.map((itApi, i) => {
                            const im = itemById.get(itApi);
                            return im?.iconUrl ? (
                              <img
                                key={`${itApi}_${i}`}
                                src={im.iconUrl}
                                alt={im.name}
                                className="w-3.5 h-3.5 rounded-[2px] border border-[#111317] bg-[#18191D]"
                              />
                            ) : null;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="text-[10px] text-[#9AA0A8] mt-1">
            Bấm ô để chọn/di chuyển · Nhấp đúp tướng để gỡ · Đang sửa:{' '}
            <span className={editingSide === 'my' ? 'text-[#4ADE80] font-semibold' : 'text-[#E06C75] font-semibold'}>
              {editingSide === 'my' ? 'ĐỘI TÔI' : 'ĐỘI ĐỊCH'}
            </span>
          </div>
        </div>

        {/* Right: Compact Selected Unit Inspector */}
        <div className="w-full lg:w-[240px] shrink-0 bg-[#22252A] border border-[#30343B] rounded-md p-2.5 flex flex-col">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E6E8EB] uppercase tracking-wider pb-2 mb-2 border-b border-[#30343B]">
            <span>Chi Tiết Tướng</span>
            {activeSlot && selectedCell !== null && (
              <button
                type="button"
                onClick={() => removeSlot(selectedCell)}
                className="text-[#E06C75] hover:underline text-[10px] font-semibold normal-case cursor-pointer"
              >
                Gỡ
              </button>
            )}
          </div>

          {activeSlot && activeChamp && selectedCell !== null ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div
                  className={`w-10 h-10 rounded border-2 overflow-hidden bg-[#18191D] shrink-0 ${
                    COST_BORDER_COLOR[activeChamp.cost] || COST_BORDER_COLOR[1]
                  }`}
                >
                  {activeChamp.iconUrl && (
                    <img
                      src={activeChamp.iconUrl}
                      alt={activeChamp.name}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs text-[#E6E8EB] truncate">
                    {activeChamp.name}
                  </div>
                  <div className="text-[11px] text-[#F0C65E] tabular-nums">
                    {activeChamp.cost} vàng
                  </div>
                </div>
              </div>

              {/* 1★ / 2★ / 3★ flat toggle buttons */}
              <div className="space-y-1">
                <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">
                  Cấp Sao
                </div>
                <div className="grid grid-cols-3 gap-1">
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
                      className={`py-1 rounded border text-xs font-bold tabular-nums transition cursor-pointer ${
                        activeSlot.star === st
                          ? 'bg-[#F0C65E] text-[#111317] border-[#F0C65E]'
                          : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#2A2E35]'
                      }`}
                    >
                      {`${st}★`}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3 Equipped Item Slots */}
              <div className="space-y-1">
                <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold tabular-nums">
                  Trang Bị ({activeSlot.items.length}/3)
                </div>
                <div className="space-y-1">
                  {[0, 1, 2].map((slotIdx) => {
                    const itApi = activeSlot.items[slotIdx];
                    const im = itApi ? itemById.get(itApi) : null;
                    return (
                      <div
                        key={slotIdx}
                        className="flex items-center justify-between bg-[#1B1D21] border border-[#30343B] rounded px-2 py-1 min-h-[30px] text-[11px]"
                      >
                        {itApi ? (
                          <>
                            <div className="flex items-center gap-1.5 min-w-0">
                              {im?.iconUrl && (
                                <img
                                  src={im.iconUrl}
                                  alt={im.name}
                                  className="w-4 h-4 rounded-sm shrink-0"
                                />
                              )}
                              <span className="text-[#E6E8EB] truncate">
                                {im?.name || itApi}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setBoard((prev) => ({
                                  ...prev,
                                  [selectedCell]: {
                                    ...prev[selectedCell],
                                    items: prev[selectedCell].items.filter(
                                      (_, i) => i !== slotIdx
                                    ),
                                  },
                                }))
                              }
                              className="text-[#9AA0A8] hover:text-[#E06C75] shrink-0 ml-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="text-[#74849A] text-[10px]">
                            Ô trống — chọn đồ bên dưới
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#9AA0A8] py-8 text-center my-auto leading-relaxed">
              Chọn 1 tướng trên sân để chỉnh <strong className="text-[#E6E8EB]">1★/2★/3★</strong> và gắn <strong className="text-[#E6E8EB]">trang bị</strong>.
            </div>
          )}
        </div>
      </div>

      {/* Bottom Side-by-Side Split Picker: Left ~62% Tướng | Right ~38% Trang Bị */}
      <div className="flex flex-col lg:flex-row gap-3">
        {/* Left ~62%: Tướng */}
        <div className="w-full lg:w-[62%] bg-[#22252A] border border-[#30343B] rounded-md p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#30343B]">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#E6E8EB] uppercase tracking-wider">
                Tướng
              </span>
              <span className="text-[11px] text-[#9AA0A8] tabular-nums">
                ({filteredChampions.length})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end">
              <div className="relative min-w-[140px] flex-1 max-w-[210px]">
                <Search className="w-3.5 h-3.5 text-[#9AA0A8] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={champSearch}
                  onChange={(e) => setChampSearch(e.target.value)}
                  placeholder="Tìm tướng, tộc/hệ..."
                  className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#9AA0A8] rounded pl-7 pr-2 py-1 text-[11px] text-[#E6E8EB] placeholder:text-[#74849A] outline-none"
                />
              </div>

              <div className="inline-flex bg-[#1B1D21] border border-[#30343B] rounded p-0.5 gap-0.5">
                {[0, 1, 2, 3, 4, 5, 7].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCostFilter(c)}
                    className={`px-1.5 py-0.5 rounded-sm text-[11px] font-semibold tabular-nums cursor-pointer transition ${
                      costFilter === c
                        ? 'bg-[#2A2E35] text-[#F0C65E]'
                        : 'text-[#9AA0A8] hover:text-[#E6E8EB]'
                    }`}
                  >
                    {c === 0 ? 'Tất cả' : c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-[240px] overflow-y-auto pr-0.5">
            {filteredChampions.map((c) => (
              <button
                key={c.apiName}
                type="button"
                onClick={() => placeChampion(c.apiName)}
                title={`${c.name} (${c.cost} vàng) — ${c.traits.join(', ')}`}
                className="w-[52px] flex flex-col items-center group cursor-pointer"
              >
                <div
                  className={`w-[44px] h-[44px] rounded border-2 overflow-hidden bg-[#18191D] ${
                    COST_BORDER_COLOR[c.cost] || COST_BORDER_COLOR[1]
                  }`}
                >
                  {c.iconUrl && (
                    <img
                      src={c.iconUrl}
                      alt={c.name}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:brightness-110 transition"
                    />
                  )}
                </div>
                <span className="text-[10px] text-[#9AA0A8] group-hover:text-[#E6E8EB] truncate w-full text-center mt-0.5 leading-tight">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Right ~38%: Trang Bị */}
        <div className="w-full lg:w-[38%] bg-[#22252A] border border-[#30343B] rounded-md p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#30343B]">
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold text-[#E6E8EB] uppercase tracking-wider">
                Trang Bị
              </span>
              <span className="text-[11px] text-[#9AA0A8] tabular-nums">
                ({filteredItems.length})
              </span>
            </div>

            <div className="relative flex-1 max-w-[190px]">
              <Search className="w-3.5 h-3.5 text-[#9AA0A8] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="Tìm trang bị..."
                className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#9AA0A8] rounded pl-7 pr-2 py-1 text-[11px] text-[#E6E8EB] placeholder:text-[#74849A] outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-[240px] overflow-y-auto pr-0.5">
            {filteredItems.map((it) => (
              <button
                key={it.apiName}
                type="button"
                onClick={() => equipItemOnSelected(it.apiName)}
                title={`${it.name}${
                  activeChamp
                    ? ` — Gắn cho ${activeChamp.name}`
                    : ' — Chọn 1 tướng trên bàn trước'
                }`}
                className="w-[50px] flex flex-col items-center group cursor-pointer"
              >
                <img
                  src={it.iconUrl}
                  alt={it.name}
                  loading="lazy"
                  className="w-[36px] h-[36px] rounded border border-[#30343B] bg-[#18191D] group-hover:border-[#F0C65E] transition"
                />
                <span className="text-[9px] text-[#9AA0A8] group-hover:text-[#E6E8EB] truncate w-full text-center mt-0.5 leading-tight">
                  {it.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
