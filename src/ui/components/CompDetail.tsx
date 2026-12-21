import React, { useMemo, useState } from 'react';
import { ItemMeta, MetaComp } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { HexBoardPreview } from './HexBoardPreview';
import { Copy, Check, Pin, Sparkles, Shield, Swords, Share2, Hammer, ArrowRight } from 'lucide-react';

interface Props {
  comp: MetaComp;
  catalog?: CatalogResponse | null;
  onPinComp: (comp: MetaComp) => void;
  onOpenInBuilder?: (comp: MetaComp) => void;
}

const COST_TEXT_COLORS: Record<number, string> = {
  1: 'text-slate-300',
  2: 'text-[#34D399]',
  3: 'text-[#38BDF8]',
  4: 'text-fuchsia-300',
  5: 'text-[#F5B942]',
  7: 'text-cyan-300',
};

export const CompDetail: React.FC<Props> = ({ comp, catalog, onPinComp, onOpenInBuilder }) => {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const itemizedUnits = comp.units.filter(
    (u) => (u.isCarry || u.isMainTank) && u.bisItems.length > 0
  );

  const carouselComponents = useMemo(() => {
    if (!catalog?.items?.length && !catalog?.components?.length) return [];
    const itemByApi = new Map<string, ItemMeta>();
    for (const it of catalog?.items || []) itemByApi.set(it.apiName, it);
    const compByApi = new Map<string, ItemMeta>();
    for (const c of catalog?.components || []) compByApi.set(c.apiName, c);

    const counts = new Map<string, number>();
    for (const u of itemizedUnits) {
      const weight = u.isCarry ? 1.5 : 1.0;
      for (const bis of u.bisItems) {
        const recipe = itemByApi.get(bis.apiName)?.composition || [];
        for (const cid of recipe) {
          if (compByApi.has(cid)) {
            counts.set(cid, (counts.get(cid) ?? 0) + weight);
          }
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([cid]) => compByApi.get(cid)!)
      .filter(Boolean);
  }, [catalog, itemizedUnits]);

  const earlyCoreUnits = useMemo(() => {
    return [...comp.units]
      .filter((u) => u.cost <= 3)
      .sort((a, b) => a.cost - b.cost || b.frequency - a.frequency)
      .slice(0, 5);
  }, [comp.units]);

  const maxDist = Math.max(1, ...comp.placementDistribution);

  const copySummaryText = async () => {
    const unitText = comp.units
      .map((u) => `${u.name}${u.prioritizeThreeStar ? ' (3★)' : ''}`)
      .join(', ');
    const bisText = itemizedUnits
      .map((u) => `${u.name}: ${u.bisItems.map((i) => i.name).join(' + ')}`)
      .join(' | ');
    const summary = `[Tier ${comp.tier}] ${comp.name} (${comp.playstyle})\nĐội hình: ${unitText}\nĐồ chuẩn: ${bisText}`;
    await navigator.clipboard.writeText(summary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1800);
  };

  const copyPlannerCode = async () => {
    if (!comp.teamPlannerString) return;
    await navigator.clipboard.writeText(comp.teamPlannerString);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyShareUrl = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('comp', comp.id);
    await navigator.clipboard.writeText(url.toString());
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  return (
    <div className="border-t border-[#1F293B] bg-[#0E131D] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
      {/* Left 7 cols: Best in Slot & Flex Items breakdown */}
      <div className="lg:col-span-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold text-slate-200 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F5B942]" />
            Trang bị chuẩn (BIS) & Đồ thay thế
          </h4>
          <div className="flex items-center gap-1.5 flex-wrap">
            {comp.teamPlannerString && (
              <button
                type="button"
                onClick={copyPlannerCode}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 hover:bg-indigo-500/25 transition cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Đã chép mã!' : 'Mã Team Planner'}
              </button>
            )}
            <button
              type="button"
              onClick={copySummaryText}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#131926] border border-[#1F293B] text-slate-300 hover:text-slate-100 hover:border-slate-600 transition cursor-pointer"
            >
              {copiedSummary ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedSummary ? 'Đã sao chép!' : 'Chép tóm tắt'}
            </button>
            <button
              type="button"
              onClick={copyShareUrl}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#34D399]/10 border border-[#34D399]/25 text-[#34D399] hover:bg-[#34D399]/20 transition cursor-pointer"
            >
              {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              {copiedShare ? 'Đã chép link!' : 'Chia sẻ'}
            </button>
            {onOpenInBuilder && (
              <button
                type="button"
                onClick={() => onOpenInBuilder(comp)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#38BDF8]/10 border border-[#38BDF8]/25 text-[#38BDF8] hover:bg-[#38BDF8]/20 transition cursor-pointer"
              >
                <Hammer className="w-3.5 h-3.5" />
                Mở Xếp Đội Hình
              </button>
            )}
            {window.macMetaTft?.isElectron && (
              <button
                type="button"
                onClick={() => onPinComp(comp)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F5B942]/15 border border-[#F5B942]/30 text-[#F5B942] hover:bg-[#F5B942]/25 font-medium transition cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
                Ghim HUD
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          {itemizedUnits.map((u) => (
            <div
              key={u.apiName}
              className="flex flex-wrap items-center justify-between gap-3 bg-[#131926] border border-[#1F293B] rounded-lg p-3"
            >
              <div className="flex items-center gap-2.5 min-w-[150px]">
                {u.iconUrl ? (
                  <img
                    src={u.iconUrl}
                    alt={u.name}
                    className="w-9 h-9 rounded-md object-cover border border-[#1F293B]"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-md bg-slate-800" />
                )}
                <div>
                  <div className={`font-semibold text-sm ${COST_TEXT_COLORS[u.cost] || 'text-slate-100'}`}>
                    {u.name}
                    {u.prioritizeThreeStar && (
                      <span className="ml-1 text-[11px] text-[#F5B942]">★★★</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    {u.isCarry ? (
                      <>
                        <Swords className="w-3 h-3 text-[#FB7185]" /> Chủ lực sát thương
                      </>
                    ) : (
                      <>
                        <Shield className="w-3 h-3 text-[#38BDF8]" /> Chống chịu chính
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* BIS 3 items */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-[#F5B942]/90 font-medium">3 Đồ chuẩn:</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {u.bisItems.map((it) => (
                    <div
                      key={it.apiName}
                      title={`${it.name} — Hạng TB: #${it.avgPlacement} (${Math.round(it.frequency * 100)}% trận)`}
                      className="flex items-center gap-1.5 bg-[#0B0F17] border border-[#F5B942]/25 rounded-md px-2 py-1"
                    >
                      {it.iconUrl && (
                        <img src={it.iconUrl} alt={it.name} className="w-5 h-5 rounded" />
                      )}
                      <div>
                        <div className="text-slate-200 font-medium leading-tight">{it.name}</div>
                        <div className="text-[10px] text-[#34D399] tabular-nums">#{it.avgPlacement}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Alt items */}
              {u.altItems.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">Thay thế:</span>
                  {u.altItems.slice(0, 3).map((it) => (
                    <img
                      key={it.apiName}
                      src={it.iconUrl}
                      alt={it.name}
                      title={`${it.name} — Hạng TB: #${it.avgPlacement}`}
                      className="w-6 h-6 rounded border border-[#1F293B] opacity-85 hover:opacity-100 transition"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 4x7 Hexagonal Board Positioning Guide */}
        <HexBoardPreview comp={comp} />
      </div>

      {/* Right 5 cols: Placement Distribution #1..#8 & Unit Stats */}
      <div className="lg:col-span-5 bg-[#131926] border border-[#1F293B] rounded-lg p-3.5 flex flex-col justify-between space-y-3.5">
        <div>
          <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
            <span className="font-semibold text-slate-200 uppercase tracking-wider text-[11px]">
              Phân bố thứ hạng (Top 1 → Top 8)
            </span>
            <span className="text-slate-400 text-[11px] tabular-nums">
              Cấp TB: <strong className="text-slate-200">Lv.{comp.avgLevel}</strong> • Mẫu:{' '}
              <strong className="text-slate-200">{comp.sampleCount} bàn</strong>
            </span>
          </div>

          <div className="grid grid-cols-8 gap-1.5 items-end h-24 pt-2 px-1 tabular-nums">
            {comp.placementDistribution.map((cnt, idx) => {
              const heightPct = Math.max(6, Math.round((cnt / maxDist) * 100));
              const pct = comp.sampleCount > 0 ? Math.round((cnt / comp.sampleCount) * 100) : 0;
              const isTop1 = idx === 0;
              const isTop4 = idx < 4;
              const barColor = isTop1
                ? 'bg-[#F5B942]'
                : isTop4
                  ? 'bg-[#34D399]/80'
                  : 'bg-slate-600/75';

              return (
                <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] text-slate-400">{pct}%</span>
                  <div className="w-full bg-[#0B0F17] rounded-t h-16 flex items-end overflow-hidden">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t transition-all ${barColor}`}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      isTop4 ? 'text-slate-200' : 'text-slate-500'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Carousel Component Priority & Early Lv5 Core */}
        {(carouselComponents.length > 0 || earlyCoreUnits.length > 0) && (
          <div className="border-t border-[#1F293B] pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {carouselComponents.length > 0 && (
              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">
                  Mảnh đồ ưu tiên đi Chợ:
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {carouselComponents.map((c, idx) => (
                    <React.Fragment key={c.apiName}>
                      {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-500" />}
                      <div
                        title={c.name}
                        className="flex items-center gap-1 bg-[#0B0F17] border border-[#1F293B] rounded-md px-1.5 py-1"
                      >
                        {c.iconUrl && <img src={c.iconUrl} alt={c.name} className="w-4 h-4 rounded" />}
                        <span className="text-[10px] text-slate-200 font-medium">{c.name}</span>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}

            {earlyCoreUnits.length > 0 && (
              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">
                  Khung giữ máu đầu trận (Lv5):
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {earlyCoreUnits.map((u) => (
                    <div
                      key={u.apiName}
                      title={`${u.name} (${u.cost} vàng)`}
                      className="flex items-center gap-1 bg-[#0B0F17] border border-[#1F293B] rounded-md pr-1.5 overflow-hidden"
                    >
                      {u.iconUrl && <img src={u.iconUrl} alt={u.name} className="w-5 h-5 object-cover" />}
                      <span className="text-[10px] text-slate-200">{u.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Unit 3-star & presence quick chips */}
        <div className="border-t border-[#1F293B] pt-3">
          <div className="text-[11px] text-slate-400 mb-1.5">
            Tỷ lệ góp mặt & lên 3★ trong đội hình:
          </div>
          <div className="flex flex-wrap gap-1.5 tabular-nums">
            {comp.units.map((u) => (
              <span
                key={u.apiName}
                className="px-2 py-0.5 rounded bg-[#0B0F17] border border-[#1F293B] text-[11px] text-slate-300"
              >
                {u.name}: <strong className="text-slate-100">{Math.round(u.frequency * 100)}%</strong>
                {u.threeStarRate >= 0.2 && (
                  <span className="text-[#F5B942] ml-1">
                    (3★: {Math.round(u.threeStarRate * 100)}%)
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
