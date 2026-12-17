// GET /api/turnee: următorul turneu al lui Horia (Romania Padel Tour și FIP) și, cât se joacă, meciurile lui.
// Răspunsul stă în CDN-ul Vercel: un minut cât e un turneu în desfășurare, 10 minute în rest,
// deci sursele (padeltour.ro, widgetul de scor FIP) primesc cel mult o cerere pe minut, oricâți vizitatori ar fi.
import { send } from './_lib/http.js';
import { tourData } from './_lib/tour.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'method' }, { Allow: 'GET' });
  try {
    const d = await tourData();
    const live = d.rpt?.phase === 'live' || d.fip?.phase === 'live';
    const failed = d.rpt === undefined || d.fip === undefined;
    // o sursă căzută: ținem răspunsul puțin în cache, ca să reîncercăm curând
    const cache = live || failed ? 'max-age=60, stale-while-revalidate=120' : 'max-age=600, stale-while-revalidate=3600';
    return send(res, 200, d, { 'Vercel-CDN-Cache-Control': cache });
  } catch (e) {
    console.error('turnee', e);
    return send(res, 200, { rpt: undefined, fip: undefined, at: new Date().toISOString() }, { 'Vercel-CDN-Cache-Control': 'max-age=30' });
  }
}
