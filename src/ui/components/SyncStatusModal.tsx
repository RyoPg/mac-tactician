import React, { useEffect, useState } from 'react';
import { ServerRegion, SyncProgress } from '../../engine/types';
import { ConfigResponse, updateSyncConfig, triggerSyncNow } from '../apiClient';
import { X, KeyRound, RefreshCw, Globe, Clock, Cloud, CheckCircle2, AlertTriangle } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  config: ConfigResponse | null;
  progress: SyncProgress;
  onConfigUpdated: (cfg: ConfigResponse) => void;
}

const ALL_REGIONS: Array<{ id: ServerRegion; label: string; desc: string }> = [
  { id: 'vn2', label: 'Việt Nam (VN2)', desc: 'Máy chủ Việt Nam' },
  { id: 'kr', label: 'Hàn Quốc (KR)', desc: 'Định hình Meta chuẩn' },
  { id: 'na1', label: 'Bắc Mỹ (NA1)', desc: 'Biến thể Flex Lv8/9' },
  { id: 'euw1', label: 'Tây Âu (EUW1)', desc: 'Cỡ mẫu Cao Thủ lớn' },
];

export const SyncStatusModal: React.FC<Props> = ({
  open,
  onClose,
  config,
  progress,
  onConfigUpdated,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [regions, setRegions] = useState<ServerRegion[]>(['vn2', 'kr']);
  const [intervalMin, setIntervalMin] = useState<number>(30);
  const [matchesPerCycle, setMatchesPerCycle] = useState<number>(45);
  const [remoteUrl, setRemoteUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (config) {
      setRegions(config.regions?.length ? config.regions : ['vn2', 'kr']);
      setIntervalMin(config.syncIntervalMinutes ?? 30);
      setMatchesPerCycle(config.matchesPerRegionCycle ?? 45);
      setRemoteUrl(config.remoteSnapshotUrl || '');
      setApiKeyInput('');
    }
  }, [config, open]);

  if (!open) return null;

  const toggleRegion = (r: ServerRegion) => {
    setRegions((prev) => {
      if (prev.includes(r)) {
        return prev.length > 1 ? prev.filter((x) => x !== r) : prev;
      }
      return [...prev, r];
    });
  };

  const handleSaveAndSync = async (runNow: boolean) => {
    setSaving(true);
    try {
      const updated = await updateSyncConfig({
        ...(apiKeyInput.trim() ? { riotApiKey: apiKeyInput.trim() } : {}),
        regions,
        syncIntervalMinutes: intervalMin,
        matchesPerRegionCycle: matchesPerCycle,
        remoteSnapshotUrl: remoteUrl.trim(),
        triggerSync: runNow,
      });
      onConfigUpdated(updated);
      setApiKeyInput('');
      if (!runNow) onClose();
    } finally {
      setSaving(false);
    }
  };

  const isBusy =
    progress.status === 'syncing_cdragon' ||
    progress.status === 'harvesting_riot' ||
    progress.status === 'clustering';

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-[#22252A] border border-[#30343B] rounded-md max-w-xl w-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#1F2227] border-b border-[#30343B]">
          <div>
            <h2 className="text-sm font-bold text-[#E6E8EB]">
              Cấu hình Riot API & Đồng bộ
            </h2>
            <p className="text-[11px] text-[#9AA0A8] mt-0.5">
              Quét trận Thách Đấu / Cao Thủ và cập nhật Meta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-[#2A2E35] text-[#9AA0A8] hover:text-[#E6E8EB] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 text-xs max-h-[78vh] overflow-y-auto">
          {/* Status Box */}
          <div className="bg-[#1B1D21] border border-[#30343B] rounded p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#E6E8EB] flex items-center gap-1.5">
                {progress.status === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#E06C75]" />
                ) : isBusy ? (
                  <RefreshCw className="w-3.5 h-3.5 text-[#F0A44E] animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#4ADE80]" />
                )}
                Trạng thái Engine
              </span>
              <span className="text-[#9AA0A8] tabular-nums">
                SQLite: <strong className="text-[#E6E8EB]">{progress.totalMatchesInDb}</strong> trận
              </span>
            </div>

            <div className="text-[#C7CCD2] leading-relaxed">{progress.message}</div>

            {isBusy && progress.targetMatchesThisRun > 0 && (
              <div className="w-full bg-[#30343B] h-1.5 rounded-sm overflow-hidden">
                <div
                  className="bg-[#F0A44E] h-full transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (progress.fetchedMatchesThisRun / progress.targetMatchesThisRun) * 100
                      )
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>

          {/* Riot API Key */}
          <div className="space-y-1.5">
            <label className="font-semibold text-[#E6E8EB] flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#F0A44E]" />
                Riot Games API Key
              </span>
              {config?.hasApiKey ? (
                <span className="text-[#4ADE80] font-medium">
                  Đã lưu: {config.maskedApiKey}
                </span>
              ) : (
                <span className="text-[#F0A44E]">Chưa nhập Key</span>
              )}
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                config?.hasApiKey
                  ? 'Nhập Key mới để thay đổi (RGAPI-...)'
                  : 'Dán mã RGAPI-... từ developer.riotgames.com'
              }
              className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#F0A44E] rounded px-3 py-1.5 text-[#E6E8EB] outline-none"
            />
            <p className="text-[11px] text-[#9AA0A8]">
              Lấy Development Key hoặc Personal API Key tại <strong>developer.riotgames.com</strong>.
            </p>
          </div>

          {/* Server Regions */}
          <div className="space-y-1.5">
            <label className="font-semibold text-[#E6E8EB] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#9AA0A8]" />
              Cụm máy chủ
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_REGIONS.map((r) => {
                const checked = regions.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRegion(r.id)}
                    className={`text-left p-2 rounded border transition cursor-pointer ${
                      checked
                        ? 'bg-[#2B2F36] border-[#F0A44E] text-[#E6E8EB]'
                        : 'bg-[#1B1D21] border-[#30343B] text-[#9AA0A8] hover:bg-[#2A2E35]'
                    }`}
                  >
                    <div className="font-semibold">{r.label}</div>
                    <div className="text-[10px] opacity-80">{r.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Schedule & Batch size */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <label className="font-semibold text-[#E6E8EB] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#4ADE80]" />
                Chu kỳ tự động
              </label>
              <select
                value={intervalMin}
                onChange={(e) => setIntervalMin(Number(e.target.value))}
                className="w-full bg-[#1B1D21] border border-[#30343B] rounded px-2.5 py-1.5 text-[#E6E8EB] outline-none focus:border-[#F0A44E]"
              >
                <option value={15} className="bg-[#22252A]">Mỗi 15 phút</option>
                <option value={30} className="bg-[#22252A]">Mỗi 30 phút</option>
                <option value={60} className="bg-[#22252A]">Mỗi 1 giờ</option>
                <option value={180} className="bg-[#22252A]">Mỗi 3 giờ</option>
                <option value={0} className="bg-[#22252A]">Thủ công</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-[#E6E8EB]">
                Số trận / máy chủ / chu kỳ
              </label>
              <select
                value={matchesPerCycle}
                onChange={(e) => setMatchesPerCycle(Number(e.target.value))}
                className="w-full bg-[#1B1D21] border border-[#30343B] rounded px-2.5 py-1.5 text-[#E6E8EB] outline-none focus:border-[#F0A44E]"
              >
                <option value={25} className="bg-[#22252A]">25 trận</option>
                <option value={45} className="bg-[#22252A]">45 trận</option>
                <option value={80} className="bg-[#22252A]">80 trận</option>
                <option value={140} className="bg-[#22252A]">140 trận</option>
              </select>
            </div>
          </div>

          {/* Optional Remote Cloud Snapshot URL */}
          <div className="space-y-1.5">
            <label className="font-semibold text-[#E6E8EB] flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-[#9AA0A8]" />
              Link Cloud comps.json (Tùy chọn)
            </label>
            <input
              type="text"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/<user>/<repo>/main/data/comps.json"
              className="w-full bg-[#1B1D21] border border-[#30343B] focus:border-[#F0A44E] rounded px-3 py-1.5 text-[#E6E8EB] outline-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 bg-[#1B1D21] border-t border-[#30343B] flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => triggerSyncNow(true)}
            className="px-2.5 py-1.5 rounded border border-[#30343B] bg-[#22252A] text-xs text-[#E6E8EB] hover:bg-[#2A2E35] disabled:opacity-50 cursor-pointer"
          >
            Làm mới ảnh CDragon
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndSync(false)}
              className="px-3 py-1.5 rounded bg-[#22252A] hover:bg-[#2A2E35] border border-[#30343B] text-xs text-[#E6E8EB] font-medium cursor-pointer"
            >
              Lưu cài đặt
            </button>
            <button
              type="button"
              disabled={saving || isBusy}
              onClick={() => handleSaveAndSync(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#F0A44E] hover:bg-[#F3B164] text-[#111317] text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              Lưu & Kéo dữ liệu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
