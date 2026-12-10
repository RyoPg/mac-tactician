import path from 'node:path';
import { startLocalApiServer } from './localApi';

async function main() {
  const dataDir = process.env.META_DATA_DIR || path.resolve(process.cwd(), 'data');
  const staticDistDir = path.resolve(process.cwd(), 'dist');
  const api = await startLocalApiServer({
    dataDir,
    staticDistDir,
    port: Number(process.env.API_PORT || 4577),
  });

  console.log(`[Mac Tactician Server] Đang chạy tại http://127.0.0.1:${api.port}`);

  const shutdown = async () => {
    await api.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Không thể khởi động Local API Server:', err);
  process.exit(1);
});
