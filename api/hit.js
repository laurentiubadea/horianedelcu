// POST /api/hit: statistici de trafic proprii, fără cookie-uri și fără a salva IP-ul.
// Un vizitator unic = amprentă zilnică (sare secretă + zi + IP + browser), trecută prin SHA-256 și numărată
// cu HyperLogLog. Amprenta se schimbă în fiecare zi, deci nu se poate urmări cineva de la o zi la alta.
import { createHash } from 'node:crypto';
import { allowedOrigin, body, clientIp, dayOf, empty } from './_lib/http.js';
import { hasRedis, pipeline } from './_lib/redis.js';
import { sessionUser } from './_lib/auth.js';

const BOT = /bot|crawl|spider|slurp|preview|scan|monitor|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|axios|node-fetch|go-http|java\/|httpclient/i;

const SOURCES = [
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
  [/^gemini\.google\./, 'Gemini'],
  [/(^|\.)google\.[a-z.]+$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/^search\.brave\.com$/, 'Brave'],
  [/(^|\.)yahoo\.com$/, 'Yahoo'],
  [/^(chatgpt\.com|chat\.openai\.com)$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/^claude\.ai$/, 'Claude'],
  [/^copilot\.microsoft\.com$/, 'Copilot'],
  [/^(t\.co|x\.com|twitter\.com)$/, 'X'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/(^|\.)padelfip\.com$/, 'FIP'],
  [/(^|\.)(padeltour\.ro|romaniapadeltour\.ro)$/, 'Padel Tour'],
];

function source(ref, utm, ua) {
  const u = String(utm || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  if (u) {
    const known = { ig: 'Instagram', instagram: 'Instagram', fb: 'Facebook', facebook: 'Facebook', wa: 'WhatsApp', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', tiktok: 'TikTok', email: 'Email', qr: 'Cod QR' };
    return known[u] || u;
  }
  let host = '';
  try {
    host = new URL(String(ref)).hostname.toLowerCase().replace(/^www\./, '');
  } catch {}
  if (host) {
    if (/(^|\.)horianedelcu\.com$|\.vercel\.app$|^localhost$/.test(host)) return 'Intern';
    const hit = SOURCES.find(([re]) => re.test(host));
    return hit ? hit[1] : host.slice(0, 40);
  }
  // Aplicațiile care deschid linkuri în browserul lor nu trimit referrer, dar se văd în user-agent
  if (/Instagram/.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'Facebook';
  if (/LinkedInApp/.test(ua)) return 'LinkedIn';
  if (/musical_ly|TikTok|BytedanceWebview/.test(ua)) return 'TikTok';
  return 'Direct';
}

const device = (ua, w) => (/iPad|Tablet/i.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'Tabletă' : /Mobi|iPhone|Android/i.test(ua) || (w && w < 600) ? 'Mobil' : 'Desktop');

export default async function handler(req, res) {
  if (req.method !== 'POST' || !hasRedis() || !allowedOrigin(req)) return empty(res);
  const ua = String(req.headers['user-agent'] || '');
  // Fără boți și fără noi: vizitele cu sesiune de admin nu se numără
  if (!ua || BOT.test(ua) || sessionUser(req)) return empty(res);

  const b = body(req);
  const day = dayOf();
  const key = `a:${day}`;
  try {
    if (b.e === 'contact') {
      await pipeline([['HINCRBY', key, 'e:contact', 1]]);
      return empty(res);
    }
    const path = /^\/[a-z0-9/-]{0,40}$/.test(String(b.p || '')) ? String(b.p).replace(/\/+$/, '') || '/' : '/alta';
    const country = /^[A-Z]{2}$/.test(String(req.headers['x-vercel-ip-country'] || '')) ? req.headers['x-vercel-ip-country'] : '??';
    const visitor = createHash('sha256').update(`${process.env.ANALYTICS_SALT || ''}|${day}|${clientIp(req)}|${ua}`).digest('base64url').slice(0, 16);
    await pipeline([
      ['HINCRBY', key, 'pv', 1],
      ['HINCRBY', key, `p:${path}`, 1],
      ['HINCRBY', key, `r:${source(b.r, b.s, ua)}`, 1],
      ['HINCRBY', key, `c:${country}`, 1],
      ['HINCRBY', key, `d:${device(ua, Number(b.w))}`, 1],
      ['HINCRBY', key, `l:${b.l === 'en' ? 'en' : 'ro'}`, 1],
      ['PFADD', `${key}:uv`, visitor],
    ]);
  } catch (e) {
    console.error('hit', e);
  }
  return empty(res);
}
