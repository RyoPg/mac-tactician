import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { MetaSyncOrchestrator } from '../engine/scheduler';
import { SyncConfig } from '../engine/types';
import { buildExplorerDataset } from '../engine/verifiedAnalytics';

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  return (raw ? JSON.parse(raw) : {}) as T;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export interface LocalApiServer {
  server: http.Server;
  orchestrator: MetaSyncOrchestrator;
  port: number;
  close: () => Promise<void>;
}

export async function startLocalApiServer(options: {
  dataDir: string;
  staticDistDir?: string;
  port?: number;
}): Promise<LocalApiServer> {
  const port = options.port ?? Number(process.env.API_PORT || 4577);
  const orchestrator = new MetaSyncOrchestrator(options.dataDir);

  // Ensure initial snapshot exists (from DB or CommunityDragon bootstrap) & start periodic background sync
  orchestrator.ensureInitialSnapshot().catch((err) => {
    console.error('[Engine] Initial snapshot error:', err);
  });
  orchestrator.startSchedule();

  const sseClients = new Set<http.ServerResponse>();

  const broadcastSse = (event: string, data: unknown) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(msg);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  orchestrator.on('progress', (progress) => broadcastSse('progress', progress));
  orchestrator.on('snapshot', (snapshot) => broadcastSse('snapshot', snapshot));

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const pathname = urlObj.pathname;

    try {
      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          progress: orchestrator.getProgress(),
        });
        return;
      }

      if (pathname === '/api/comps' && req.method === 'GET') {
        const snapshot = await orchestrator.ensureInitialSnapshot();
        sendJson(res, 200, snapshot);
        return;
      }

      if (pathname === '/api/augments' && req.method === 'GET') {
        const snapshot = await orchestrator.ensureInitialSnapshot();
        sendJson(res, 200, {
          setNumber: snapshot.setNumber,
          setName: snapshot.setName,
          patchVersion: snapshot.patchVersion,
          generatedAt: snapshot.generatedAt,
          augments: snapshot.augments || [],
        });
        return;
      }

      if (pathname === '/api/explorer' && req.method === 'GET') {
        const prebuiltPath = path.join(options.dataDir, 'explorer_boards.json');
        if (fs.existsSync(prebuiltPath)) {
          const raw = fs.readFileSync(prebuiltPath, 'utf-8');
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          });
          res.end(raw);
          return;
        }
        const cfg = orchestrator.getConfig();
        const { matches, latestPatch } = orchestrator
          .getStorage()
          .getRecentRankedMatches(cfg.regions, cfg.rollingHoursWindow);
        sendJson(res, 200, buildExplorerDataset(matches, latestPatch));
        return;
      }

      if (pathname === '/api/catalog' && req.method === 'GET') {
        const snap = orchestrator.getStorage().getLatestSnapshot();
        const db = await orchestrator.getCDragon().getDatabase(false, snap?.setNumber);
        const allItems = Object.values(db.items);
        const craftableItems = allItems.filter(
          (it) => it.isCraftable && !it.isRadiant && !it.isArtifact
        );
        const componentIds = new Set<string>();
        for (const it of craftableItems) {
          for (const cid of it.composition || []) componentIds.add(cid);
        }
        const components = allItems.filter((it) => componentIds.has(it.apiName));
        const playableChamps = Object.values(db.champions).filter(
          (c) => c.cost >= 1 && c.cost <= 7 && !c.apiName.toLowerCase().includes('dummy')
        );
        sendJson(res, 200, {
          setNumber: db.activeSetNumber,
          setName: db.activeSetName,
          champions: playableChamps.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name)),
          traits: Object.values(db.traits).sort((a, b) => a.name.localeCompare(b.name)),
          items: craftableItems.sort((a, b) => a.name.localeCompare(b.name)),
          components,
        });
        return;
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        const cfg = orchestrator.getConfig();
        sendJson(res, 200, {
          ...cfg,
          hasApiKey: Boolean(cfg.riotApiKey.trim()),
          maskedApiKey: cfg.riotApiKey
            ? `${cfg.riotApiKey.slice(0, 8)}...${cfg.riotApiKey.slice(-4)}`
            : '',
        });
        return;
      }

      if (pathname === '/api/config' && (req.method === 'PUT' || req.method === 'POST')) {
        const body = await readJsonBody<Partial<SyncConfig> & { triggerSync?: boolean }>(req);
        const { triggerSync, ...cfgPatch } = body;
        // If user leaves riotApiKey untouched as undefined, preserve stored key
        if (cfgPatch.riotApiKey === undefined) {
          delete cfgPatch.riotApiKey;
        }
        const updated = await orchestrator.updateConfig(cfgPatch);
        if (triggerSync) {
          orchestrator
            .runSyncCycle({ forceBootstrapIfNoKey: true })
            .catch(() => {});
        }
        sendJson(res, 200, {
          ...updated,
          hasApiKey: Boolean(updated.riotApiKey.trim()),
          maskedApiKey: updated.riotApiKey
            ? `${updated.riotApiKey.slice(0, 8)}...${updated.riotApiKey.slice(-4)}`
            : '',
        });
        return;
      }

      if (pathname === '/api/sync' && req.method === 'POST') {
        const body = await readJsonBody<{ forceRefreshCDragon?: boolean }>(req).catch(
          () => ({ forceRefreshCDragon: false })
        );
        // Trigger asynchronously and stream updates via SSE; also return accepted immediately
        orchestrator
          .runSyncCycle({
            forceBootstrapIfNoKey: true,
            forceRefreshCDragon: Boolean(body.forceRefreshCDragon),
          })
          .catch(() => {});
        sendJson(res, 202, {
          started: true,
          progress: orchestrator.getProgress(),
        });
        return;
      }

      if (pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
        res.write(`event: progress\ndata: ${JSON.stringify(orchestrator.getProgress())}\n\n`);
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      // Optional static file serving for packaged production build
      if (options.staticDistDir && fs.existsSync(options.staticDistDir)) {
        const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        let filePath = path.join(options.staticDistDir, safeRel);
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(options.staticDistDir, 'index.html');
        }
        if (fs.existsSync(filePath)) {
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          });
          fs.createReadStream(filePath).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err: any) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  return {
    server,
    orchestrator,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const c of sseClients) {
          try {
            c.end();
          } catch {}
        }
        sseClients.clear();
        server.close(() => {
          orchestrator.getStorage().close();
          resolve();
        });
      }),
  };
}
