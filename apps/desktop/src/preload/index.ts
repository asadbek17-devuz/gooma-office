import { contextBridge, ipcRenderer } from 'electron';
import type { ApprovalRequest, GoomaBridge, ProjectLiveStatus, ScopedEvent } from '@gooma/shared';

function sub<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

const bridge: GoomaBridge & { usersExt?: unknown; liveStatus?: () => Promise<ProjectLiveStatus[]> } = {
  send: (cmd) => ipcRenderer.invoke('gooma:send', cmd),
  onEvent: (cb) => sub<ScopedEvent>('gooma:event', cb),
  onApproval: (cb) => sub<ApprovalRequest>('gooma:approval', cb),
  listProjects: () => ipcRenderer.invoke('gooma:listProjects'),
  liveStatus: () => ipcRenderer.invoke('gooma:liveStatus'),
  auth: {
    status: () => ipcRenderer.invoke('gooma:auth.status'),
    login: () => ipcRenderer.invoke('gooma:auth.login'),
  },
  users: {
    hasUsers: () => ipcRenderer.invoke('gooma:users.hasUsers'),
    register: (u, n, p) => ipcRenderer.invoke('gooma:users.register', u, n, p),
    login: (u, p) => ipcRenderer.invoke('gooma:users.login', u, p),
    logout: () => ipcRenderer.invoke('gooma:users.logout'),
    current: () => ipcRenderer.invoke('gooma:users.current'),
    changePassword: (o, n) => ipcRenderer.invoke('gooma:users.changePassword', o, n),
    lock: () => ipcRenderer.invoke('gooma:users.lock'),
  },
  usersExt: {
    unlock: (p: string) => ipcRenderer.invoke('gooma:users.unlock', p),
    lockState: () => ipcRenderer.invoke('gooma:users.lockState'),
  },
  nvim: {
    available: () => ipcRenderer.invoke('gooma:nvim.available'),
    open: (cwd) => ipcRenderer.invoke('gooma:nvim.open', cwd),
    write: (id, data) => ipcRenderer.send('gooma:nvim.write', id, data),
    resize: (id, c, r) => ipcRenderer.send('gooma:nvim.resize', id, c, r),
    close: (id) => ipcRenderer.send('gooma:nvim.close', id),
    onData: (cb) => sub<{ id: string; data: string }>('gooma:nvim.data', (v) => cb(v.id, v.data)),
    onExit: (cb) => sub<{ id: string; code: number }>('gooma:nvim.exit', (v) => cb(v.id, v.code)),
  },
  remote: {
    status: () => ipcRenderer.invoke('gooma:remote.status'),
    start: () => ipcRenderer.invoke('gooma:remote.start'),
    stop: () => ipcRenderer.invoke('gooma:remote.stop'),
    rotate: () => ipcRenderer.invoke('gooma:remote.rotate'),
  },
};
contextBridge.exposeInMainWorld('gooma', bridge);
