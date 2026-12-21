import React, { useMemo, useState } from 'react';
import { CatalogResponse } from '../apiClient';

interface Props {
  catalog?: CatalogResponse | null;
}

const SHOP_ODDS: Record<number, [number, number, number, number, number]> = {
  4: [55, 30, 15, 0, 0],
  5: [45, 33, 20, 2, 0],
  6: [30, 40, 25, 5, 0],
  7: [19, 30, 40, 10, 1],
  8: [17, 24, 32, 24, 3],
  9: [15, 18, 25, 30, 12],
  10: [5, 10, 20, 40, 25],
};

const BAG_SIZE_BY_COST: Record<number, number> = {
  1: 30,
  2: 25,
  3: 18,
  4: 10,
  5: 9,
  7: 9,
};

const DEFAULT_UNIQUE_CHAMPS_BY_COST: Record<number, number> = {
  1: 14,
  2: 13,
  3: 13,
  4: 13,
  5: 8,
  7: 4,
};

function computeHitProbabilities(params: {
  level: number;
  cost: number;
  uniqueInTier: number;
  owned: number;
  takenByOthers: number;
  otherTierCopiesTaken: number;
  maxGold: number;
}): Array<{ gold: number; rolls: number; hitOne: number; hitTwoStar: number; hitThreeStar: number }> {
  const { level, cost, uniqueInTier, owned, takenByOthers, otherTierCopiesTaken, maxGold } = params;
  const bagSize = BAG_SIZE_BY_COST[cost] || 9;
  const rawOdds =
    cost === 7
      ? level >= 10
        ? 4
        : level >= 9
          ? 2
          : level >= 8
            ? 0.5
            : 0
      : SHOP_ODDS[level]?.[cost - 1] ?? 0;
  const tierOdds = rawOdds / 100;

  const initialRemainingTarget = Math.max(0, bagSize - owned - takenByOthers);
  const totalTierPoolInitial = Math.max(
    initialRemainingTarget,
    uniqueInTier * bagSize - owned - takenByOthers - otherTierCopiesTaken
  );

  const needFor1 = 1;
  const needFor2Star = Math.max(0, 3 - owned);
  const needFor3Star = Math.max(0, 9 - owned);
  const maxTrack = Math.max(needFor1, needFor2Star, needFor3Star);

  let dp = new Array<number>(maxTrack + 1).fill(0);
  dp[0] = 1.0;

  const totalRolls = Math.floor(maxGold / 2);
  const series: Array<{
    gold: number;
    rolls: number;
    hitOne: number;
    hitTwoStar: number;
    hitThreeStar: number;
  }> = [];

  for (let roll = 1; roll <= totalRolls; roll++) {
    for (let slot = 0; slot < 5; slot++) {
      const next = new Array<number>(maxTrack + 1).fill(0);
      for (let k = 0; k <= maxTrack; k++) {
        if (dp[k] === 0) continue;
        if (k === maxTrack) {
          next[maxTrack] += dp[k];
          continue;
        }
        const remTarget = Math.max(0, initialRemainingTarget - k);
        const remPool = Math.max(1, totalTierPoolInitial - k);
        const pHitSlot = remTarget > 0 ? tierOdds * (remTarget / remPool) : 0;
        next[k + 1] += dp[k] * pHitSlot;
        next[k] += dp[k] * (1 - pHitSlot);
      }
      dp = next;
    }

    if (roll % 2 === 0 || roll === 1 || roll === totalRolls) {
      const sumAtLeast = (need: number) => {
        if (need <= 0) return 100;
        if (need > initialRemainingTarget) return 0;
        let s = 0;
        for (let k = need; k <= maxTrack; k++) s += dp[k];
        return Number((s * 100).toFixed(1));
      };

      series.push({
        gold: roll * 2,
        rolls: roll,
        hitOne: sumAtLeast(needFor1),
        hitTwoStar: sumAtLeast(needFor2Star),
        hitThreeStar: sumAtLeast(needFor3Star),
      });
    }
  }

  return series;
}

