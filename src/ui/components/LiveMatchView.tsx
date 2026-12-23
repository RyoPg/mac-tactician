import React, { useMemo } from 'react';
import {
  AugmentRarity,
  AugmentStat,
  MetaComp,
  MetaSnapshot,
  TierGrade,
} from '../../engine/types';
import {
  CatalogResponse,
  GameStatusInfo,
  LiveDetectedAugmentHit,
  LiveMatchTelemetry,
} from '../apiClient';
import { Activity, ShieldAlert, ShieldCheck, Swords, Trophy } from 'lucide-react';

interface Props {
  snapshot: MetaSnapshot | null;
  catalog: CatalogResponse | null;
  gameStatus: GameStatusInfo | null;
  telemetry: LiveMatchTelemetry | null;
  augmentHits: LiveDetectedAugmentHit[];
  onToggleAutoScan: (enabled: boolean) => void;
  onOpenScreenSettings: () => void;
}

const TIER_BADGE: Record<TierGrade, string> = {
  S: 'bg-[#E06C75] text-[#111317]',
  A: 'bg-[#F0A44E] text-[#111317]',
  B: 'bg-[#E3C754] text-[#111317]',
  C: 'bg-[#7DC879] text-[#111317]',
  F: 'bg-[#74849A] text-[#111317]',
};

const TRAIT_STYLE_COLORS: Record<number, string> = {
  1: 'bg-[#1B1D21] border-[#8B6240] text-[#D8A878]', // Bronze
  2: 'bg-[#1B1D21] border-[#8A94A3] text-[#D2D8E0]', // Silver
  3: 'bg-[#1B1D21] border-[#D9824A] text-[#F0A44E]', // Unique
  4: 'bg-[#1B1D21] border-[#D4AF37] text-[#F0C65E]', // Gold
  5: 'bg-[#1B1D21] border-[#7EC8D9] text-[#A8E6F0]', // Prismatic
  6: 'bg-[#1B1D21] border-[#7EC8D9] text-[#A8E6F0]', // Prismatic
};

const RARITY_LABEL: Record<AugmentRarity, { label: string; color: string }> = {
  silver: { label: 'Bạc', color: '#9CA3AF' },
  gold: { label: 'Vàng', color: '#E5B84B' },
  prismatic: { label: 'Kim Cương', color: '#C084FC' },
};

function winRateTextColor(rate: number | null): string {
  if (rate === null) return 'text-[#74849A]';
  if (rate >= 55) return 'text-[#4ADE80]';
  if (rate >= 45) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
}

function winRateBarColor(rate: number | null): string {
  if (rate === null) return 'bg-[#74849A]';
  if (rate >= 55) return 'bg-[#4ADE80]';
  if (rate >= 45) return 'bg-[#F0C65E]';
  return 'bg-[#E06C75]';
}

function placeTextColor(avgPlace: number): string {
  if (avgPlace <= 4.15) return 'text-[#4ADE80]';
  if (avgPlace <= 4.5) return 'text-[#F0C65E]';
  return 'text-[#E06C75]';
}

function starBadgeStyle(star: number): { label: string; stars: string; cls: string } {
  if (star >= 3) {
    return {
      label: '3★',
      stars: '★★★',
      cls: 'bg-[#2A2418] border-[#F0C65E]/50 text-[#F0C65E]',
    };
  }
  if (star === 2) {
    return {
      label: '2★',
      stars: '★★',
      cls: 'bg-[#1B2530] border-[#38BDF8]/45 text-[#38BDF8]',
    };
  }
  return {
    label: '1★',
    stars: '★',
    cls: 'bg-[#18191D] border-[#30343B] text-[#9AA0A8]',
  };
}

function getSafeAugmentIconUrl(url?: string): string {
  if (!url) return '';
  return url.replace(/\+/g, '%2B');
}

function formatUpdatedTime(iso?: string | null): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('vi-VN', { hour12: false });
}

