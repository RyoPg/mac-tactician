import React, { useMemo } from 'react';
import { CompUnit, MetaComp } from '../../engine/types';

export interface PlacedBoardUnit {
  cellIndex: number; // 0..27 (row * 7 + col)
  unit: CompUnit;
}

const COST_RING: Record<number, string> = {
  1: 'border-slate-400/80',
  2: 'border-[#34D399]/90',
  3: 'border-[#38BDF8]/90',
  4: 'border-fuchsia-400/90',
  5: 'border-[#F5B942] shadow-sm shadow-[#F5B942]/25',
  7: 'border-cyan-300 shadow-sm shadow-cyan-400/25',
};

/**
 * Computes smart default TFT 4x7 board placements for a MetaComp:
 * - Row 0 (Frontline): Main Tank centered at col 3, secondary tanks/frontliners at cols 2, 4, 1, 5
 * - Row 3 (Backline): Primary Carries in corners (cols 6, 0), ranged/utility supports at cols 5, 1, 2
 */
export function computeRecommendedPositions(comp: MetaComp): Map<number, CompUnit> {
  const map = new Map<number, CompUnit>();
  const carries = comp.units.filter((u) => u.isCarry);
  const mainTanks = comp.units.filter((u) => u.isMainTank);
  const others = comp.units.filter((u) => !u.isCarry && !u.isMainTank);

  // Split remaining units between frontline (higher cost / melee tendency) and backline support
  const frontSlots = [3, 2, 4, 1, 5, 0, 6]; // Row 0 (indices 0..6)
  const midFrontSlots = [10, 9, 11, 8, 12]; // Row 1 (indices 7..13)
  const backSlots = [27, 21, 26, 22, 25, 23, 24]; // Row 3 corners first: col 6 (27), col 0 (21)

  let fIdx = 0;
  for (const t of mainTanks) {
    if (fIdx < frontSlots.length) map.set(frontSlots[fIdx++], t);
  }

  let bIdx = 0;
  for (const c of carries) {
    if (bIdx < backSlots.length) map.set(backSlots[bIdx++], c);
  }

  // Place ~60% of remaining units on frontline to protect carries, rest on backline/row 2
  const frontQuota = Math.max(2, Math.ceil((comp.units.length - carries.length) * 0.65) - mainTanks.length);
  let placedFrontOthers = 0;

  for (const u of others) {
    if (placedFrontOthers < frontQuota && fIdx < frontSlots.length) {
      map.set(frontSlots[fIdx++], u);
      placedFrontOthers++;
    } else if (bIdx < backSlots.length) {
      map.set(backSlots[bIdx++], u);
    } else {
      const freeMid = midFrontSlots.find((idx) => !map.has(idx));
      if (freeMid !== undefined) map.set(freeMid, u);
    }
  }

  return map;
}

interface Props {
  comp: MetaComp;
}

export const HexBoardPreview: React.FC<Props> = ({ comp }) => {
  const placed = useMemo(() => computeRecommendedPositions(comp), [comp]);

  return (
    <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5">
      <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
        <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
          Gợi ý xếp đội hình (Bàn cờ 4×7)
        </span>
        <span className="text-[10px] text-slate-500">
          Hàng 1: Chống chịu • Hàng 4: Chủ lực góc
        </span>
      </div>

      <div className="space-y-1.5 py-1 overflow-x-auto">
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className={`flex items-center gap-1.5 ${row % 2 === 1 ? 'pl-5' : 'pl-0'}`}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((col) => {
              const idx = row * 7 + col;
              const unit = placed.get(idx);

              return (
                <div
                  key={col}
                  title={
                    unit
                      ? `${unit.name} (${unit.cost} vàng)${
                          unit.isCarry ? ' • Chủ lực' : unit.isMainTank ? ' • Chống chịu chính' : ''
                        }`
                      : `Ô (${row + 1}, ${col + 1})`
                  }
                  className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition ${
                    unit
                      ? `border-2 bg-slate-900 ${COST_RING[unit.cost] || COST_RING[1]}`
                      : 'border border-[#1F293B] bg-[#131926]/65'
                  }`}
                >
                  {unit && (
                    <>
                      {unit.prioritizeThreeStar && (
                        <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1 rounded bg-[#0B0F17]/95 text-[8px] font-bold text-[#F5B942] leading-tight z-10">
                          ★★★
                        </span>
                      )}
                      {unit.iconUrl ? (
                        <img
                          src={unit.iconUrl}
                          alt={unit.name}
                          className="w-full h-full object-cover rounded-[10px]"
                        />
                      ) : (
                        <span className="text-[9px] text-slate-200 text-center px-0.5 truncate">
                          {unit.name}
                        </span>
                      )}

                      {unit.bisItems.length > 0 && (
                        <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 z-10">
                          {unit.bisItems.slice(0, 3).map((it) => (
                            <img
                              key={it.apiName}
                              src={it.iconUrl}
                              alt={it.name}
                              className="w-3 h-3 rounded-[2px] border border-slate-950 bg-slate-900"
                            />
                          ))}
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
  );
};
