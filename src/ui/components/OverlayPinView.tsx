import React, { useEffect, useState } from 'react';
import { MetaComp } from '../../engine/types';
import { Lock, Unlock, X, ChevronLeft, ChevronRight, Layers } from 'lucide-react';

interface Props {
  pinnedComp: MetaComp | null;
  allComps: MetaComp[];
  onSelectComp: (comp: MetaComp) => void;
  onCloseOverlay: () => void;
}

const COST_BORDER: Record<number, string> = {
  1: 'border-slate-500',
  2: 'border-emerald-500',
  3: 'border-sky-400',
  4: 'border-fuchsia-500',
  5: 'border-amber-400',
};

export const OverlayPinView: React.FC<Props> = ({
  pinnedComp,
  allComps,
  onSelectComp,
  onCloseOverlay,
}) => {
  const [clickThrough, setClickThrough] = useState(false);

  useEffect(() => {
    const off = window.macMetaTft?.onClickThroughChanged?.((enabled) => {
      setClickThrough(enabled);
    });
    return () => off?.();
  }, []);

  const active = pinnedComp || allComps[0] || null;
  const currentIndex = active ? allComps.findIndex((c) => c.id === active.id) : -1;

  const stepComp = (dir: -1 | 1) => {
    if (allComps.length === 0) return;
    const nextIdx =
      currentIndex < 0 ? 0 : (currentIndex + dir + allComps.length) % allComps.length;
    onSelectComp(allComps[nextIdx]);
  };

  const handleToggleLock = async () => {
    if (window.macMetaTft?.toggleClickThrough) {
      const state = await window.macMetaTft.toggleClickThrough();
      setClickThrough(state);
    }
  };

  if (!active) {
    return (
      <div className="p-3 bg-[#0b0e14]/90 backdrop-blur-md border border-slate-700 rounded-xl text-xs text-slate-300">
        Đang tải dữ liệu đội hình Meta...
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-[#0b0e14]/92 backdrop-blur-md border border-amber-500/40 rounded-xl overflow-hidden shadow-2xl flex flex-col justify-between select-none">
      {/* Draggable Titlebar */}
      <div className="app-drag flex items-center justify-between px-2.5 py-1.5 bg-[#131926]/95 border-b border-slate-800">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950">
            {active.tier}
          </span>
          <span className="font-bold text-xs text-slate-100 truncate">{active.name}</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-amber-300 shrink-0">
            {active.playstyle}
          </span>
        </div>

        <div className="app-no-drag flex items-center gap-1 shrink-0 ml-2">
          <button
            type="button"
            onClick={() => stepComp(-1)}
            title="Bài trước"
            className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => stepComp(1)}
            title="Bài tiếp theo"
            className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {window.macMetaTft?.isElectron && (
            <button
              type="button"
              onClick={handleToggleLock}
              title="Bật/tắt xuyên chuột (Cmd+Shift+L)"
              className={`p-1 rounded cursor-pointer ${
                clickThrough ? 'bg-amber-500 text-slate-950' : 'hover:bg-slate-800 text-slate-300'
              }`}
            >
              {clickThrough ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onCloseOverlay}
            title="Đóng Overlay (Cmd+Shift+T)"
            className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Units + BIS Row */}
      <div className="px-2.5 py-2 flex items-center gap-1.5 overflow-x-auto">
        {active.units.map((u) => (
          <div key={u.apiName} className="flex flex-col items-center shrink-0 w-[44px]">
            <div className="h-3 text-[9px] font-bold text-amber-400 leading-none">
              {u.prioritizeThreeStar ? '★★★' : u.isCarry ? '★' : ''}
            </div>
            <div
              className={`w-9 h-9 rounded-md border-2 overflow-hidden bg-slate-900 ${
                COST_BORDER[u.cost] || COST_BORDER[1]
              }`}
            >
              {u.iconUrl && (
                <img src={u.iconUrl} alt={u.name} className="w-full h-full object-cover" />
              )}
            </div>
            <div className="h-3.5 flex items-center justify-center gap-0.5 -mt-1 z-10">
              {u.bisItems.slice(0, 3).map((it) => (
                <img
                  key={it.apiName}
                  src={it.iconUrl}
                  alt={it.name}
                  title={it.name}
                  className="w-3 h-3 rounded-[2px] border border-black bg-slate-950"
                />
              ))}
            </div>
            <span className="text-[9px] text-slate-200 truncate w-full text-center">
              {u.name}
            </span>
          </div>
        ))}
      </div>

      {/* Footer stats + hotkey hint */}
      <div className="px-2.5 py-1 bg-[#131926]/90 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
        <div className="flex items-center gap-2">
          <span>
            Hạng TB: <strong className="text-emerald-400">#{active.avgPlacement}</strong>
          </span>
          <span>
            Top 4: <strong className="text-slate-200">{active.top4Rate}%</strong>
          </span>
          <span className="flex items-center gap-1 text-slate-300">
            <Layers className="w-3 h-3 text-amber-400" />
            {active.traits
              .slice(0, 3)
              .map((t) => `${t.numUnits} ${t.name}`)
              .join(' • ')}
          </span>
        </div>
        <span className="text-[9px] text-slate-500">⌘⇧T ẩn/hiện • ⌘⇧L xuyên chuột</span>
      </div>
    </div>
  );
};