export const RerollCalculatorView: React.FC<Props> = ({ catalog }) => {
  const [level, setLevel] = useState<number>(8);
  const [cost, setCost] = useState<number>(4);
  const [owned, setOwned] = useState<number>(2);
  const [takenByOthers, setTakenByOthers] = useState<number>(0);
  const [otherTierTaken, setOtherTierTaken] = useState<number>(12);
  const [goldToSpend, setGoldToSpend] = useState<number>(40);

  const uniqueCountsByCost = useMemo(() => {
    const counts: Record<number, number> = { ...DEFAULT_UNIQUE_CHAMPS_BY_COST };
    if (catalog?.champions && catalog.champions.length >= 30) {
      const dynamic: Record<number, number> = {};
      for (const ch of catalog.champions) {
        dynamic[ch.cost] = (dynamic[ch.cost] || 0) + 1;
      }
      for (const [k, v] of Object.entries(dynamic)) {
        if (v > 0) counts[Number(k)] = v;
      }
    }
    return counts;
  }, [catalog]);

  const bagSize = BAG_SIZE_BY_COST[cost] || 9;
  const uniqueInTier = uniqueCountsByCost[cost] || 12;
  const remainingInBag = Math.max(0, bagSize - owned - takenByOthers);
  const oddsAtLevel =
    cost === 7
      ? level >= 10
        ? 4
        : level >= 9
          ? 2
          : level >= 8
            ? 0.5
            : 0
      : SHOP_ODDS[level]?.[cost - 1] ?? 0;

  const curve = useMemo(
    () =>
      computeHitProbabilities({
        level,
        cost,
        uniqueInTier,
        owned,
        takenByOthers,
        otherTierCopiesTaken: otherTierTaken,
        maxGold: goldToSpend,
      }),
    [level, cost, uniqueInTier, owned, takenByOthers, otherTierTaken, goldToSpend]
  );

  const finalPoint = curve[curve.length - 1] || {
    gold: goldToSpend,
    rolls: Math.floor(goldToSpend / 2),
    hitOne: 0,
    hitTwoStar: owned >= 3 ? 100 : 0,
    hitThreeStar: owned >= 9 ? 100 : 0,
  };

  return (
    <div className="space-y-3">
      <div className="bg-[#22252A] border border-[#30343B] rounded-md p-3 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[#30343B]">
          <h2 className="text-sm font-bold text-[#E6E8EB] tracking-tight">
            Máy Tính Tỉ Lệ Roll
          </h2>
          <span className="text-[11px] text-[#9AA0A8] tabular-nums">
            Bể còn: <strong className="text-[#4ADE80]">{remainingInBag}</strong>/{bagSize} · Tỉ lệ {cost}v ở Lv{level}:{' '}
            <strong className="text-[#F0C65E]">{oddsAtLevel}%</strong>/ô
          </span>
        </div>

        {/* Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {/* Level */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Cấp độ</span>
              <span className="text-[#F0C65E] font-semibold">Lv{level}</span>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {[4, 5, 6, 7, 8, 9, 10].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setLevel(lv)}
                  className={`py-1 rounded-sm font-semibold tabular-nums border transition cursor-pointer ${
                    level === lv
                      ? 'bg-[#F0C65E] text-[#111317] border-[#F0C65E]'
                      : 'bg-[#22252A] border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#2A2E35]'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>

          {/* Champion Cost */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Giá tướng</span>
              <span className="text-[#F0C65E] font-semibold">
                {cost}v ({uniqueInTier} con · bể {bagSize})
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[1, 2, 3, 4, 5, 7].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCost(c);
                    setOwned((prev) => Math.min(prev, BAG_SIZE_BY_COST[c]));
                    setTakenByOthers(0);
                  }}
                  className={`py-1 rounded-sm font-semibold tabular-nums border transition cursor-pointer ${
                    cost === c
                      ? 'bg-[#F0C65E] text-[#111317] border-[#F0C65E]'
                      : 'bg-[#22252A] border-[#30343B] text-[#9AA0A8] hover:text-[#E6E8EB] hover:bg-[#2A2E35]'
                  }`}
                >
                  {c}v
                </button>
              ))}
            </div>
          </div>

          {/* Gold to Roll */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Vàng Roll</span>
              <span className="text-[#4ADE80] font-semibold">
                {goldToSpend}v ({Math.floor(goldToSpend / 2)} lượt)
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={120}
              step={2}
              value={goldToSpend}
              onChange={(e) => setGoldToSpend(Number(e.target.value))}
              className="w-full accent-[#F0C65E]"
            />
          </div>

          {/* Owned Copies */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Đang có</span>
              <span className="text-[#E6E8EB] font-semibold">{owned} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.min(8, bagSize)}
              value={owned}
              onChange={(e) => setOwned(Number(e.target.value))}
              className="w-full accent-[#E6E8EB]"
            />
          </div>

          {/* Taken by other players */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Nhà khác giữ</span>
              <span className="text-[#E06C75] font-semibold">{takenByOthers} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, bagSize - owned)}
              value={takenByOthers}
              onChange={(e) => setTakenByOthers(Number(e.target.value))}
              className="w-full accent-[#E06C75]"
            />
          </div>

          {/* Other same-cost copies out of pool */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2">
            <div className="flex justify-between text-[#9AA0A8] tabular-nums">
              <span>Tướng {cost}v khác đã mua</span>
              <span className="text-[#E6E8EB] font-semibold">{otherTierTaken} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              value={otherTierTaken}
              onChange={(e) => setOtherTierTaken(Number(e.target.value))}
              className="w-full accent-[#74849A]"
            />
          </div>
        </div>

        {/* 3 Result Highlight Cells */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular-nums">
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-3 text-center">
            <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">Ra ít nhất +1 con</div>
            <div className="text-xl font-bold text-[#E6E8EB] mt-0.5">{finalPoint.hitOne}%</div>
            <div className="text-[10px] text-[#74849A]">
              {finalPoint.rolls} roll ({finalPoint.gold}v)
            </div>
          </div>

          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-3 text-center">
            <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">
              Lên 2★ (cần +{Math.max(0, 3 - owned)})
            </div>
            <div className="text-xl font-bold text-[#4ADE80] mt-0.5">
              {finalPoint.hitTwoStar}%
            </div>
            <div className="text-[10px] text-[#74849A]">
              {owned >= 3 ? 'Đã đủ 2★' : `Còn ${remainingInBag} trong bể`}
            </div>
          </div>

          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-3 text-center">
            <div className="text-[10px] text-[#9AA0A8] uppercase tracking-wider font-semibold">
              Lên 3★ (cần +{Math.max(0, 9 - owned)})
            </div>
            <div className="text-xl font-bold text-[#F0C65E] mt-0.5">
              {finalPoint.hitThreeStar}%
            </div>
            <div className="text-[10px] text-[#74849A]">
              {9 - owned > remainingInBag
                ? 'Không đủ tướng trong bể'
                : `Sau ${finalPoint.gold}v`}
            </div>
          </div>
        </div>
      </div>

      {/* Probability Table by Gold Milestone */}
      <div className="bg-[#22252A] border border-[#30343B] rounded-md overflow-hidden">
        <div className="grid grid-cols-4 gap-2 px-3 py-2 bg-[#1B1D21] border-b border-[#30343B] text-[10px] font-bold text-[#9AA0A8] uppercase tracking-wider">
          <div>Vàng (Lượt Roll)</div>
          <div className="text-right">Ra +1 con</div>
          <div className="text-right">Đủ 2★</div>
          <div className="text-right">Đủ 3★</div>
        </div>

        <div className="divide-y divide-[#30343B] max-h-[300px] overflow-y-auto text-xs tabular-nums">
          {curve.map((pt) => (
            <div key={pt.gold} className="grid grid-cols-4 gap-2 px-3 py-1.5 items-center hover:bg-[#2A2E35] transition-colors">
              <div className="font-medium text-[#E6E8EB]">
                {pt.gold}v <span className="text-[#9AA0A8]">({pt.rolls} roll)</span>
              </div>
              <div className="text-right font-semibold text-[#E6E8EB]">{pt.hitOne}%</div>
              <div className="text-right font-semibold text-[#4ADE80]">{pt.hitTwoStar}%</div>
              <div className="text-right font-semibold text-[#F0C65E]">{pt.hitThreeStar}%</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
