import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('macMetaTft', {
  isElectron: true,
  pinCompToOverlay: (comp: unknown) => ipcRenderer.invoke('overlay:pin-comp', comp),
  closeOverlay: () => ipcRenderer.invoke('overlay:close'),
  toggleClickThrough: () => ipcRenderer.invoke('overlay:toggle-click-through'),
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
});
