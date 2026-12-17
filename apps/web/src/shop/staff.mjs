import { URL } from 'node:url';

// A signed OIDC subject and configured MFA assurance class identify the member.
// No role, email or grower ID supplied by a browser or IdP grants access.
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
export function staffConfig(env) {
  if (env.SHOP_AUTH !== 'oidc') return null;
  try {
    const issuer = env.SHOP_ISSUER;
    const u = new URL(issuer);
    const entries = JSON.parse(env.SHOP_STAFF);
    if (u.protocol !== 'https:' || u.username || u.password || u.hostname.includes('*') || u.search || u.hash ||
        issuer.endsWith('/') || !env.SHOP_CLIENT_ID || !env.SHOP_CLIENT_SECRET ||
        !env.SHOP_MFA_ACR?.trim() || !Array.isArray(entries) || !entries.length) return null;
    const subjects = new Set(), aliases = new Set();
    for (const e of entries) {
      if (typeof e.sub !== 'string' || !e.sub.trim() || subjects.has(e.sub) ||
          !id(e.alias) || aliases.has(e.alias) || !id(e.version) ||
          !['GROWER','ADMIN'].includes(e.role) || (e.role === 'GROWER' && !id(e.growerId))) return null;
      subjects.add(e.sub); aliases.add(e.alias);
    }
    return {issuer, entries, clientId:env.SHOP_CLIENT_ID, acr:env.SHOP_MFA_ACR};
  } catch { return null; }
}
export function staffReady(env) {
  const config = staffConfig(env);
  if (!config || !config.entries.some(entry => entry.role === 'ADMIN')) return false;
  try {
    const url = new URL(env.NEXTAUTH_URL);
    return url.protocol === 'https:' && url.origin === env.NEXTAUTH_URL;
  } catch {
    return false;
  }
}

export function grant(config, subject) {
  const entry = config?.entries.find(e=>e.sub===subject);
  if (!entry) return null;
  // Compare only the grant's identity, scope and revision inside NextAuth's
  // authenticated session. Never include arbitrary configuration or credentials.
  const stamp = JSON.stringify([
    config.issuer, config.clientId, config.acr, entry.sub, entry.alias,
    entry.role, entry.role === 'GROWER' ? entry.growerId : null, entry.version,
  ]);
  return {alias:entry.alias,role:entry.role,growerId:entry.role==='GROWER'?entry.growerId:undefined,stamp};
}
export function identify(config, claims) {
  if (!config || claims?.iss !== config.issuer || claims.acr !== config.acr) return null;
  return grant(config,claims.sub);
}
export function current(config, subject, stamp) {
  const g=grant(config,subject);
  return g && g.stamp===stamp ? g : null;
}
export function growerScope(session) {
  if (session?.role!=='GROWER' || !id(session.growerId) || !id(session.staffAlias)) return null;
  return {growerId:session.growerId, actor:session.staffAlias};
}
export function lotInput(body) {
  if (!body || typeof body!=='object' || Object.keys(body).some(k=>!['id','version','label','region','harvestYear','pack','notes'].includes(k))) return null;
  if (body.id!==undefined && (!id(body.id)||!Number.isSafeInteger(body.version)||body.version<1)) return null;
  for(const k of ['label','region','pack','notes']){
    if(typeof body[k]!=='string'||body[k].length>(k==='notes'?3000:120)||(k!=='notes'&&!body[k].trim()))return null;
  }
  if(!Number.isInteger(body.harvestYear)||body.harvestYear<1900||body.harvestYear>new Date().getUTCFullYear()+1)return null;
  return {label:body.label.trim(),region:body.region.trim(),pack:body.pack.trim(),notes:body.notes.trim(),harvestYear:body.harvestYear};
}
