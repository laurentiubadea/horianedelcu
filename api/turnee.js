// GET /api/turnee: următorul turneu al lui Horia (Romania Padel Tour și FIP) și, cât se joacă, meciurile lui.
// Răspunsul stă în CDN-ul Vercel: un minut cât e un turneu în desfășurare (sau începe azi ori mâine), 5 minute în rest,
// deci sursele (padeltour.ro, widgetul de scor FIP) sunt întrebate cel mult o dată pe minut, oricâți vizitatori ar fi.
import { dayOf, send } from './_lib/http.js';
import { tourData } from './_lib/tour.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'method' }, { Allow: 'GET' });
  try {
    const d = await tourData();
    const soon = dayOf(new Date(Date.now() + 86400000)); // mâine: altfel dimineața am mai arăta „urmează” din cache
    const live = [d.rpt, d.fip].some((x) => x?.phase === 'live' || (x?.phase === 'upcoming' && (x.qualyStart || x.start) <= soon));
    // o sursă căzută: păstrăm răspunsul doar câteva secunde, ca să nu rămână toată lumea cu el
    const cache = d.stale ? 'max-age=10' : live ? 'max-age=60, stale-while-revalidate=60' : 'max-age=300, stale-while-revalidate=300';
    return send(res, 200, d, { 'Vercel-CDN-Cache-Control': cache });
  } catch (e) {
    console.error('turnee', e);
    return send(res, 200, { stale: true, at: new Date().toISOString() }, { 'Vercel-CDN-Cache-Control': 'max-age=5' });
  }
}
