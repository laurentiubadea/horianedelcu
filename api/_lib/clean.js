// Aceleași reguli ca în formularul din pagină (public/app.js): ce trimite vizitatorul e doar text simplu.
// Caractere de control și invizibile (zero-width, bidi, BOM), date ca intervale de coduri.
const INVISIBLE = [[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0xfeff, 0xfeff]];
const visible = (ch) => {
  const n = ch.codePointAt(0);
  return !INVISIBLE.some(([a, b]) => n >= a && n <= b);
};

export function clean(s, max, multiline = false) {
  let v = [...String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n')].filter((ch) => ch === '\n' || ch === '\t' || visible(ch)).join('');
  v = multiline ? v.replace(/\t/g, ' ').replace(/\n{4,}/g, '\n\n\n') : v.replace(/\s+/g, ' ');
  return v.replace(/<\/?[a-z!?][^>]*>/gi, '').trim().slice(0, max);
}

export const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;

// Telefon în format internațional: 07xx xxx xxx → +407xxxxxxxx; 0040… → +40…; altfel trebuie să înceapă cu +
export function phone(s) {
  let v = String(s ?? '').replace(/[^\d+]/g, '');
  if (v.startsWith('00')) v = `+${v.slice(2)}`;
  else if (/^0\d{9}$/.test(v)) v = `+40${v.slice(1)}`;
  else if (/^40\d{9}$/.test(v)) v = `+${v}`;
  return /^\+\d{8,15}$/.test(v) ? v : '';
}

// Păstrează doar valorile cunoscute dintr-o listă (checkbox-uri)
export const pick = (v, allowed) => [...new Set((Array.isArray(v) ? v : [v]).filter((x) => allowed.includes(x)))];
