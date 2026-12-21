import React, { useMemo, useState } from 'react';
import { Dices, Calculator } from 'lucide-react';
import { CatalogResponse } from '../apiClient';

interface Props {
  catalog?: CatalogResponse | null;
}

// Official TFT Shop Odds (% for [1-cost, 2-cost, 3-cost, 4-cost, 5-cost]) & Pool Sizes
const SHOP_ODDS: Record<number, [number, number, number, number, number]> = {
  4: [55, 30, 15, 0, 0],
  5: [45, 33, 20, 2, 0],
  6: [30, 40, 25, 5, 0],
  7: [19, 30, 40, 10, 1],
  8: [17, 24, 32, 24, 3],
  9: [15, 18, 25, 30, 12],
  10: [5, 10, 20, 40, 25],
};

// Total copies per unique champion in the shared TFT pool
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

/**
 * Exact Markov chain probability of hitting >= neededCopies of a target champion
 * across `numShops` rolls (5 independent shop slots per 2-gold reroll).
 */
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

  // dp[k] = probability of having found exactly k new copies so far (capped at maxTrack)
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
    // 5 shop slots per roll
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
    <div className="space-y-4">
      <div className="obsidian-card rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Dices className="w-4 h-4 text-[#F5B942]" />
            <h2 className="text-sm font-bold text-slate-50 tracking-tight">
              Máy Tính Tỉ Lệ Roll Tướng
            </h2>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            Còn trong bể: <strong className="text-[#34D399]">{remainingInBag}</strong> /{' '}
            {bagSize} bản • Tỉ lệ ra {cost} vàng ở Cấp {level}:{' '}
            <strong className="text-[#F5B942]">{oddsAtLevel}%</strong>/ô
          </span>
        </div>

        {/* Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
          {/* Level */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Cấp độ người chơi</span>
              <span className="text-[#F5B942] font-semibold">Cấp {level}</span>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {[4, 5, 6, 7, 8, 9, 10].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setLevel(lv)}
                  className={`py-1.5 rounded-lg font-semibold tabular-nums transition cursor-pointer ${
                    level === lv
                      ? 'bg-[#F5B942] text-[#0B0F17]'
                      : 'bg-[#131926] border border-[#1F293B] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>

          {/* Champion Cost */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Bậc giá tướng</span>
              <span className="text-[#F5B942] font-semibold">
                {cost} vàng ({uniqueInTier} tướng • Bể {bagSize})
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {[1, 2, 3, 4, 5, 7].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCost(c);
                    setOwned((prev) => Math.min(prev, BAG_SIZE_BY_COST[c]));
                    setTakenByOthers(0);
                  }}
                  className={`py-1.5 rounded-lg font-semibold tabular-nums transition cursor-pointer ${
                    cost === c
                      ? 'bg-[#F5B942] text-[#0B0F17]'
                      : 'bg-[#131926] border border-[#1F293B] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {c}v
                </button>
              ))}
            </div>
          </div>

          {/* Gold to Roll */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Số vàng Roll</span>
              <span className="text-[#34D399] font-semibold">
                {goldToSpend} vàng ({Math.floor(goldToSpend / 2)} lượt)
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={120}
              step={2}
              value={goldToSpend}
              onChange={(e) => setGoldToSpend(Number(e.target.value))}
              className="w-full accent-[#F5B942]"
            />
          </div>

          {/* Owned Copies */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Bản sao đang có</span>
              <span className="text-[#38BDF8] font-semibold">{owned} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.min(8, bagSize)}
              value={owned}
              onChange={(e) => setOwned(Number(e.target.value))}
              className="w-full accent-[#38BDF8]"
            />
          </div>

          {/* Taken by other players */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Nhà khác đang giữ</span>
              <span className="text-[#FB7185] font-semibold">{takenByOthers} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, bagSize - owned)}
              value={takenByOthers}
              onChange={(e) => setTakenByOthers(Number(e.target.value))}
              className="w-full accent-[#FB7185]"
            />
          </div>

          {/* Other same-cost copies out of pool */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2.5">
            <div className="flex justify-between font-medium text-slate-300 tabular-nums">
              <span>Tướng {cost}v khác đã mua</span>
              <span className="text-slate-200 font-semibold">{otherTierTaken} con</span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              value={otherTierTaken}
              onChange={(e) => setOtherTierTaken(Number(e.target.value))}
              className="w-full accent-slate-400"
            />
          </div>
        </div>

        {/* 3 Result Highlight Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1 tabular-nums">
          <div className="bg-[#0B0F17] border border-[#38BDF8]/25 rounded-xl p-4 text-center">
            <div className="text-xs text-slate-400">Xác suất ra ít nhất +1 con</div>
            <div className="text-2xl font-extrabold text-[#38BDF8] mt-1">{finalPoint.hitOne}%</div>
            <div className="text-[11px] text-slate-500 mt-1">
              Sau {finalPoint.rolls} lượt roll ({finalPoint.gold} vàng)
            </div>
          </div>

          <div className="bg-[#0B0F17] border border-[#34D399]/30 rounded-xl p-4 text-center">
            <div className="text-xs text-slate-400">
              Lên 2 Sao (cần +{Math.max(0, 3 - owned)} con)
            </div>
            <div className="text-2xl font-extrabold text-[#34D399] mt-1">
              {finalPoint.hitTwoStar}%
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {owned >= 3 ? 'Bạn đã đủ 2★' : `Còn ${remainingInBag} con trong bể`}
            </div>
          </div>

          <div className="bg-[#0B0F17] border border-[#F5B942]/30 rounded-xl p-4 text-center">
            <div className="text-xs text-slate-400">
              Lên 3 Sao (cần +{Math.max(0, 9 - owned)} con)
            </div>
            <div className="text-2xl font-extrabold text-[#F5B942] mt-1">
              {finalPoint.hitThreeStar}%
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {9 - owned > remainingInBag
                ? 'Không đủ tướng trong bể (cần Máy Sao Chép)'
                : `Sau ${finalPoint.gold} vàng`}
            </div>
          </div>
        </div>
      </div>

      {/* Probability Table by Gold Milestone */}
      <div className="obsidian-card rounded-xl p-4 sm:p-5 space-y-2.5">
        <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
          <Calculator className="w-3.5 h-3.5 text-[#F5B942]" />
          Xác suất tích lũy theo mốc Vàng
        </div>

        <div className="grid grid-cols-4 gap-2 px-3 py-2.5 bg-[#0E131D] border border-[#1F293B] rounded-lg text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
          <div>Vàng (Lượt Roll)</div>
          <div className="text-right">Ra +1 con</div>
          <div className="text-right">Đủ 2 Sao (★★)</div>
          <div className="text-right">Đủ 3 Sao (★★★)</div>
        </div>

        <div className="divide-y divide-[#1F293B]/70 max-h-[300px] overflow-y-auto text-xs tabular-nums">
          {curve.map((pt) => (
            <div key={pt.gold} className="grid grid-cols-4 gap-2 px-3 py-2 items-center hover:bg-[#192132]/60 transition">
              <div className="font-medium text-slate-200">
                {pt.gold} vàng <span className="text-slate-500">({pt.rolls} roll)</span>
              </div>
              <div className="text-right font-semibold text-[#38BDF8]">{pt.hitOne}%</div>
              <div className="text-right font-semibold text-[#34D399]">{pt.hitTwoStar}%</div>
              <div className="text-right font-semibold text-[#F5B942]">{pt.hitThreeStar}%</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
