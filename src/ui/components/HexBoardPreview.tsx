import React, { useMemo } from 'react';
import { CompUnit, MetaComp } from '../../engine/types';

export interface PlacedBoardUnit {
  cellIndex: number; // 0..27 (row * 7 + col)
  unit: CompUnit;
}

const HEX_CLIP = 'polygon(50% 0%, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%)';

const COST_HEX_BG: Record<number, string> = {
  1: '#74849A',
  2: '#4ADE80',
  3: '#38BDF8',
  4: '#C678DD',
  5: '#F0C65E',
  7: '#56B6C2',
};

/**
 * Computes default TFT 4x7 board placements for a MetaComp:
 * - Row 0 (Frontline): Main Tank centered at col 3, secondary tanks/frontliners at cols 2, 4, 1, 5
 * - Row 3 (Backline): Primary Carries in corners (cols 6, 0), ranged/utility supports at cols 5, 1, 2
 */
export function computeRecommendedPositions(comp: MetaComp): Map<number, CompUnit> {
  const map = new Map<number, CompUnit>();
  const carries = comp.units.filter((u) => u.isCarry);
  const mainTanks = comp.units.filter((u) => u.isMainTank);
  const others = comp.units.filter((u) => !u.isCarry && !u.isMainTank);

  const frontSlots = [3, 2, 4, 1, 5, 0, 6]; // Row 0 (indices 0..6)
  const midFrontSlots = [10, 9, 11, 8, 12]; // Row 1 (indices 7..13)
  const backSlots = [27, 21, 26, 22, 25, 23, 24]; // Row 3 corners first

  let fIdx = 0;
  for (const t of mainTanks) {
    if (fIdx < frontSlots.length) map.set(frontSlots[fIdx++], t);
  }

  let bIdx = 0;
  for (const c of carries) {
    if (bIdx < backSlots.length) map.set(backSlots[bIdx++], c);
  }

  const frontQuota = Math.max(
    2,
    Math.ceil((comp.units.length - carries.length) * 0.65) - mainTanks.length
  );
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
    <div className="bg-[#22252A] border border-[#30343B] rounded p-3">
      <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-[#E6E8EB] uppercase tracking-wider">
          Vị trí đội hình (4×7)
        </span>
        <span className="text-[10px] text-[#9AA0A8]">
          Hàng 1: Chống chịu • Hàng 4: Chủ lực
        </span>
      </div>

      <div className="py-1 overflow-x-auto">
        <div className="inline-flex flex-col">
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className={`flex items-center gap-[3px] ${row > 0 ? '-mt-[9px]' : ''} ${
                row % 2 === 1 ? 'pl-[24px]' : 'pl-0'
              }`}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                const idx = row * 7 + col;
                const unit = placed.get(idx);
                const borderColor = unit ? COST_HEX_BG[unit.cost] || COST_HEX_BG[1] : '#30343B';

                return (
                  <div
                    key={col}
                    title={
                      unit
                        ? `${unit.name} (${unit.cost}g)${
                            unit.isCarry ? ' • Chủ lực' : unit.isMainTank ? ' • Chống chịu' : ''
                          }`
                        : `Ô (${row + 1}, ${col + 1})`
                    }
                    className="relative w-[44px] h-[50px] shrink-0"
                  >
                    {/* Outer hex border layer */}
                    <div
                      style={{
                        clipPath: HEX_CLIP,
                        backgroundColor: borderColor,
                      }}
                      className="w-full h-full flex items-center justify-center p-[2px]"
                    >
                      {/* Inner hex fill / portrait */}
                      <div
                        style={{ clipPath: HEX_CLIP }}
                        className="w-full h-full bg-[#1B1D21] flex items-center justify-center overflow-hidden"
                      >
                        {unit ? (
                          unit.iconUrl ? (
                            <img
                              src={unit.iconUrl}
                              alt={unit.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[8px] font-semibold text-[#E6E8EB] text-center px-0.5 truncate">
                              {unit.name}
                            </span>
                          )
                        ) : null}
                      </div>
                    </div>

                    {unit?.prioritizeThreeStar && (
                      <span className="absolute -top-1 left-1/2 -translate-x-1/2 text-[8px] font-extrabold text-[#F0C65E] leading-none tracking-[-1px] z-10 whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.95)]">
                        ★★★
                      </span>
                    )}

                    {unit && unit.bisItems.length > 0 && (
                      <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 flex items-center gap-[1px] z-10">
                        {unit.bisItems.slice(0, 3).map((it) => (
                          <img
                            key={it.apiName}
                            src={it.iconUrl}
                            alt={it.name}
                            className="w-3 h-3 rounded-[2px] border border-[#111317] bg-[#1B1D21]"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
