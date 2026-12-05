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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#121722] border border-slate-700/80 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Trung tâm Dữ liệu Đội hình Liên tục (Riot API & Auto-Sync)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Tự động quét trận Thách Đấu / Cao Thủ mới nhất và gom cụm thành bảng Meta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs max-h-[78vh] overflow-y-auto">
          {/* Live Status Box */}
          <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                {progress.status === 'error' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                ) : isBusy ? (
                  <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                )}
                Trạng thái Engine
              </span>
              <span className="text-slate-400">
                Kho SQLite: <strong className="text-slate-200">{progress.totalMatchesInDb}</strong> trận đã lưu
              </span>
            </div>

            <div className="text-slate-300 leading-relaxed">{progress.message}</div>

            {isBusy && progress.targetMatchesThisRun > 0 && (
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-amber-500 to-emerald-400 h-full transition-all"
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
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                Riot Games API Key (Miễn phí)
              </span>
              {config?.hasApiKey ? (
                <span className="text-emerald-400 font-medium">
                  Đã lưu: {config.maskedApiKey}
                </span>
              ) : (
                <span className="text-amber-300">Chưa nhập Key (Đang chạy chế độ Demo)</span>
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
              className="w-full bg-[#0b0e14] border border-slate-700 focus:border-amber-500 rounded-lg px-3 py-2 text-slate-100 outline-none"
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
                        ? 'bg-amber-500/15 border-amber-500/70 text-slate-100'
                        : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:border-slate-700'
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
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                Chu kỳ tự động cập nhật
              </label>
              <select
                value={intervalMin}
                onChange={(e) => setIntervalMin(Number(e.target.value))}
                className="w-full bg-[#0b0e14] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none"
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
                className="w-full bg-[#0b0e14] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none"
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
              className="w-full bg-[#0b0e14] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-[#0d111a] border-t border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => triggerSyncNow(true)}
            className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            Làm mới ảnh & tướng CDragon
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndSync(false)}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
            >
              Lưu cài đặt
            </button>
            <button
              type="button"
              disabled={saving || isBusy}
              onClick={() => handleSaveAndSync(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-bold disabled:opacity-50 cursor-pointer"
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
