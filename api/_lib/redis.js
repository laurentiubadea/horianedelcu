// Client minim pentru Upstash Redis prin REST (fără dependențe).
// Variabilele vin din integrarea Upstash din Vercel Marketplace.
const base = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const hasRedis = () => Boolean(base() && token());

async function call(path, payload, ms = 8000) {
  const r = await fetch(`${base()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ms),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(`redis ${r.status}`);
  return j;
}

// redis('GET', 'cheie') → rezultatul comenzii
export async function redis(...cmd) {
  const j = await call('', cmd);
  if (j.error) throw new Error(j.error);
  return j.result;
}

// pipeline([['INCR', 'a'], ['GET', 'b']]) → [rezultat1, rezultat2], într-un singur drum până la server
export async function pipeline(cmds, ms) {
  if (!cmds.length) return [];
  const j = await call('/pipeline', cmds, ms);
  return j.map((x) => {
    if (x.error) throw new Error(x.error);
    return x.result;
  });
}

// HGETALL întoarce o listă plată [câmp, valoare, câmp, valoare…]
export const toObject = (flat) => {
  const o = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1];
  return o;
};
