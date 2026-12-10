import path from 'node:path';
import { MetaSyncOrchestrator } from './scheduler';
import { ServerRegion } from './types';

async function main() {
  const dataDir = process.env.META_DATA_DIR || path.resolve(process.cwd(), 'data');
  const orchestrator = new MetaSyncOrchestrator(dataDir);

  // Allow overriding settings via CLI env vars (useful for GitHub Actions & launchd)
  if (process.env.RIOT_API_KEY) {
    const envRegions = process.env.META_REGIONS
      ? (process.env.META_REGIONS.split(',').map((s) => s.trim()) as ServerRegion[])
      : undefined;
    const perCycle = process.env.MATCHES_PER_REGION
      ? Number(process.env.MATCHES_PER_REGION)
      : undefined;

    await orchestrator.updateConfig({
      riotApiKey: process.env.RIOT_API_KEY,
      ...(envRegions ? { regions: envRegions } : {}),
      ...(perCycle ? { matchesPerRegionCycle: perCycle } : {}),
    });
  }

  orchestrator.on('progress', (p) => {
    if (p.status !== 'idle') {
      console.log(`[${new Date().toISOString()}] [${p.status}] ${p.message}`);
    }
  });

  try {
    const snap = await orchestrator.runSyncCycle({ forceBootstrapIfNoKey: true });
    console.log(
      `Hoàn tất đồng bộ! Nguồn: ${snap.dataSource} | Mùa ${snap.setNumber} | Patch ${snap.patchVersion} | Số bài Meta: ${snap.comps.length} | Số Lõi: ${snap.augments?.length ?? 0}`
    );
  } catch (err: any) {
    const msg = String(err?.message || err);
    const isAuthExpired =
      msg.includes('Riot API Key') || msg.includes('HTTP 401') || msg.includes('HTTP 403');
    const existing = orchestrator.getStorage().getLatestSnapshot();

    if (isAuthExpired && process.env.GITHUB_ACTIONS === 'true' && existing && existing.comps.length > 0) {
      console.log(
        '::warning::Riot API Key trong GitHub Secret RIOT_API_KEY đã hết hạn 24h (HTTP 401/403). Giữ nguyên data/comps.json gần nhất. Hãy cập nhật lại Secret RIOT_API_KEY trong Settings → Secrets and variables → Actions.'
      );
      orchestrator.getStorage().close();
      process.exit(0);
    }
    orchestrator.getStorage().close();
    throw err;
  }

  orchestrator.getStorage().close();
  process.exit(0);
}

main().catch((err) => {
  console.error('Lỗi chạy cliSync:', err);
  process.exit(1);
});
