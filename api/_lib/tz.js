// Ora României (sau orice fus IANA) ↔ milisecunde UTC, cu trecerile la ora de vară/iarnă.
export const TZ = 'Europe/Bucharest';

const FMT = new Map();
function fmt(tz) {
  if (!FMT.has(tz)) {
    FMT.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return FMT.get(tz);
}
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

// Fus valid? (un TZID necunoscut dintr-un calendar nu trebuie să strice tot)
export function validTz(tz) {
  try { fmt(tz); return true; } catch { return false; }
}

// Ce arată ceasul în fusul dat la momentul ms: { y, mo, d, h, mi, s, wd (1 = luni … 7 = duminică) }
export function zonedParts(ms, tz = TZ) {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: WD[p.weekday] };
}

// Ora de pe ceas în fusul dat → ms UTC. La trecerea la ora de vară (ora care lipsește) alege ora de după.
export function zonedToUtc(y, mo, d, h = 0, mi = 0, s = 0, tz = TZ) {
  const want = Date.UTC(y, mo - 1, d, h, mi, s);
  let guess = want;
  for (let i = 0; i < 4; i++) {
    const p = zonedParts(guess, tz);
    const diff = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - want;
    if (!diff) break;
    guess -= diff;
  }
  return guess;
}

// AAAA-LL-ZZ în fusul dat
export const ymd = (ms, tz = TZ) => {
  const p = zonedParts(ms, tz);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};
