import { contextBridge, ipcRenderer } from 'electron';
import type { ApprovalRequest, GoomaBridge, OfficeEvent } from '@gooma/shared';

function sub<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

const bridge: GoomaBridge = {
  send: (cmd) => ipcRenderer.invoke('gooma:send', cmd),
  onEvent: (cb) => sub<OfficeEvent>('gooma:event', cb),
  onApproval: (cb) => sub<ApprovalRequest>('gooma:approval', cb),
  listProjects: () => ipcRenderer.invoke('gooma:listProjects'),
  auth: {
    status: () => ipcRenderer.invoke('gooma:auth.status'),
    login: () => ipcRenderer.invoke('gooma:auth.login'),
  },
};
contextBridge.exposeInMainWorld('gooma', bridge);
