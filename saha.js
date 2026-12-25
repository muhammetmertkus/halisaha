import { HATLAR } from './mevkiler.js';
const SATIR = { K: 8, D: 20, O: 32, F: 44 };
export const UYUM_RENKLERI = ['#ff657c','#ffb552','#61f5b0'];
export const UYUM_ADLARI = ['Farklı mevki','Yan mevki','Asıl mevki'];

export const mevkiUyumu = (o) => !o.mevki ? null : o.mevki === o.gorev ? 2 : (o.yan ?? []).includes(o.gorev) ? 1 : 0;

export function takimYerlesimi(takim, ust) {
  return HATLAR.flatMap((m) => {
    const s = takim.filter((o) => o.yer === m).sort((a, b) => a.id - b.id);
    return s.map((o, i) => {
      const x = (100 / (s.length + 1)) * (i + 1);
      // Üç kişilik satırda kenarlar biraz dışa açılır.
      const sol = s.length === 3 ? [20, 50, 80][i] : x;
      const y = ust ? SATIR[m] : 100 - SATIR[m];
      return { o, x: sol, y, hat: m, uyum: mevkiUyumu(o) };
    });
  });
}

export function baglantiListesi(yerlesim) {
  const hatlar = HATLAR.map((hat) => yerlesim.filter((p) => p.hat === hat)).filter((s) => s.length);
  const baglar = [];
  for (let h = 0; h < hatlar.length; h++) {
    const satir = hatlar[h];
    for (let i = 1; i < satir.length; i++) baglar.push([satir[i - 1], satir[i]]);
    const sonraki = hatlar[h + 1] ?? [];
    for (const a of satir) for (const b of sonraki) {
      if (satir.length === 1 || sonraki.length === 1 || Math.abs(a.x - b.x) <= 35) baglar.push([a, b]);
    }
  }
  return baglar;
}

export function baglantiYolu(a, b) {
    // Aynı yüzde koordinatları kartları ve kabloları her ekran boyunda hizalar.
    const ax = a.x, ay = a.y * 2.12, bx = b.x, by = b.y * 2.12;
    const dx = bx - ax, dy = by - ay, uzunluk = Math.hypot(dx, dy);
    return [0, .24, .4, .48, .56, .72, 1].map((t, n) => {
      const sapma = n === 2 ? .7 : n === 3 ? -.7 : n === 4 ? .35 : 0;
      return `${n ? 'L' : 'M'}${(ax + dx * t - dy / uzunluk * sapma).toFixed(2)},${(ay + dy * t + dx / uzunluk * sapma).toFixed(2)}`;
    }).join(' ');
}
