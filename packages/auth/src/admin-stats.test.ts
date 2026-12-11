import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createAuth, FORBIDDEN_ERR, type Auth } from './index';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const PW = 'parol12345';
const u = (s: string) => `${s}_${Math.random().toString(36).slice(2, 8)}`;
let auth: Auth;
const pool = () => new pg.Pool({ connectionString: URL });
const made: string[] = [];

async function mkAdmin() {
  const user = (await auth.register(u('st'), 'Stat', PW)).user!;
  const c = pool(); await c.query('UPDATE gooma_users SET is_admin=true WHERE id=$1', [user.id]); await c.end();
  return user;
}

beforeAll(async () => { auth = await createAuth(URL); });
afterAll(async () => {
  const c = pool();
  if (made.length) await c.query('DELETE FROM projects WHERE id = ANY($1)', [made]).catch(() => {});
  await c.end(); await auth.close();
});

describe('admin statistika va audit', () => {
  it('admin bo‘lmagan foydalanuvchi rad etiladi', async () => {
    const plain = (await auth.register(u('plain'), 'P', PW)).user!;
    const adm = await mkAdmin();
    await auth.setAdmin(adm.id, plain.id, false);
    await expect(auth.overview(plain.id)).rejects.toThrow(FORBIDDEN_ERR);
    await expect(auth.userDetail(plain.id, adm.id)).rejects.toThrow(FORBIDDEN_ERR);
    await expect(auth.adminProjects(plain.id)).rejects.toThrow(FORBIDDEN_ERR);
    await expect(auth.audit(plain.id)).rejects.toThrow(FORBIDDEN_ERR);
  });

  it('audit yozuvlari admin amallarida yoziladi', async () => {
    const adm = await mkAdmin();
    const t = (await auth.register(u('aud'), 'A', PW)).user!;
    await auth.setDisabled(adm.id, t.id, true);
    await auth.setDisabled(adm.id, t.id, false);
    await auth.setAdmin(adm.id, t.id, true);
    await auth.resetPassword(adm.id, t.id, 'yangi12345678');
    await auth.deleteUser(adm.id, t.id);
    const a = (await auth.audit(adm.id, 200)).filter((e) => e.target === t.username);
    expect(a.map((e) => e.action)).toEqual(expect.arrayContaining(['user.create', 'user.block', 'user.unblock', 'user.admin_on', 'user.reset_password', 'user.delete']));
    expect(a.find((e) => e.action === 'user.block')!.actor).toBe(adm.username);
    // rad etilgan amal audit yozmaydi
    const plain = (await auth.register(u('np'), 'N', PW)).user!;
    await auth.setAdmin(adm.id, plain.id, false);
    const before = (await auth.audit(adm.id, 500)).length;
    await auth.setDisabled(plain.id, adm.id, true);
    expect((await auth.audit(adm.id, 500)).length).toBe(before);
  });

  it('statistika: loyiha, vazifa va token yig‘indilari', async () => {
    const adm = await mkAdmin();
    const owner = (await auth.register(u('own'), 'Ega', PW)).user!;
    await auth.login(owner.username, PW);
    await auth.login(owner.username, 'xato1234567');
    const c = pool();
    const ok = (await c.query("SELECT to_regclass('public.projects') t")).rows[0].t;
    if (ok) {
      const pid = u('proj'); made.push(pid);
      await c.query("INSERT INTO projects(id,name,path,status,owner_id) VALUES ($1,'Test loyiha','/tmp/x','running',$2)", [pid, owner.id]);
      await c.query("INSERT INTO tasks(id,project_id,title,role,prompt,status) VALUES ($1,$3,'a','pm','p','done'),($2,$3,'b','pm','p','queued')", [u('t'), u('t'), pid]);
      await c.query('INSERT INTO usage(project_id,input_tokens,output_tokens) VALUES ($1,1000,500)', [pid]);
      await c.query("INSERT INTO agents(project_id,id,role,name) VALUES ($1,'a1','pm','PM')", [pid]);
      const row = (await auth.listUsers(adm.id)).find((x) => x.id === owner.id)!;
      expect([row.projectCount, row.tasksTotal, row.tasksDone, row.tokensTotal]).toEqual([1, 2, 1, 1500]);
      const ps = (await auth.adminProjects(adm.id)).find((p) => p.id === pid)!;
      expect(ps).toMatchObject({ ownerUsername: owner.username, tasksDone: 1, tasksTotal: 2, agents: 1, tokens: 1500, progress: 0.5, phase: 'building' });
      const d = (await auth.userDetail(adm.id, owner.id))!;
      expect(d.projects).toHaveLength(1);
      expect(d.tasksByDay).toHaveLength(7);
      expect(d.tasksByDay[6].done).toBe(1);
      expect(d.logins.length).toBeGreaterThanOrEqual(2);
      const ov = await auth.overview(adm.id);
      expect(ov.runningProjects).toBeGreaterThanOrEqual(1);
      expect(ov.tasksDoneToday).toBeGreaterThanOrEqual(1);
      expect(ov.tokensToday).toBeGreaterThanOrEqual(1500);
      expect(ov.activeAgents).toBeGreaterThanOrEqual(1);
      expect(ov.days[13].tasksDone).toBeGreaterThanOrEqual(1);
    }
    await c.end();
    const ov = await auth.overview(adm.id);
    expect(ov.days).toHaveLength(14);
    expect(ov.days[13].logins).toBeGreaterThanOrEqual(1);
    expect(ov.failedLogins24h).toBeGreaterThanOrEqual(1);
    expect(ov.activeToday).toBeGreaterThanOrEqual(1);
    expect(ov.users).toBeGreaterThanOrEqual(2);
    expect(ov.online.some((x) => x.id === adm.id)).toBe(true);
    expect(await auth.userDetail(adm.id, '00000000-0000-0000-0000-000000000000')).toBeNull();
  });
});
