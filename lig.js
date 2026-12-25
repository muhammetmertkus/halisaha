// Dönem ortalamaları eşit ağırlıktadır; eksik haftalar sıfır sayılmaz.
export function ligTablosu(d) {
  return [...d.oyuncular, ...(d.arsiv ?? [])].map((o) => {
    const puanlar = d.ortalamalar.filter((p) => p.oyuncu === o.id);
    const genel = puanlar.length ? puanlar.reduce((t, p) => t + Number(p.puan), 0) / puanlar.length : null;
    const oylar = (tur) => d.oduller.filter((v) => v.alan === o.id && v.tur === tur).reduce((t, v) => t + v.oy, 0);
    return { ...o, puanlar, genel, mvp: oylar('mvp'), cirkef: oylar('cirkef') };
  }).filter((o) => o.aktif || o.puanlar.length || o.mvp || o.cirkef)
    .sort((a, b) => (b.genel ?? -1) - (a.genel ?? -1) || (a.sira ?? a.id) - (b.sira ?? b.id));
}

// Kart istatistikleri korunur; yalnızca yarış sıralamasından hariç tutulur.
export function ligYarisi(d) {
  const haric = new Set(d.lig_haric ?? []);
  return ligTablosu(d).filter((o) => !haric.has(o.id));
}
