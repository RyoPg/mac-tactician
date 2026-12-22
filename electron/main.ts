import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LocalApiServer, startLocalApiServer } from '../src/server/localApi';
import { TftGameWatcher } from './tftGameWatcher';

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverProc: ChildProcess | null = null;
let embeddedServer: LocalApiServer | null = null;
let gameWatcher: TftGameWatcher | null = null;
let isClickThrough = true;
let latestPinnedComp: unknown = null;
let latestTelemetry: unknown = null;
let latestAugmentHits: unknown[] = [];
let latestCombat: unknown = null;
let isQuitting = false;
let hasActiveAugments = false;
let hasActiveCombat = false;

const API_PORT = Number(process.env.API_PORT || 4577);
const IS_DEV = process.env.NODE_ENV !== 'production' && !app.isPackaged;

function findSystemNodeBinary(): string {
  const candidates = [
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    process.env.NODE_BINARY || '',
    'node',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'node' || fs.existsSync(bin)) return bin;
  }
  return 'node';
}

async function isApiHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${API_PORT}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function resolveWritableDataDir(projectRoot: string): string {
  if (!app.isPackaged) {
    return path.join(projectRoot, 'data');
  }
  const userDataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(userDataDir, { recursive: true });

  // Migrate data from legacy mac-metatft folder if upgrading to Mac Tactician
  const legacyDir = path.join(path.dirname(app.getPath('userData')), 'mac-metatft', 'data');
  for (const fname of ['metatft.sqlite', 'comps.json', 'cdragon_cache_parsed_v3.json']) {
    const src = path.join(legacyDir, fname);
    const dst = path.join(userDataDir, fname);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try {
        fs.copyFileSync(src, dst);
      } catch {}
    }
  }

  // Seed or upgrade bundled data files (comps.json, catalog.json, explorer_boards.json, vision_templates.json) when app bundle has newer snapshot
  for (const fname of ['comps.json', 'catalog.json', 'explorer_boards.json', 'vision_templates.json']) {
    const bundledFile = path.join(process.resourcesPath, 'data', fname);
    const targetFile = path.join(userDataDir, fname);
    if (!fs.existsSync(bundledFile)) continue;
    try {
      const shouldCopy =
        !fs.existsSync(targetFile) ||
        fs.statSync(bundledFile).mtimeMs > fs.statSync(targetFile).mtimeMs;
      if (shouldCopy) {
        fs.copyFileSync(bundledFile, targetFile);
      }
    } catch {
      // Non-fatal
    }
  }
  return userDataDir;
}

