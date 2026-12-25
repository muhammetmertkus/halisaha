// Gelen oyunculardan en denk iki takımı kurar.
//
// 1. Bütün bölünmeler denenir (14 kişide 1716 tane).
// 2. Takım ortalamaları arasındaki farkı en az olana 0,1 puandan yakın olanlar kalır.
// 3. Kalanlardan mevkileri en iyi oturan seçilir; eşitlikte farkı küçük olan.
//
// Aynı girdiye her telefonda aynı sonucu verir.

import { HATLAR, HAT_KODU, mevkiKodu, mevkiGrubu } from './mevkiler.js';
export { MEVKILER } from './mevkiler.js';
export const KADRO = 14;

const TOLERANS = 0.25;

// Takım büyüklüğüne göre her mevkide en az / en çok kaç kişi olur.
function dizilis(n) {
  // Kaleci + 2 defans + 3 orta saha + 1 forvet (2–3–1).
  if (n >= 7) return { az: [1, 2, 3, 1], cok: [1, 2, 3, 1] };
  if (n === 6) return { az: [1, 1, 1, 1], cok: [1, 2, 3, 2] };
  if (n === 5) return { az: [1, 1, 1, 1], cok: [1, 2, 2, 1] };
  return { az: [Math.min(1, n), 0, 0, 0], cok: [1, 2, 2, 1] };
}

function mevkiCezasi(oyuncu, m, kaleciVar) {
  if (!oyuncu.mevki) return m === 'K' ? 0.6 : 0.5;
  if (mevkiGrubu(oyuncu.mevki) === m) return 0;
  if (oyuncu.yan.some((yan) => mevkiGrubu(yan) === m)) return m === 'K' && !kaleciVar ? 0.2 : 0.6;
  if (m === 'K') return kaleciVar ? 2.5 : 0.4;
  return mevkiGrubu(oyuncu.mevki) === 'K' ? 3 : 1.8;
}

// İki takım arasında asıl mevki (DF/OS/FV) sayı ve kalite dengesini ölçer.
function hatDengesiCezasi(a, b) {
  let ceza = 0;
  for (const m of ['D', 'O', 'F']) {
    const ga = a.filter((o) => mevkiGrubu(o.mevki) === m);
    const gb = b.filter((o) => mevkiGrubu(o.mevki) === m);
    const fark = Math.abs(ga.length - gb.length);
    if (fark > 1) ceza += (fark - 1) * 10;
    if (ga.length !== gb.length && ga.length > 0 && gb.length > 0) {
      const az = ga.length < gb.length ? ga : gb;
      const cok = ga.length < gb.length ? gb : ga;
      const ortAz = ortalama(az);
      const ortCok = ortalama(cok);
      if (ortAz < ortCok) ceza += (ortCok - ortAz) * 2;
    }
  }
  return ceza;
}

// Takımdaki herkese bir mevki verir; toplam ceza en az olacak şekilde.
export function mevkilereDagit(takim, kaleciVar = takim.some((o) => mevkiGrubu(o.mevki) === 'K')) {
  const { az, cok } = dizilis(takim.length);
  const [a, b, c, d] = cok.map((x) => x + 1);
  const boyut = a * b * c * d;
  const adim = [b * c * d, c * d, d, 1];
  const adet = (s) => [Math.floor(s / adim[0]), Math.floor(s / adim[1]) % b, Math.floor(s / d) % c, s % d];

  let ceza = new Float64Array(boyut).fill(Infinity);
  ceza[0] = 0;
  const izler = [];
  for (const oyuncu of takim) {
    const cezalar = HATLAR.map((m) => mevkiCezasi(oyuncu, m, kaleciVar));
    const yeni = new Float64Array(boyut).fill(Infinity);
    const iz = new Int8Array(boyut).fill(-1);
    for (let s = 0; s < boyut; s++) {
      if (ceza[s] === Infinity) continue;
      const n = adet(s);
      for (let m = 0; m < 4; m++) {
        if (n[m] >= cok[m]) continue;
        const t = s + adim[m];
        const toplam = ceza[s] + cezalar[m];
        if (toplam < yeni[t] - 1e-9) { yeni[t] = toplam; iz[t] = m; }
      }
    }
    ceza = yeni;
    izler.push(iz);
  }

  let son = -1;
  for (let s = 0; s < boyut; s++) {
    if (ceza[s] === Infinity || adet(s).some((x, m) => x < az[m])) continue;
    if (son < 0 || ceza[s] < ceza[son] - 1e-9) son = s;
  }
  const enAz = ceza[son];
  const yerler = [];
  for (let i = takim.length - 1; i >= 0; i--) {
    const m = izler[i][son];
    const o = takim[i], yer = HATLAR[m];
    const uygun = mevkiGrubu(o.mevki) === yer ? o.mevki : o.yan.find((yan) => mevkiGrubu(yan) === yer);
    yerler[i] = { ...o, yer, gorev: uygun ? mevkiKodu(uygun) : HAT_KODU[yer] };
    son -= adim[m];
  }
  return { ceza: enAz, yerler };
}

