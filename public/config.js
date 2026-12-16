// Setările site-ului. Singurul fișier pe care trebuie să-l editezi de mână.
window.SITE_CONFIG = {
  // Adresa finală a site-ului, fără „/” la sfârșit. Apare în Google, în previzualizările de link și în sitemap.
  // Dacă alegi alt domeniu, schimbi aici și rulezi: npm run seo
  siteUrl: 'https://horianedelcu.com',

  // Adresa publică de contact (căsuță Zoho Mail pe domeniu). Apare pe site și în întrebările frecvente.
  email: 'contact@horianedelcu.com',

  // Cheia Web3Forms pentru formular (https://web3forms.com → „Create your Form” cu adresa de mai sus).
  // Mesajele ajung la adresa cu care a fost creată cheia. Cheia e publică prin design.
  // Fără cheie, formularul deschide clientul de email al vizitatorului (mailto).
  web3formsKey: 'c6b20009-62f8-46e2-a8e6-24cc024297c3',

  instagram: 'horia.padel',

  // Codurile de reducere ale lui Horia la parteneri. Apar pe cardurile partenerilor (cu buton de copiere)
  // și în întrebările frecvente. Lasă '' ca să ascunzi codul unui partener. După o schimbare: npm run seo
  discounts: { arx: 'HORIA10', mypadel: 'HORIA10', afterglass: 'HORIA20' },

  // Reel-uri afișate sub galerie. `id` e codul din link: instagram.com/reel/<id>/
  // `by` = contul care l-a postat; `ro` / `en` = eticheta de pe copertă.
  // Coperta se descarcă singură la următoarea actualizare zilnică (public/img/reels/<id>.jpg).
  // Reel-ul oficial se încarcă de pe Instagram abia când vizitatorul apasă pe copertă.
  // Atenție: reel-urile cu muzică licențiată nu pot fi redate pe alte site-uri; Instagram arată
  // doar „Watch on Instagram”. Pentru ele pune `ig: true`: coperta deschide reel-ul direct pe Instagram.
  reels: [
    { id: 'DdJrUgoo9J4', by: 'horia.padel', ro: 'FIP Gold București · tabloul principal', en: 'FIP Gold Bucharest · main draw' },
    { id: 'DXzZoP_oI2g', by: 'horia.padel', ig: true, ro: 'Alături de Benjamin Dufour', en: 'With Benjamin Dufour' },
    { id: 'Ddn7EgEoLxc', by: 'horia.padel', ro: 'Victorie pentru România', en: 'Winning for Romania' },
    { id: 'DbyLgOpMHu0', by: 'sense4fitsummit', ro: 'Meci demonstrativ · Sense4FIT Summit', en: 'Exhibition match · Sense4FIT Summit' },
  ],

  // Cifre Instagram (nu se actualizează automat; le schimbi aici când ai date noi)
  social: {
    asOf: '2026-10-30',
    views90d: 782000,
    nonFollowersShare: 41,
    bestReel: 1700000,
  },
};
