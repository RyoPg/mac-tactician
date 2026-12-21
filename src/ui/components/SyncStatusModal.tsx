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
  { id: 'vn2', label: 'Việt Nam (VN2)', desc: 'Sát lối đánh máy chủ Việt Nam' },
  { id: 'kr', label: 'Hàn Quốc (KR)', desc: 'Máy chủ định hình Meta chuẩn nhất' },
  { id: 'na1', label: 'Bắc Mỹ (NA1)', desc: 'Nhiều biến thể Flex Lv8/Lv9' },
  { id: 'euw1', label: 'Tây Âu (EUW1)', desc: 'Cỡ mẫu trận Cao Thủ lớn' },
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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#131926] border border-[#1F293B] rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F293B]">
          <div>
            <h2 className="text-base font-bold text-slate-50">
              Cấu hình Riot API & Đồng bộ
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Tự động quét trận Thách Đấu / Cao Thủ mới nhất và cập nhật Meta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#192132] text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs max-h-[78vh] overflow-y-auto">
          {/* Live Status Box */}
          <div className="bg-[#0B0F17] border border-[#1F293B] rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                {progress.status === 'error' ? (
                  <AlertTriangle className="w-4 h-4 text-[#FB7185]" />
                ) : isBusy ? (
                  <RefreshCw className="w-4 h-4 text-[#F5B942] animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
                )}
                Trạng thái Engine
              </span>
              <span className="text-slate-400 tabular-nums">
                Kho SQLite: <strong className="text-slate-200">{progress.totalMatchesInDb}</strong> trận đã lưu
              </span>
            </div>

            <div className="text-slate-300 leading-relaxed">{progress.message}</div>

            {isBusy && progress.targetMatchesThisRun > 0 && (
              <div className="w-full bg-[#1F293B] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-[#F5B942] to-[#34D399] h-full transition-all"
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
            <label className="font-semibold text-slate-200 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#F5B942]" />
                Riot Games API Key (Miễn phí)
              </span>
              {config?.hasApiKey ? (
                <span className="text-[#34D399] font-medium">
                  Đã lưu: {config.maskedApiKey}
                </span>
              ) : (
                <span className="text-[#F5B942]">Chưa nhập Key (Chế độ Demo)</span>
              )}
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                config?.hasApiKey
                  ? 'Nhập Key mới nếu muốn thay đổi (RGAPI-...)'
                  : 'Dán mã RGAPI-... lấy từ developer.riotgames.com'
              }
              className="w-full bg-[#0B0F17] border border-[#1F293B] focus:border-[#F5B942]/60 rounded-lg px-3 py-2 text-slate-100 outline-none"
            />
            <p className="text-[11px] text-slate-400">
              Đăng nhập <strong>developer.riotgames.com</strong> để lấy Development Key (test ngay) hoặc xin{' '}
              <strong>Personal API Key</strong> (dùng vĩnh viễn không hết hạn cho cá nhân).
            </p>
          </div>

          {/* Server Regions */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              Cụm máy chủ lấy mẫu Thách Đấu / Đại Cao Thủ
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ALL_REGIONS.map((r) => {
                const checked = regions.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRegion(r.id)}
                    className={`text-left p-2.5 rounded-lg border transition cursor-pointer ${
                      checked
                        ? 'bg-[#F5B942]/10 border-[#F5B942]/60 text-slate-100'
                        : 'bg-[#0B0F17] border-[#1F293B] text-slate-400 hover:border-slate-600'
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#34D399]" />
                Chu kỳ tự động cập nhật
              </label>
              <select
                value={intervalMin}
                onChange={(e) => setIntervalMin(Number(e.target.value))}
                className="w-full bg-[#0B0F17] border border-[#1F293B] rounded-lg px-3 py-2 text-slate-100 outline-none"
              >
                <option value={15}>Mỗi 15 phút</option>
                <option value={30}>Mỗi 30 phút (Khuyên dùng)</option>
                <option value={60}>Mỗi 1 giờ</option>
                <option value={180}>Mỗi 3 giờ</option>
                <option value={0}>Chỉ cập nhật thủ công</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-200">
                Số trận mới mỗi máy chủ / chu kỳ
              </label>
              <select
                value={matchesPerCycle}
                onChange={(e) => setMatchesPerCycle(Number(e.target.value))}
                className="w-full bg-[#0B0F17] border border-[#1F293B] rounded-lg px-3 py-2 text-slate-100 outline-none"
              >
                <option value={25}>25 trận (~30 giây)</option>
                <option value={45}>45 trận (~1 phút - Cân bằng)</option>
                <option value={80}>80 trận (~2.5 phút - Mẫu sâu)</option>
                <option value={140}>140 trận (~5 phút)</option>
              </select>
            </div>
          </div>

          {/* Optional Remote Cloud Snapshot URL */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-indigo-400" />
              Link Cloud `comps.json` từ GitHub Actions (Tùy chọn)
            </label>
            <input
              type="text"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/<user>/<repo>/main/data/comps.json"
              className="w-full bg-[#0B0F17] border border-[#1F293B] rounded-lg px-3 py-2 text-slate-100 outline-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-[#0E131D] border-t border-[#1F293B] flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => triggerSyncNow(true)}
            className="px-3 py-2 rounded-lg border border-[#1F293B] text-xs text-slate-300 hover:bg-[#192132] disabled:opacity-50 cursor-pointer"
          >
            Làm mới ảnh & tướng CDragon
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndSync(false)}
              className="px-3.5 py-2 rounded-lg bg-[#192132] hover:bg-[#1F293B] border border-[#1F293B] text-xs text-slate-200 font-medium cursor-pointer"
            >
              Lưu cài đặt
            </button>
            <button
              type="button"
              disabled={saving || isBusy}
              onClick={() => handleSaveAndSync(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F5B942] hover:bg-[#F7C55F] text-[#0B0F17] text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              Lưu & Kéo dữ liệu ngay
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