async function ensureBackendRunning(): Promise<void> {
  if (await isApiHealthy()) return;

  // __dirname is <projectRoot>/dist-electron/electron
  const projectRoot = path.resolve(__dirname, '..', '..');
  const dataDir = resolveWritableDataDir(projectRoot);
  const staticDistDir = path.join(projectRoot, 'dist');

  // Prefer isolated Node 24+ child process for SQLite (avoids Electron 35 experimental node:sqlite crash)
  const standaloneJs = path.resolve(__dirname, '..', 'src', 'server', 'standalone.js');
  const nodeBin = findSystemNodeBinary();

  if (fs.existsSync(standaloneJs) && !standaloneJs.includes('.asar')) {
    serverProc = spawn(nodeBin, [standaloneJs], {
      cwd: projectRoot,
      env: {
        ...process.env,
        API_PORT: String(API_PORT),
        META_DATA_DIR: dataDir,
      },
      stdio: 'ignore',
    });

    for (let i = 0; i < 20; i++) {
      if (await isApiHealthy()) return;
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  // Fallback to in-process API server if external node is unavailable
  try {
    embeddedServer = await startLocalApiServer({
      dataDir,
      staticDistDir: fs.existsSync(staticDistDir) ? staticDistDir : undefined,
      port: API_PORT,
    });
  } catch (err) {
    console.error('[Electron] Embedded API server failed:', err);
  }
}

function getAppUrl(hash = ''): string {
  const suffix = hash ? `#${hash}` : '';
  if (IS_DEV) {
    return `http://127.0.0.1:5173/${suffix}`;
  }
  return `http://127.0.0.1:${API_PORT}/${suffix}`;
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#18191D',
    title: 'Mac Tactician — Trợ lý Đấu Trường Chân Lý cho macOS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(getAppUrl());

  mainWindow.on('close', (e) => {
    if (!isQuitting && process.platform === 'darwin') {
      e.preventDefault();
      mainWindow?.hide();
    }
  });
}

function ensureOverlayWindow(): BrowserWindow {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow;
  }

  const display = screen.getPrimaryDisplay();
  const { width, height } = display.bounds;

  overlayWindow = new BrowserWindow({
    width,
    height,
    x: display.bounds.x,
    y: display.bounds.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Float above borderless / full-screen macOS spaces & pass all mouse clicks through to TFT
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  overlayWindow.loadURL(getAppUrl('overlay'));

  overlayWindow.webContents.on('did-finish-load', () => {
    if (latestPinnedComp) {
      overlayWindow?.webContents.send('overlay:pinned-comp-updated', latestPinnedComp);
    }
    if (gameWatcher) {
      overlayWindow?.webContents.send('game:status-changed', gameWatcher.getStatus());
    }
    if (latestTelemetry) {
      overlayWindow?.webContents.send('game:telemetry-changed', latestTelemetry);
    }
    if (latestCombat) {
      overlayWindow?.webContents.send('game:combat-changed', latestCombat);
    }
    if (latestAugmentHits.length > 0) {
      overlayWindow?.webContents.send('game:augments-detected', latestAugmentHits);
    }
  });

  return overlayWindow;
}

function toggleOverlayVisibility(): void {
  const win = ensureOverlayWindow();
  if (win.isVisible()) {
    win.hide();
  } else {
    win.showInactive();
  }
}

function setOverlayClickThrough(enabled: boolean): boolean {
  isClickThrough = enabled;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setIgnoreMouseEvents(enabled, { forward: true });
    overlayWindow.webContents.send('overlay:click-through-changed', enabled);
  }
  rebuildTrayMenu();
  return isClickThrough;
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Mở bảng Meta Comps chính',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    {
      label: 'Hiện / Ẩn Mini Overlay (⌘⇧T)',
      click: () => toggleOverlayVisibility(),
    },
    {
      label: 'Quét 3 Lõi trên màn hình ngay (⌘⇧A)',
      click: () => {
        const win = ensureOverlayWindow();
        if (!win.isVisible()) win.showInactive();
        gameWatcher?.scanScreenNow(true).catch(() => {});
      },
    },
    {
      label: isClickThrough
        ? '✓ Đang bật Xuyên chuột Overlay (⌘⇧L)'
        : 'Bật Xuyên chuột Overlay (⌘⇧L)',
      click: () => setOverlayClickThrough(!isClickThrough),
    },
    { type: 'separator' },
    {
      label: 'Cập nhật dữ liệu Meta ngay',
      click: () => {
        fetch(`http://127.0.0.1:${API_PORT}/api/sync`, { method: 'POST' }).catch(() => {});
      },
    },
    { type: 'separator' },
    {
      label: 'Thoát hoàn toàn Mac Tactician',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createMacTray(): void {
  // Minimal 16x16 template icon on macOS menu bar
  const emptyImg = nativeImage.createEmpty();
  tray = new Tray(emptyImg);
  tray.setTitle('TFT');
  tray.setToolTip('Mac Tactician — Trợ lý Đấu Trường Chân Lý');
  rebuildTrayMenu();
}

app.whenReady().then(async () => {
  await ensureBackendRunning();
  createMainWindow();
  createMacTray();

  // Prepare transparent click-through HUD window (stays HIDDEN outside of TFT combat / augment select!)
  ensureOverlayWindow();

  const syncOverlayVisibility = () => {
    const win = ensureOverlayWindow();
    if (hasActiveAugments || hasActiveCombat) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setIgnoreMouseEvents(true, { forward: true });
      if (!win.isVisible()) win.showInactive();
    } else if (win.isVisible()) {
      win.hide();
    }
  };

  // Start automatic TFT in-match watcher + Vision OCR scanner
  gameWatcher = new TftGameWatcher(API_PORT);
  gameWatcher.on('status-changed', (status) => {
    mainWindow?.webContents.send('game:status-changed', status);
    overlayWindow?.webContents.send('game:status-changed', status);
  });
  gameWatcher.on('game-exited', () => {
    hasActiveAugments = false;
    hasActiveCombat = false;
    latestAugmentHits = [];
    latestCombat = { inCombat: false, winRate: null, matchedTraits: [] };
    syncOverlayVisibility();
  });
  gameWatcher.on('augments-detected', (hits: unknown[]) => {
    latestAugmentHits = Array.isArray(hits) ? hits : [];
    hasActiveAugments = latestAugmentHits.length > 0;
    const win = ensureOverlayWindow();
    win.webContents.send('game:augments-detected', latestAugmentHits);
    mainWindow?.webContents.send('game:augments-detected', latestAugmentHits);
    syncOverlayVisibility();
  });
  gameWatcher.on('combat-changed', (combat: { inCombat: boolean; winRate: number | null; matchedTraits: string[]; telemetry?: unknown }) => {
    latestCombat = combat;
    if (combat?.telemetry) {
      latestTelemetry = combat.telemetry;
    }
    hasActiveCombat = Boolean(combat?.inCombat && typeof combat?.winRate === 'number');
    const win = ensureOverlayWindow();
    win.webContents.send('game:combat-changed', combat);
    mainWindow?.webContents.send('game:combat-changed', combat);
    syncOverlayVisibility();
  });
  (gameWatcher as any).on('telemetry-changed', (telemetry: unknown) => {
    latestTelemetry = telemetry;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('game:telemetry-changed', telemetry);
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('game:telemetry-changed', telemetry);
    }
  });
  gameWatcher.start();

  globalShortcut.register('CommandOrControl+Shift+T', () => {
    toggleOverlayVisibility();
  });

  globalShortcut.register('CommandOrControl+Shift+L', () => {
    setOverlayClickThrough(!isClickThrough);
  });

  globalShortcut.register('CommandOrControl+Shift+A', () => {
    const win = ensureOverlayWindow();
    if (!win.isVisible()) win.showInactive();
    gameWatcher?.scanScreenNow(true).catch(() => {});
  });

  ipcMain.handle('game:scan-augments', async () => {
    return (await gameWatcher?.scanScreenNow(true)) || { detected: [] };
  });

  ipcMain.handle('game:get-status', () => {
    return gameWatcher?.getStatus() || null;
  });

  ipcMain.handle('game:get-telemetry', () => {
    return latestTelemetry ?? ((gameWatcher as any)?.getLatestTelemetry?.() ?? null);
  });

  ipcMain.handle('game:set-auto-scan', (_ev, enabled: boolean) => {
    return gameWatcher?.setAutoScanEnabled(Boolean(enabled)) || null;
  });

  ipcMain.handle('game:open-screen-settings', async () => {
    if (process.platform === 'darwin') {
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      );
    }
  });

  ipcMain.handle('overlay:pin-comp', (_ev, comp) => {
    latestPinnedComp = comp;
    const win = ensureOverlayWindow();
    if (!win.isVisible()) win.showInactive();
    win.webContents.send('overlay:pinned-comp-updated', comp);
  });

  ipcMain.handle('overlay:close', () => {
    overlayWindow?.hide();
  });

  ipcMain.handle('overlay:set-expanded', (_ev, expanded: boolean) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setSize(expanded ? 480 : 460, expanded ? 152 : 58, true);
    }
  });

  ipcMain.handle('overlay:toggle-click-through', () => {
    return setOverlayClickThrough(!isClickThrough);
  });

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
    } else {
      mainWindow.show();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (gameWatcher) {
    gameWatcher.stop();
    gameWatcher = null;
  }
  if (embeddedServer) {
    embeddedServer.close().catch(() => {});
    embeddedServer = null;
  }
  if (serverProc && !serverProc.killed) {
    serverProc.kill('SIGTERM');
    serverProc = null;
  }
});
