// Is the PC online? Overnight the connection dropped for three hours; every site failed to resolve,
// web searches came back empty, and the agent took it for broken sites: it spent the time digging
// through old cache files and finished with a worse answer than it already had. Tools that need the
// internet check this first (agent.runTool), so an outage is named as one and waited out.
import dns from 'node:dns';
import net from 'node:net';

const HOSTS = process.env.AGENT_STUDIO_NETCHECK_HOSTS?.split(',') || ['www.google.com', 'www.cloudflare.com']; // override to test an outage
let cache = { at: 0, online: true };

const within = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
const resolves = (host) => within(dns.promises.resolve4(host), 4000).then(() => true, () => false);
// Reaching a public resolver by IP tells "no internet" apart from "DNS only" (both block every site).
const reaches = (ip) => new Promise((resolve) => {
  const s = net.connect({ host: ip, port: 443 });
  const done = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(4000, () => done(false));
  s.once('connect', () => done(true));
  s.once('error', () => done(false));
});

// Offline only when no test name resolves: one slow server mustn't stop every agent.
export async function isOnline() {
  if (Date.now() - cache.at < 20000) return cache.online;
  const online = (await Promise.all(HOSTS.map(resolves))).some(Boolean);
  cache = { at: Date.now(), online };
  return online;
}

export async function outageKind() {
  return (await reaches('1.1.1.1')) ? 'DNS lookups fail (the network is up but no site name can be looked up)' : 'the PC has no internet connection';
}

// Waits until online or `ms` passes (checking every 30 s). Resolves true once online.
export async function waitOnline(ms, signal) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (signal?.aborted) return false;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, Math.min(30000, Math.max(0, until - Date.now())));
      signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
    });
    cache.at = 0;
    if (await isOnline()) return true;
  }
  return false;
}
