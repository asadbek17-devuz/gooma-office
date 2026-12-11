import { contextBridge, ipcRenderer } from 'electron';
import type { ApprovalRequest, GoomaBridge, ProjectLiveStatus, ScopedEvent } from '@gooma/shared';

function sub<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

const bridge: GoomaBridge & { usersExt?: unknown; liveStatus?: () => Promise<ProjectLiveStatus[]>; dbInfo?: () => Promise<{ embedded: boolean; label: string }> } = {
  send: (cmd) => ipcRenderer.invoke('gooma:send', cmd),
  onEvent: (cb) => sub<ScopedEvent>('gooma:event', cb),
  onApproval: (cb) => sub<ApprovalRequest>('gooma:approval', cb),
  listProjects: () => ipcRenderer.invoke('gooma:listProjects'),
  limits: { refresh: () => ipcRenderer.invoke('gooma:limits.refresh') },
  liveStatus: () => ipcRenderer.invoke('gooma:liveStatus'),
  dbInfo: () => ipcRenderer.invoke('gooma:app.dbInfo'),
  auth: {
    status: () => ipcRenderer.invoke('gooma:auth.status'),
    login: () => ipcRenderer.invoke('gooma:auth.login'),
    switchAccount: () => ipcRenderer.invoke('gooma:auth.switch'),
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
  admin: {
    listUsers: () => ipcRenderer.invoke('gooma:admin.listUsers'),
    loginHistory: (limit) => ipcRenderer.invoke('gooma:admin.loginHistory', limit),
    setDisabled: (id, d) => ipcRenderer.invoke('gooma:admin.setDisabled', id, d),
    setAdmin: (id, v) => ipcRenderer.invoke('gooma:admin.setAdmin', id, v),
    unlock: (id) => ipcRenderer.invoke('gooma:admin.unlock', id),
    resetPassword: (id, pw) => ipcRenderer.invoke('gooma:admin.resetPassword', id, pw),
    deleteUser: (id) => ipcRenderer.invoke('gooma:admin.deleteUser', id),
    overview: () => ipcRenderer.invoke('gooma:admin.overview'),
    userDetail: (id) => ipcRenderer.invoke('gooma:admin.userDetail', id),
    projects: () => ipcRenderer.invoke('gooma:admin.projects'),
    audit: (limit) => ipcRenderer.invoke('gooma:admin.audit', limit),
    devices: () => ipcRenderer.invoke('gooma:admin.devices'),
    kickDevice: (id) => ipcRenderer.invoke('gooma:admin.kickDevice', id),
  },
  github: {
    verify: (url) => ipcRenderer.invoke('gooma:github.verify', url),
    clone: (url, dest, name) => ipcRenderer.invoke('gooma:github.clone', url, dest, name),
    identity: () => ipcRenderer.invoke('gooma:github.identity'),
    // ── jamoa: qidirish, taklif, kelgan takliflar ──
    searchUsers: (q) => ipcRenderer.invoke('gooma:github.searchUsers', q),
    invite: (pid, login, roles) => ipcRenderer.invoke('gooma:github.invite', pid, login, roles),
    inviteStatus: (pid) => ipcRenderer.invoke('gooma:github.inviteStatus', pid),
    invitations: () => ipcRenderer.invoke('gooma:github.invitations'),
    acceptInvitation: (id, dest) => ipcRenderer.invoke('gooma:github.acceptInvitation', id, dest),
    declineInvitation: (id) => ipcRenderer.invoke('gooma:github.declineInvitation', id),
  },
  cloud: {
    info: (p) => ipcRenderer.invoke('gooma:cloud.info', p),
    createRepo: (p) => ipcRenderer.invoke('gooma:cloud.createRepo', p),
    installWorkflow: (p, m) => ipcRenderer.invoke('gooma:cloud.installWorkflow', p, m),
    setSecret: (p, t) => ipcRenderer.invoke('gooma:cloud.setSecret', p, t),
    keyStatus: () => ipcRenderer.invoke('gooma:cloud.keyStatus'),
    keySave: (t) => ipcRenderer.invoke('gooma:cloud.keySave', t),
    keyRemove: () => ipcRenderer.invoke('gooma:cloud.keyRemove'),
    enableAll: (p) => ipcRenderer.invoke('gooma:cloud.enableAll', p),
    keyHealth: (p) => ipcRenderer.invoke('gooma:cloud.keyHealth', p),
    tasks: (p) => ipcRenderer.invoke('gooma:cloud.tasks', p),
    merge: (p, n) => ipcRenderer.invoke('gooma:cloud.merge', p, n),
    comment: (p, n, t) => ipcRenderer.invoke('gooma:cloud.comment', p, n, t),
    qr: (t) => ipcRenderer.invoke('gooma:cloud.qr', t),
    connectClaude: (p) => ipcRenderer.invoke('gooma:cloud.connectClaude', p),
    connectCancel: () => ipcRenderer.invoke('gooma:cloud.connectCancel'),
    connectCode: (c) => ipcRenderer.invoke('gooma:cloud.connectCode', c),
    onConnectState: (cb) => sub('gooma:cloud.connectState', cb),
    createTask: (p, t, b) => ipcRenderer.invoke('gooma:cloud.createTask', p, t, b),
  },
  arch: { save: (r) => ipcRenderer.invoke('gooma:arch.save', r), read: (pid) => ipcRenderer.invoke('gooma:arch.read', pid) },
  attach: { save: (pid, name, mime, data) => ipcRenderer.invoke('gooma:attach.save', pid, name, mime, data) },
  os: {
    homeDir: () => ipcRenderer.invoke('gooma:os.homeDir'),
    pickFolder: () => ipcRenderer.invoke('gooma:dialog.pickFolder'),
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
    setTunnel: (on) => ipcRenderer.invoke('gooma:remote.setTunnel', !!on),
    installTunnel: () => ipcRenderer.invoke('gooma:remote.installTunnel'),
    setKeepAwake: (on) => ipcRenderer.invoke('gooma:remote.setKeepAwake', !!on),
    onCreated: (cb) => sub<string>('gooma:remote.created', cb),
  },
};
contextBridge.exposeInMainWorld('gooma', bridge);
