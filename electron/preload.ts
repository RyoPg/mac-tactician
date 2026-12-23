import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('macMetaTft', {
  isElectron: true,
  pinCompToOverlay: (comp: unknown) => ipcRenderer.invoke('overlay:pin-comp', comp),
  closeOverlay: () => ipcRenderer.invoke('overlay:close'),
  setOverlayExpanded: (expanded: boolean) => ipcRenderer.invoke('overlay:set-expanded', expanded),
  toggleClickThrough: () => ipcRenderer.invoke('overlay:toggle-click-through'),
  scanAugmentsNow: () => ipcRenderer.invoke('game:scan-augments'),
  getGameStatus: () => ipcRenderer.invoke('game:get-status'),
  getLiveTelemetry: () => ipcRenderer.invoke('game:get-telemetry'),
  setAutoScan: (enabled: boolean) => ipcRenderer.invoke('game:set-auto-scan', enabled),
  openScreenPermissionSettings: () => ipcRenderer.invoke('game:open-screen-settings'),
  onPinnedCompUpdated: (callback: (comp: any) => void) => {
    const listener = (_event: unknown, comp: any) => callback(comp);
    ipcRenderer.on('overlay:pinned-comp-updated', listener);
    return () => ipcRenderer.removeListener('overlay:pinned-comp-updated', listener);
  },
  onClickThroughChanged: (callback: (enabled: boolean) => void) => {
    const listener = (_event: unknown, enabled: boolean) => callback(enabled);
    ipcRenderer.on('overlay:click-through-changed', listener);
    return () => ipcRenderer.removeListener('overlay:click-through-changed', listener);
  },
  onGameStatusChanged: (callback: (status: any) => void) => {
    const listener = (_event: unknown, status: any) => callback(status);
    ipcRenderer.on('game:status-changed', listener);
    return () => ipcRenderer.removeListener('game:status-changed', listener);
  },
  onAugmentsDetected: (callback: (augments: any[]) => void) => {
    const listener = (_event: unknown, augments: any[]) => callback(augments);
    ipcRenderer.on('game:augments-detected', listener);
    return () => ipcRenderer.removeListener('game:augments-detected', listener);
  },
  onCombatChanged: (callback: (combat: any) => void) => {
    const listener = (_event: unknown, combat: any) => callback(combat);
    ipcRenderer.on('game:combat-changed', listener);
    return () => ipcRenderer.removeListener('game:combat-changed', listener);
  },
  onLiveTelemetryChanged: (callback: (telemetry: any) => void) => {
    const listener = (_event: unknown, telemetry: any) => callback(telemetry);
    ipcRenderer.on('game:telemetry-changed', listener);
    return () => ipcRenderer.removeListener('game:telemetry-changed', listener);
  },
});