// Ortalaması henüz oluşmamış oyuncu, grubun ortalaması kadar sayılır.
function gucleriBelirle(oyuncular) {
  const bilinen = oyuncular.filter((o) => o.ort != null);
  const orta = bilinen.length ? bilinen.reduce((t, o) => t + o.ort, 0) / bilinen.length : 5.5;
  return oyuncular.map((o) => ({ ...o, guc: o.ort ?? orta }));
}

const ortalama = (takim) => takim.reduce((t, o) => t + o.guc, 0) / takim.length;

function sonuc(a, b, kaleciVar) {
  const [ya, yb] = [mevkilereDagit(a, kaleciVar), mevkilereDagit(b, kaleciVar)];
  return { a: ya.yerler, b: yb.yerler, ortA: ortalama(a), ortB: ortalama(b) };
}

// Yönetici takımları sabitlediyse bölünme hazır gelir, yalnızca mevkiler dağıtılır.
export function sabitTakimlar(oyuncular, sabit) {
  if (!sabit || !Array.isArray(sabit.a) || !Array.isArray(sabit.b)) return null;
  const ids = [...sabit.a, ...sabit.b];
  if (!sabit.a.length || !sabit.b.length || Math.abs(sabit.a.length - sabit.b.length) > 1 ||
      ids.length !== oyuncular.length || new Set(ids).size !== ids.length) return null;
  const g = new Map(gucleriBelirle(oyuncular).map((o) => [o.id, o]));
  if (ids.some((id) => !g.has(id))) return null;
  const al = (ids) => ids.map((id) => g.get(id)).filter(Boolean);
  const [a, b] = [al(sabit.a), al(sabit.b)];
  return a.length && b.length && a.length + b.length === oyuncular.length ? sonuc(a, b) : null;
}

export function takimKur(oyuncular) {
  const g = gucleriBelirle(oyuncular).sort((x, y) => x.id - y.id);
  const n = g.length;
  if (n < 2 || n > KADRO) return null;
  const k = Math.ceil(n / 2);

  const adaylar = [];
  let enAzFark = Infinity;
  const tam = (1 << n) - 1;
  for (let maske = 0; maske <= tam; maske++) {
    // Eşit sayıda iki takımda A/B yer değiştirmesi aynı bölünmedir; ilk oyuncu hep A'da.
    if (n % 2 === 0 && !(maske & 1)) continue;
    let adet = 0, ta = 0, tb = 0;
    for (let i = 0; i < n; i++) {
      if (maske & (1 << i)) { adet++; ta += g[i].guc; } else tb += g[i].guc;
    }
    if (adet !== k) continue;
    const fark = Math.abs(ta / k - tb / (n - k));
    adaylar.push({ maske, fark });
    if (fark < enAzFark) enAzFark = fark;
  }

  let en = null;
  const kaleciVar = g.some((o) => mevkiGrubu(o.mevki) === 'K');
  for (const { maske, fark } of adaylar) {
    if (fark > enAzFark + TOLERANS + 1e-9) continue;
    const a = g.filter((_, i) => maske & (1 << i));
    const b = g.filter((_, i) => !(maske & (1 << i)));
    const ceza = hatDengesiCezasi(a, b) + mevkilereDagit(a, kaleciVar).ceza + mevkilereDagit(b, kaleciVar).ceza;
    if (!en || ceza < en.ceza - 1e-9 || (ceza < en.ceza + 1e-9 && fark < en.fark - 1e-9)) {
      en = { a, b, ceza, fark };
    }
  }
  return sonuc(en.a, en.b, kaleciVar);
}
