import { slotWhen } from './slots.js';

// Opțiunile din formularul de antrenament. Cheile sunt cele trimise de pagină; textele apar în emailuri și în dashboard.
export const FIELDS = {
  level: {
    start: { ro: 'Începător', en: 'Beginner' },
    months: { ro: 'Joacă de câteva luni', en: 'Playing for a few months' },
    regular: { ro: 'Joacă regulat', en: 'Plays regularly' },
    tour: { ro: 'Joacă turnee', en: 'Plays tournaments' },
  },
  format: {
    solo: { ro: 'Individual (1 la 1)', en: 'One-to-one' },
    duo: { ro: '2 jucători', en: '2 players' },
    group: { ro: 'Grup (3–4)', en: 'Group (3–4)' },
  },
  goals: {
    tech: { ro: 'Tehnica loviturilor', en: 'Stroke technique' },
    tactics: { ro: 'Poziționare și tactică', en: 'Positioning and tactics' },
    net: { ro: 'Fileu și smash', en: 'Net play and smash' },
    tour: { ro: 'Pregătire de turneu', en: 'Tournament preparation' },
  },
  when: {
    morning: { ro: 'Dimineața (L–V)', en: 'Weekday mornings' },
    evening: { ro: 'Seara (L–V)', en: 'Weekday evenings' },
    weekend: { ro: 'Weekend', en: 'Weekend' },
  },
};
export const KEYS = Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, Object.keys(v)]));
export const label = (field, key, lang = 'ro') => FIELDS[field]?.[key]?.[lang] || key;
export const labels = (field, keys, lang = 'ro') => (keys || []).map((k) => label(field, k, lang)).join(', ');

// Slotul rezervat, pe un rând: „marți, 16 decembrie, 18:00 · 90 min · Grup intermediari”
export const slotLine = (s, lang = 'ro') => `${slotWhen(s.start, lang)} · ${s.min} min · ${s.title}`;

// Textul cererii, pentru email (complet) și notificare (scurt)
export function summary(r, lang = 'ro') {
  const en = lang === 'en';
  const lines = [
    [en ? 'Name' : 'Nume', r.name],
    [en ? 'Phone (WhatsApp)' : 'Telefon (WhatsApp)', r.phone],
    ['Email', r.email],
    [en ? 'Level' : 'Nivel', label('level', r.level, lang)],
    ['Format', label('format', r.format, lang)],
    r.slot ? [en ? 'Lesson' : 'Lecția', slotLine(r.slot, lang)] : [en ? 'Available' : 'Disponibil', labels('when', r.when, lang)],
    [en ? 'Goals' : 'Obiective', labels('goals', r.goals, lang) || '–'],
    [en ? 'Message' : 'Mesaj', r.message || '–'],
  ];
  return {
    full: lines.map(([k, v]) => `${k}: ${v}`).join('\n'),
    short: r.slot ? [slotWhen(r.slot.start, lang), r.slot.title].join(' · ')
      : [label('level', r.level, lang), label('format', r.format, lang), labels('when', r.when, lang)].join(' · '),
  };
}
