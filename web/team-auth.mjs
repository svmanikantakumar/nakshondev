import { createHash, randomBytes } from 'node:crypto';
import { defineProjects, memberProjects, scopeId, workspaceRoles } from './team-projects.mjs';

const KEY = /^[A-Za-z0-9_-]{43}$/u;
const HOURS = 8;
const hash = value => createHash('sha256').update(value).digest('hex');

export function createTeamAuth(config, { env = process.env, now = Date.now } = {}) {
  const origin = new URL(config.origin);
  if (origin.href !== `${origin.origin}/` || origin.username || origin.password
    || (origin.protocol !== 'https:' && !(origin.protocol === 'http:'
      && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)))) {
    throw new Error('Team mode requires an HTTPS origin or a local HTTP origin.');
  }
  if (!Array.isArray(config.tenants) || !config.tenants.length) throw new Error('Configure at least one tenant.');
  const tenants = new Map();
  const memberships = new Map();
  for (const tenant of config.tenants) {
    if (typeof tenant.id !== 'string' || !scopeId.test(tenant.id) || tenants.has(tenant.id)
      || typeof tenant.name !== 'string' || !tenant.name.trim() || tenant.name.length > 100
      || !Array.isArray(tenant.members) || !tenant.members.length) throw new Error('Configure unique tenant IDs, names, and members.');
    const names = new Set();
    const projects = defineProjects(tenant);
    const workspace = { id: tenant.id, name: tenant.name };
    for (const member of tenant.members) {
      const token = /^SPRINT_FOUNDRY_MEMBER_TOKEN_[A-Z0-9_]+$/u.test(member.tokenEnv) && env[member.tokenEnv];
      if (typeof member.id !== 'string' || !scopeId.test(member.id) || names.has(member.id) || !workspaceRoles.has(member.role)
        || typeof token !== 'string' || !KEY.test(token) || memberships.has(hash(token))) {
        throw new Error(`Configure unique member IDs, roles, and 32-byte access keys for ${tenant.id}.`);
      }
      names.add(member.id);
      memberships.set(hash(token), { id: member.id, role: member.role, workspace, projects: memberProjects(member, projects) });
    }
    tenants.set(tenant.id, { tenant, projects });
  }
  const secure = origin.protocol === 'https:';
  const cookieName = secure ? '__Host-sf-session' : 'sf-session';
  const sessions = new Map();

  function cookieKey(request) {
    return request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  }

  function principal(key) {
    return typeof key === 'string' && KEY.test(key) ? memberships.get(hash(key)) : undefined;
  }

  function cookie(session, seconds) {
    return `${cookieName}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  }

  return {
    host: origin.host, origin: origin.origin, tenants,
    authenticate(request) {
      const header = request.headers.authorization;
      if (header !== undefined) return principal(/^Bearer (\S+)$/iu.exec(header)?.[1]);
      const key = cookieKey(request);
      const digest = key && KEY.test(key) ? hash(key) : undefined;
      const session = sessions.get(digest);
      if (session?.expires > now()) return session.member;
      if (session) sessions.delete(digest);
    },
    signIn(request, token) {
      const member = principal(token);
      if (!member) return undefined;
      const current = now();
      const prior = cookieKey(request);
      if (prior && KEY.test(prior)) sessions.delete(hash(prior));
      for (const [digest, session] of sessions) {
        if (session.expires <= current || session.member === member) sessions.delete(digest);
      }
      const key = randomBytes(32).toString('base64url');
      sessions.set(hash(key), { member, expires: current + HOURS * 3_600_000 });
      return { member, cookie: cookie(key, HOURS * 3600) };
    },
    signOut(request) {
      const key = cookieKey(request);
      if (key && KEY.test(key)) sessions.delete(hash(key));
      return cookie('', 0);
    }
  };
}
