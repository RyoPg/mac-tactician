import React, { useMemo, useState } from 'react';
import { ItemMeta, MetaComp } from '../../engine/types';
import { CatalogResponse } from '../apiClient';
import { HexBoardPreview } from './HexBoardPreview';
import { Copy, Check, Pin, Shield, Swords, Share2, Hammer, ArrowRight } from 'lucide-react';

interface Props {
  comp: MetaComp;
  catalog?: CatalogResponse | null;
  onPinComp: (comp: MetaComp) => void;
  onOpenInBuilder?: (comp: MetaComp) => void;
}

const COST_TEXT_COLORS: Record<number, string> = {
  1: 'text-[#C7CCD2]',
  2: 'text-[#4ADE80]',
  3: 'text-[#38BDF8]',
  4: 'text-[#C678DD]',
  5: 'text-[#F0C65E]',
  7: 'text-[#56B6C2]',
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
    <div className="border-t border-[#30343B] bg-[#1B1D21] p-3.5 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
      {/* Left 7 cols: BIS Items & 4x7 Hex Board */}
      <div className="lg:col-span-7 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-[#E6E8EB] uppercase tracking-wider text-[11px]">
            Trang bị chuẩn (BIS)
          </h4>
          <div className="flex items-center gap-1.5 flex-wrap">
            {comp.teamPlannerString && (
              <button
                type="button"
                onClick={copyPlannerCode}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[#22252A] border border-[#30343B] text-[#E6E8EB] hover:bg-[#2A2E35] transition cursor-pointer"
              >
                {copiedCode ? (
                  <Check className="w-3 h-3 text-[#4ADE80]" />
                ) : (
                  <Copy className="w-3 h-3 text-[#9AA0A8]" />
                )}
                {copiedCode ? 'Đã chép' : 'Mã Planner'}
              </button>
            )}
            <button
              type="button"
              onClick={copySummaryText}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#22252A] border border-[#30343B] text-[#E6E8EB] hover:bg-[#2A2E35] transition cursor-pointer"
            >
              {copiedSummary ? (
                <Check className="w-3 h-3 text-[#4ADE80]" />
              ) : (
                <Copy className="w-3 h-3 text-[#9AA0A8]" />
              )}
              {copiedSummary ? 'Đã chép' : 'Chép'}
            </button>
            <button
              type="button"
              onClick={copyShareUrl}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#22252A] border border-[#30343B] text-[#4ADE80] hover:bg-[#2A2E35] transition cursor-pointer"
            >
              {copiedShare ? <Check className="w-3 h-3" /> : <Share2 className="w-3 h-3" />}
              {copiedShare ? 'Đã chép' : 'Chia sẻ'}
            </button>
            {onOpenInBuilder && (
              <button
                type="button"
                onClick={() => onOpenInBuilder(comp)}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[#22252A] border border-[#30343B] text-[#F0A44E] hover:bg-[#2A2E35] transition cursor-pointer"
              >
                <Hammer className="w-3 h-3" />
                Xếp bài
              </button>
            )}
            {window.macMetaTft?.isElectron && (
              <button
                type="button"
                onClick={() => onPinComp(comp)}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[#F0A44E] text-[#111317] font-semibold hover:bg-[#F3B164] transition cursor-pointer"
              >
                <Pin className="w-3 h-3" />
                Ghim HUD
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          {itemizedUnits.map((u) => (
            <div
              key={u.apiName}
              className="flex flex-wrap items-center justify-between gap-2.5 bg-[#22252A] border border-[#30343B] rounded px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-[140px]">
                {u.iconUrl ? (
                  <img
                    src={u.iconUrl}
                    alt={u.name}
                    className="w-8 h-8 rounded-[4px] object-cover border border-[#30343B]"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-[4px] bg-[#1B1D21] border border-[#30343B]" />
                )}
                <div>
                  <div className={`font-semibold text-xs ${COST_TEXT_COLORS[u.cost] || 'text-[#E6E8EB]'}`}>
                    {u.name}
                    {u.prioritizeThreeStar && (
                      <span className="ml-1 text-[10px] text-[#F0C65E]">★★★</span>
                    )}
                  </div>
                  <div className="text-[10px] text-[#9AA0A8] flex items-center gap-1">
                    {u.isCarry ? (
                      <>
                        <Swords className="w-3 h-3 text-[#E06C75]" /> Chủ lực
                      </>
                    ) : (
                      <>
                        <Shield className="w-3 h-3 text-[#74849A]" /> Chống chịu
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* BIS items */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {u.bisItems.map((it) => (
                  <div
                    key={it.apiName}
                    title={`${it.name} — Hạng TB: ${it.avgPlacement.toFixed(2)} (${Math.round(it.frequency * 100)}%)`}
                    className="flex items-center gap-1.5 bg-[#1B1D21] border border-[#30343B] rounded px-1.5 py-1"
                  >
                    {it.iconUrl && (
                      <img src={it.iconUrl} alt={it.name} className="w-5 h-5 rounded-[2px]" />
                    )}
                    <div>
                      <div className="text-[11px] text-[#E6E8EB] font-medium leading-tight">
                        {it.name}
                      </div>
                      <div className="text-[10px] text-[#4ADE80] tabular-nums leading-tight">
                        {it.avgPlacement.toFixed(2)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Alt items */}
              {u.altItems.length > 0 && (
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-[#9AA0A8]">Thay thế:</span>
                  {u.altItems.slice(0, 3).map((it) => (
                    <img
                      key={it.apiName}
                      src={it.iconUrl}
                      alt={it.name}
                      title={`${it.name} — ${it.avgPlacement.toFixed(2)}`}
                      className="w-5 h-5 rounded-[2px] border border-[#30343B] opacity-85 hover:opacity-100"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 4x7 Hexagonal Board Positioning */}
        <HexBoardPreview comp={comp} />
      </div>

      {/* Right 5 cols: Placement Distribution #1..#8 & Unit Stats */}
      <div className="lg:col-span-5 bg-[#22252A] border border-[#30343B] rounded p-3 flex flex-col justify-between space-y-3">
        <div>
          <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
            <span className="font-bold text-[#E6E8EB] uppercase tracking-wider text-[11px]">
              Phân bố thứ hạng (#1 → #8)
            </span>
            <span className="text-[#9AA0A8] text-[11px] tabular-nums">
              Cấp TB: <strong className="text-[#E6E8EB]">Lv.{comp.avgLevel}</strong> •{' '}
              <strong className="text-[#E6E8EB]">{comp.sampleCount}</strong> mẫu
            </span>
          </div>

          <div className="grid grid-cols-8 gap-1.5 items-end h-24 pt-2 px-1 tabular-nums">
            {comp.placementDistribution.map((cnt, idx) => {
              const heightPct = Math.max(6, Math.round((cnt / maxDist) * 100));
              const pct = comp.sampleCount > 0 ? Math.round((cnt / comp.sampleCount) * 100) : 0;
              const isTop1 = idx === 0;
              const isTop4 = idx < 4;
              const barColor = isTop1
                ? 'bg-[#F0C65E]'
                : isTop4
                  ? 'bg-[#4ADE80]'
                  : 'bg-[#74849A]/75';

              return (
                <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] text-[#9AA0A8]">{pct}%</span>
                  <div className="w-full bg-[#1B1D21] rounded-t-[2px] h-16 flex items-end overflow-hidden border border-[#30343B]">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full transition-all ${barColor}`}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-semibold ${
                      isTop4 ? 'text-[#E6E8EB]' : 'text-[#9AA0A8]'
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
          <div className="border-t border-[#30343B] pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {carouselComponents.length > 0 && (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9AA0A8] mb-1.5">
                  Ưu tiên mảnh đồ
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {carouselComponents.map((c, idx) => (
                    <React.Fragment key={c.apiName}>
                      {idx > 0 && <ArrowRight className="w-3 h-3 text-[#74849A]" />}
                      <div
                        title={c.name}
                        className="flex items-center gap-1 bg-[#1B1D21] border border-[#30343B] rounded px-1.5 py-0.5"
                      >
                        {c.iconUrl && (
                          <img src={c.iconUrl} alt={c.name} className="w-4 h-4 rounded-[2px]" />
                        )}
                        <span className="text-[10px] text-[#E6E8EB] font-medium">{c.name}</span>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}

            {earlyCoreUnits.length > 0 && (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9AA0A8] mb-1.5">
                  Khung đầu trận (Lv5)
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {earlyCoreUnits.map((u) => (
                    <div
                      key={u.apiName}
                      title={`${u.name} (${u.cost}g)`}
                      className="flex items-center gap-1 bg-[#1B1D21] border border-[#30343B] rounded pr-1.5 overflow-hidden"
                    >
                      {u.iconUrl && (
                        <img src={u.iconUrl} alt={u.name} className="w-5 h-5 object-cover" />
                      )}
                      <span className="text-[10px] text-[#E6E8EB]">{u.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Unit 3-star & presence quick chips */}
        <div className="border-t border-[#30343B] pt-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9AA0A8] mb-1.5">
            Tỷ lệ góp mặt & 3★
          </div>
          <div className="flex flex-wrap gap-1 tabular-nums">
            {comp.units.map((u) => (
              <span
                key={u.apiName}
                className="px-1.5 py-0.5 rounded bg-[#1B1D21] border border-[#30343B] text-[10px] text-[#C7CCD2]"
              >
                {u.name}: <strong className="text-[#E6E8EB]">{Math.round(u.frequency * 100)}%</strong>
                {u.threeStarRate >= 0.2 && (
                  <span className="text-[#F0C65E] ml-1">
                    3★:{Math.round(u.threeStarRate * 100)}%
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