export const LiveMatchView: React.FC<Props> = ({
  snapshot,
  catalog,
  gameStatus,
  telemetry,
  augmentHits,
  onToggleAutoScan,
  onOpenScreenSettings,
}) => {
  const inGame = Boolean(gameStatus?.inGame);
  const autoScanEnabled = gameStatus?.autoScanEnabled ?? true;
  const screenGranted = gameStatus?.screenPermission === 'granted';

  // Lookup maps for items, traits, and meta comps
  const itemLookup = useMemo(() => {
    const map = new Map<string, { apiName: string; name: string; iconUrl: string }>();
    for (const it of catalog?.items || []) {
      map.set(it.apiName, { apiName: it.apiName, name: it.name, iconUrl: it.iconUrl });
    }
    for (const compItem of catalog?.components || []) {
      if (!map.has(compItem.apiName)) {
        map.set(compItem.apiName, {
          apiName: compItem.apiName,
          name: compItem.name,
          iconUrl: compItem.iconUrl,
        });
      }
    }
    for (const st of snapshot?.itemStats || []) {
      if (!map.has(st.apiName)) {
        map.set(st.apiName, { apiName: st.apiName, name: st.name, iconUrl: st.iconUrl });
      }
    }
    for (const c of snapshot?.comps || []) {
      for (const u of c.units) {
        for (const it of [...u.bisItems, ...u.altItems]) {
          if (!map.has(it.apiName)) {
            map.set(it.apiName, { apiName: it.apiName, name: it.name, iconUrl: it.iconUrl });
          }
        }
      }
    }
    return map;
  }, [catalog, snapshot]);

  const traitLookup = useMemo(() => {
    const byApi = new Map<string, { apiName: string; name: string; iconUrl: string }>();
    const byName = new Map<string, { apiName: string; name: string; iconUrl: string }>();
    const register = (t: { apiName: string; name: string; iconUrl: string }) => {
      if (t.apiName && !byApi.has(t.apiName)) byApi.set(t.apiName, t);
      if (t.name && !byName.has(t.name.toLowerCase())) byName.set(t.name.toLowerCase(), t);
    };
    for (const t of catalog?.traits || []) register(t);
    for (const t of snapshot?.traitStats || []) register(t);
    for (const c of snapshot?.comps || []) {
      for (const t of c.traits) register(t);
    }
    return { byApi, byName };
  }, [catalog, snapshot]);

  const matchedComp: MetaComp | null = useMemo(() => {
    if (!snapshot?.comps?.length || !telemetry) return null;
    if (telemetry.inferredCompId) {
      const byId = snapshot.comps.find((c) => c.id === telemetry.inferredCompId);
      if (byId) return byId;
    }
    if (telemetry.inferredCompName) {
      const byName = snapshot.comps.find((c) => c.name === telemetry.inferredCompName);
      if (byName) return byName;
    }
    return null;
  }, [snapshot, telemetry]);

  const phaseInfo = useMemo(() => {
    if (augmentHits.length > 0 || telemetry?.phase === 'augments') {
      return {
        label: 'Chọn Lõi',
        cls: 'bg-[#2A2418] border-[#F0A44E]/45 text-[#F0A44E]',
      };
    }
    if (telemetry?.phase === 'combat') {
      return {
        label: 'Giao tranh',
        cls: 'bg-[#2B1F22] border-[#E06C75]/45 text-[#E06C75]',
      };
    }
    if (telemetry?.phase === 'planning') {
      return {
        label: 'Chuẩn bị',
        cls: 'bg-[#1C2A22] border-[#4ADE80]/45 text-[#4ADE80]',
      };
    }
    return {
      label: inGame ? 'Chuẩn bị' : 'Chờ trận đấu',
      cls: 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8]',
    };
  }, [augmentHits.length, telemetry?.phase, inGame]);

  const friendlyUnits = useMemo(() => {
    const list = telemetry?.friendlyUnits ? [...telemetry.friendlyUnits] : [];
    return list.sort((a, b) => b.star - a.star || b.itemCount - a.itemCount);
  }, [telemetry?.friendlyUnits]);

  const enemyUnits = useMemo(() => {
    const list = telemetry?.enemyUnits ? [...telemetry.enemyUnits] : [];
    return list.sort((a, b) => b.star - a.star || b.itemCount - a.itemCount);
  }, [telemetry?.enemyUnits]);

  const activeTraits = useMemo(() => {
    const list = telemetry?.activeTraits ? [...telemetry.activeTraits] : [];
    return list.sort((a, b) => b.style - a.style || b.numUnits - a.numUnits);
  }, [telemetry?.activeTraits]);

  const myStarsTotal = friendlyUnits.reduce((acc, u) => acc + u.star, 0);
  const enemyStarsTotal = enemyUnits.reduce((acc, u) => acc + u.star, 0);
  const myItemsTotal = friendlyUnits.reduce(
    (acc, u) => acc + Math.max(u.itemCount, u.itemApis?.length || 0),
    0
  );
  const enemyItemsTotal = enemyUnits.reduce(
    (acc, u) => acc + Math.max(u.itemCount, u.itemApis?.length || 0),
    0
  );

  const winRate =
    typeof telemetry?.winRate === 'number' && !Number.isNaN(telemetry.winRate)
      ? telemetry.winRate
      : null;
  const enemyWinRate = winRate !== null ? Math.max(0, Math.min(100, 100 - winRate)) : null;

  const breakdown = telemetry?.breakdown || {
    myUnitsPower: 0,
    enemyUnitsPower: 0,
    myItemsPower: 0,
    enemyItemsPower: 0,
    myTraitsMetaPower: 0,
    enemyTraitsMetaPower: 0,
  };

  const breakdownRows = [
    {
      key: 'units',
      label: 'Tướng & Cấp Sao',
      myVal: breakdown.myUnitsPower,
      enemyVal: breakdown.enemyUnitsPower,
      mySub: `${friendlyUnits.length} tướng • ${myStarsTotal}★`,
      enemySub: `${enemyUnits.length} tướng • ${enemyStarsTotal}★`,
    },
    {
      key: 'items',
      label: 'Trang bị trên tướng',
      myVal: breakdown.myItemsPower,
      enemyVal: breakdown.enemyItemsPower,
      mySub: `${myItemsTotal} trang bị`,
      enemySub: `${enemyItemsTotal} trang bị`,
    },
    {
      key: 'traits',
      label: 'Tộc/Hệ & Đội hình Meta',
      myVal: breakdown.myTraitsMetaPower,
      enemyVal: breakdown.enemyTraitsMetaPower,
      mySub: `${activeTraits.length} tộc/hệ kích hoạt`,
      enemySub: enemyUnits.length > 0 ? 'Ước lượng theo cấp sân' : 'Chưa giao tranh',
    },
  ];

  const bestAugApi = useMemo(() => {
    if (augmentHits.length === 0) return null;
    const explicit = augmentHits.find((h) => h.isRecommended === true);
    if (explicit) return explicit.augment.apiName;
    if (augmentHits.length < 2) return null;
    const sorted = [...augmentHits].sort(
      (a, b) =>
        a.augment.avgPlacement - b.augment.avgPlacement ||
        b.augment.winRate - a.augment.winRate
    );
    return sorted[0]?.augment.apiName ?? null;
  }, [augmentHits]);

  const confidencePct =
    telemetry && typeof telemetry.confidence === 'number'
      ? Math.round(telemetry.confidence <= 1 ? telemetry.confidence * 100 : telemetry.confidence)
      : null;

  const renderUnitRow = (
    unit: { star: number; itemCount: number; itemApis: string[] },
    idx: number,
    sideLabel: string
  ) => {
    const starMeta = starBadgeStyle(unit.star);
    const matchedItems = (unit.itemApis || []).map((api) => ({
      api,
      meta: itemLookup.get(api) || null,
    }));
    const unmatchedCount = Math.max(0, (unit.itemCount || 0) - matchedItems.length);

    return (
      <div
        key={`${sideLabel}-${idx}-${unit.star}`}
        className="bg-[#1B1D21] border border-[#30343B] rounded px-2.5 py-2 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded-sm border text-[11px] font-extrabold tabular-nums shrink-0 ${starMeta.cls}`}
          >
            {starMeta.label}
          </span>
          <span className="text-xs font-semibold text-[#E6E8EB] truncate">
            {sideLabel} #{idx + 1}
          </span>
          <span className="text-[10px] text-[#F0C65E] font-bold tracking-tight">
            {starMeta.stars}
          </span>
        </div>

        <div className="flex items-center gap-1 flex-wrap justify-end">
          {matchedItems.length === 0 && unmatchedCount === 0 ? (
            <span className="text-[10px] text-[#74849A]">Không cầm đồ</span>
          ) : (
            <>
              {matchedItems.map(({ api, meta }, itemIdx) => (
                <div
                  key={`${api}-${itemIdx}`}
                  title={meta?.name || api}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#22252A] border border-[#30343B]"
                >
                  {meta?.iconUrl && (
                    <img
                      src={meta.iconUrl}
                      alt={meta.name}
                      className="w-4 h-4 rounded-[2px] object-cover shrink-0"
                    />
                  )}
                  <span className="text-[10px] font-medium text-[#E6E8EB] max-w-[96px] truncate">
                    {meta?.name || api}
                  </span>
                </div>
              ))}
              {unmatchedCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-sm bg-[#22252A] border border-[#30343B] text-[10px] font-semibold text-[#9AA0A8] tabular-nums">
                  +{unmatchedCount} trang bị
                </span>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 text-[#E6E8EB]">
      {/* 1. Top Live Status Bar */}
      <section className="bg-[#22252A] border border-[#30343B] rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Game Process State */}
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#1B1D21] border border-[#30343B]">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                inGame ? 'bg-[#4ADE80]' : 'bg-[#74849A]'
              }`}
            />
            <span
              className={`text-xs font-semibold ${
                inGame ? 'text-[#4ADE80]' : 'text-[#9AA0A8]'
              }`}
            >
              {inGame ? 'Đang kết nối trận đấu TFT' : 'Chưa mở game Teamfight Tactics'}
            </span>
          </div>

          {/* Screen Recording Permission State */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1B1D21] border border-[#30343B] text-xs">
            {screenGranted ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
                <span className="text-[#9AA0A8]">Screen Recording:</span>
                <span className="font-semibold text-[#4ADE80]">Đã cấp</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-3.5 h-3.5 text-[#E06C75] shrink-0" />
                <span className="text-[#9AA0A8]">Screen Recording:</span>
                <span className="font-semibold text-[#E06C75]">Chưa cấp</span>
                <button
                  type="button"
                  onClick={onOpenScreenSettings}
                  className="ml-1 px-1.5 py-0.5 rounded-sm bg-[#E06C75] hover:bg-[#e57e86] text-[#111317] text-[10px] font-bold transition cursor-pointer"
                >
                  Cấp quyền
                </button>
              </>
            )}
          </div>

          {/* Current Phase */}
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-semibold ${phaseInfo.cls}`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>Pha: {phaseInfo.label}</span>
          </div>

          {/* Stage & Level */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1B1D21] border border-[#30343B] text-xs font-semibold tabular-nums">
            <span className="text-[#E6E8EB]">
              {telemetry?.stage ? `Vòng ${telemetry.stage}` : 'Vòng --'}
            </span>
            <span className="text-[#30343B]">•</span>
            <span className="text-[#F0A44E]">
              {telemetry?.level ? `Cấp ${telemetry.level}` : 'Cấp --'}
            </span>
          </div>
        </div>

        {/* Auto-Scan Toggle */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[#9AA0A8] tabular-nums">
            Cập nhật: {formatUpdatedTime(telemetry?.updatedAt || gameStatus?.lastScanAt)}
          </span>
          <button
            type="button"
            onClick={() => onToggleAutoScan(!autoScanEnabled)}
            className={`inline-flex items-center gap-2 px-2.5 py-1 rounded border text-xs font-semibold transition cursor-pointer ${
              autoScanEnabled
                ? 'bg-[#1B1D21] border-[#4ADE80]/50 text-[#4ADE80]'
                : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8]'
            }`}
          >
            <span>Auto-Scan</span>
            <span
              className={`px-1.5 py-0.5 rounded-sm text-[10px] font-extrabold ${
                autoScanEnabled
                  ? 'bg-[#4ADE80] text-[#111317]'
                  : 'bg-[#30343B] text-[#9AA0A8]'
              }`}
            >
              {autoScanEnabled ? 'BẬT' : 'TẮT'}
            </span>
          </button>
        </div>
      </section>

      {/* 2. Big Head-to-Head Win% Banner & Power Breakdown */}
      <section className="bg-[#22252A] border border-[#30343B] rounded-md p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30343B] pb-2.5">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-[#F0A44E]" />
            <h2 className="text-sm font-bold text-[#E6E8EB]">
              Tỉ Lệ Thắng Giao Tranh & Tương Quan Sức Mạnh
            </h2>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[#9AA0A8] tabular-nums">
            {confidencePct !== null && winRate !== null && (
              <span className="px-2 py-0.5 rounded bg-[#1B1D21] border border-[#30343B]">
                Độ tin cậy dữ liệu: <strong className="text-[#E6E8EB]">{confidencePct}%</strong>
              </span>
            )}
            <span>Tự động đọc trực tiếp từ trận TFT đang mở</span>
          </div>
        </div>

        {/* Big Win% Scoreboard */}
        <div className="bg-[#1B1D21] border border-[#30343B] rounded p-3.5 space-y-2.5">
          <div className="flex items-end justify-between gap-4 tabular-nums">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9AA0A8]">
                Đội Tôi — Tỉ lệ thắng
              </div>
              <div className={`text-3xl font-extrabold leading-none mt-1 ${winRateTextColor(winRate)}`}>
                {winRate !== null ? `${winRate.toFixed(1)}%` : '--.-%'}
              </div>
            </div>

            <div className="text-center pb-0.5">
              <span className="px-2 py-0.5 rounded bg-[#22252A] border border-[#30343B] text-[11px] font-bold text-[#9AA0A8]">
                VS
              </span>
            </div>

            <div className="text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9AA0A8]">
                Đội Địch — Tỉ lệ thắng
              </div>
              <div className="text-3xl font-extrabold leading-none mt-1 text-[#9AA0A8]">
                {enemyWinRate !== null ? `${enemyWinRate.toFixed(1)}%` : '--.-%'}
              </div>
            </div>
          </div>

          {/* Flat 2-side Win% Bar */}
          <div className="h-2.5 w-full rounded-sm bg-[#22252A] border border-[#30343B] overflow-hidden flex">
            <div
              className={`h-full transition-all duration-300 ${winRateBarColor(winRate)}`}
              style={{ width: `${winRate !== null ? Math.max(4, Math.min(96, winRate)) : 50}%` }}
            />
            <div className="h-full flex-1 bg-[#2A2E35]" />
          </div>
        </div>

        {/* 3-Row Power Breakdown: Đội Tôi vs Đội Địch */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {breakdownRows.map((row) => {
            const total = Math.max(0.01, row.myVal + row.enemyVal);
            const myShare =
              row.myVal === 0 && row.enemyVal === 0
                ? 50
                : Math.max(8, Math.min(92, (row.myVal / total) * 100));
            const diff = row.myVal - row.enemyVal;
            const diffColor =
              diff > 0.05
                ? 'text-[#4ADE80]'
                : diff < -0.05
                  ? 'text-[#E06C75]'
                  : 'text-[#9AA0A8]';

            return (
              <div
                key={row.key}
                className="bg-[#1B1D21] border border-[#30343B] rounded p-2.5 space-y-2 tabular-nums"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#E6E8EB]">{row.label}</span>
                  <span className={`text-[11px] font-bold ${diffColor}`}>
                    {diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}
                  </span>
                </div>

                <div className="flex items-baseline justify-between text-xs">
                  <div>
                    <span className="text-[10px] text-[#9AA0A8] mr-1">Đội Tôi</span>
                    <span className="font-bold text-[#E6E8EB]">{row.myVal.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="font-bold text-[#9AA0A8]">{row.enemyVal.toFixed(2)}</span>
                    <span className="text-[10px] text-[#9AA0A8] ml-1">Đội Địch</span>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-sm bg-[#22252A] border border-[#30343B] overflow-hidden flex">
                  <div
                    className={`h-full ${
                      diff >= 0 ? 'bg-[#4ADE80]' : 'bg-[#F0A44E]'
                    }`}
                    style={{ width: `${myShare}%` }}
                  />
                  <div className="h-full flex-1 bg-[#30343B]" />
                </div>

                <div className="flex items-center justify-between text-[10px] text-[#9AA0A8]">
                  <span>{row.mySub}</span>
                  <span>{row.enemySub}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Detected Augments on Screen (Conditional when augments detected) */}
      {augmentHits.length > 0 && (
        <section className="bg-[#22252A] border border-[#30343B] rounded-md p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#4ADE80]" />
              <h2 className="text-sm font-bold text-[#E6E8EB]">
                Gợi Ý Chọn Lõi Theo Bàn Cờ Hiện Tại
              </h2>
            </div>
            {telemetry?.stage && (
              <span className="px-2 py-0.5 rounded bg-[#1B1D21] border border-[#30343B] text-[11px] font-semibold text-[#9AA0A8] tabular-nums">
                Vòng {telemetry.stage}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {augmentHits.map((hit) => {
              const aug: AugmentStat = hit.augment;
              const isRecommended = hit.isRecommended ?? (bestAugApi === aug.apiName);
              const rarity = RARITY_LABEL[aug.rarity] || RARITY_LABEL.gold;
              const safeIcon = getSafeAugmentIconUrl(aug.iconUrl);

              return (
                <div
                  key={`${hit.slotIndex}_${aug.apiName}`}
                  className={`bg-[#1B1D21] rounded-md p-3 border flex flex-col justify-between gap-2.5 ${
                    isRecommended ? 'border-[#4ADE80]' : 'border-[#30343B]'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`w-7 h-7 rounded-sm flex items-center justify-center text-sm font-extrabold shrink-0 ${
                          TIER_BADGE[aug.tier] || TIER_BADGE.B
                        }`}
                      >
                        {aug.tier}
                      </span>

                      {safeIcon && (
                        <img
                          src={safeIcon}
                          alt={aug.name}
                          className="w-8 h-8 rounded-sm bg-[#22252A] border border-[#30343B] object-cover shrink-0"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[#E6E8EB] truncate">
                            {aug.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                          <span style={{ color: rarity.color }}>{rarity.label}</span>
                          {isRecommended && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#22252A] border border-[#4ADE80]/50 text-[#4ADE80] font-bold">
                              <Trophy className="w-2.5 h-2.5" />
                              KHUYÊN CHỌN
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {hit.fitReason && (
                      <div
                        className={`px-2 py-1 rounded-sm border text-[11px] font-semibold ${
                          isRecommended
                            ? 'bg-[#18191D] border-[#4ADE80]/40 text-[#4ADE80]'
                            : 'bg-[#18191D] border-[#30343B] text-[#9AA0A8]'
                        }`}
                      >
                        {hit.fitReason}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 tabular-nums">
                    <div className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase text-[#9AA0A8]">Thắng %</div>
                      <div className="text-xs font-bold text-[#F0C65E]">
                        {aug.winRate.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase text-[#9AA0A8]">Top 4%</div>
                      <div className="text-xs font-bold text-[#4ADE80]">
                        {aug.top4Rate.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-[#22252A] border border-[#30343B] rounded-sm px-2 py-1 text-center">
                      <div className="text-[9px] uppercase text-[#9AA0A8]">Hạng TB</div>
                      <div className={`text-xs font-bold ${placeTextColor(aug.avgPlacement)}`}>
                        #{aug.avgPlacement.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Side-by-Side Live Board Breakdown: Đội Hình Tôi vs Đội Hình Địch */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Đội Hình Tôi */}
        <section className="bg-[#22252A] border border-[#30343B] rounded-md p-3.5 space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30343B] pb-2.5">
            <h3 className="text-sm font-bold text-[#E6E8EB]">Đội Hình Tôi</h3>
            <span className="text-xs font-semibold text-[#9AA0A8] tabular-nums">
              {friendlyUnits.length} tướng • {myStarsTotal}★ • {myItemsTotal} trang bị
            </span>
          </div>

          {/* Inferred Meta Comp Badge */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {matchedComp && (
                <span
                  className={`w-6 h-6 rounded-sm flex items-center justify-center text-xs font-extrabold shrink-0 ${
                    TIER_BADGE[matchedComp.tier] || TIER_BADGE.B
                  }`}
                >
                  {matchedComp.tier}
                </span>
              )}
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-[#9AA0A8]">
                  Đội hình Meta nhận diện
                </div>
                <div className="text-xs font-bold text-[#E6E8EB] truncate">
                  {telemetry?.inferredCompName || 'Đang thu thập tín hiệu đội hình...'}
                </div>
              </div>
            </div>

            {telemetry?.inferredPlaystyle && (
              <span className="px-2 py-0.5 rounded bg-[#22252A] border border-[#30343B] text-[11px] font-semibold text-[#F0A44E] shrink-0">
                {telemetry.inferredPlaystyle}
              </span>
            )}
          </div>

          {/* Active Traits Chips */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#9AA0A8]">
              Tộc / Hệ Kích Hoạt ({activeTraits.length})
            </div>
            {activeTraits.length === 0 ? (
              <div className="bg-[#1B1D21] border border-[#30343B] rounded px-3 py-2 text-xs text-[#74849A]">
                Chưa ghi nhận mốc Tộc / Hệ kích hoạt trên sân.
              </div>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                {activeTraits.map((tr) => {
                  const meta =
                    traitLookup.byApi.get(tr.apiName) ||
                    traitLookup.byName.get(tr.name.toLowerCase());
                  const iconUrl = meta?.iconUrl || '';
                  return (
                    <div
                      key={`${tr.apiName}-${tr.numUnits}`}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-semibold ${
                        TRAIT_STYLE_COLORS[tr.style] || TRAIT_STYLE_COLORS[1]
                      }`}
                    >
                      {iconUrl && (
                        <img
                          src={iconUrl}
                          alt={tr.name}
                          className={`w-3.5 h-3.5 shrink-0 ${
                            iconUrl.includes('communitydragon')
                              ? 'invert brightness-200'
                              : 'brightness-110'
                          }`}
                        />
                      )}
                      <span className="tabular-nums font-bold">{tr.numUnits}</span>
                      <span>{meta?.name || tr.name}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Friendly Detected Units List */}
          <div className="space-y-1.5 flex-1">
            <div className="text-[11px] font-semibold text-[#9AA0A8]">
              Tướng & Trang Bị Trên Sân ({friendlyUnits.length})
            </div>
            {friendlyUnits.length === 0 ? (
              <div className="bg-[#1B1D21] border border-[#30343B] rounded px-3 py-6 text-center text-xs text-[#74849A]">
                {inGame
                  ? 'Đang chờ quét tướng đồng minh trên bàn cờ...'
                  : 'Mở game Teamfight Tactics trên macOS để tự động theo dõi bàn cờ.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {friendlyUnits.map((u, idx) => renderUnitRow(u, idx, 'Đồng minh'))}
              </div>
            )}
          </div>
        </section>

        {/* Đội Hình Địch */}
        <section className="bg-[#22252A] border border-[#30343B] rounded-md p-3.5 space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30343B] pb-2.5">
            <h3 className="text-sm font-bold text-[#E6E8EB]">Đội Hình Địch</h3>
            <span className="text-xs font-semibold text-[#9AA0A8] tabular-nums">
              {enemyUnits.length} tướng • {enemyStarsTotal}★ • {enemyItemsTotal} trang bị
            </span>
          </div>

          <div className="bg-[#1B1D21] border border-[#30343B] rounded px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wide text-[#9AA0A8]">
                Đối thủ đối đầu trên sân
              </div>
              <div className="text-xs font-bold text-[#E6E8EB]">
                {enemyUnits.length > 0
                  ? `Phát hiện ${enemyUnits.length} tướng địch đang giao tranh`
                  : 'Chỉ xuất hiện khi bước vào pha Giao tranh'}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-[#22252A] border border-[#30343B] text-[11px] font-semibold text-[#9AA0A8] tabular-nums">
              {enemyStarsTotal}★ tổng
            </span>
          </div>

          <div className="space-y-1.5 flex-1">
            <div className="text-[11px] font-semibold text-[#9AA0A8]">
              Tướng & Trang Bị Đội Địch ({enemyUnits.length})
            </div>
            {enemyUnits.length === 0 ? (
              <div className="bg-[#1B1D21] border border-[#30343B] rounded px-3 py-6 text-center text-xs text-[#74849A]">
                Chưa có tướng địch trên sân (đang ở pha Chuẩn bị hoặc ngoài trận đấu).
              </div>
            ) : (
              <div className="space-y-1.5">
                {enemyUnits.map((u, idx) => renderUnitRow(u, idx, 'Địch'))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
