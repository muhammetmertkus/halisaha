import { ADRES, ANAHTAR, ORNEK } from './ayar.js';
import { ligTablosu, ligYarisi } from './lig.js?v=0.18';
import { KADRO, takimKur, sabitTakimlar } from './takim.js';
import { MEVKILER, MEVKI_ADLARI as MEVKI } from './mevkiler.js';

import { OZELLIKLER, oyuncuKarti, yuzluk, ozellikGeneli, fotografHazirla, kartIndir } from './kart.js?v=0.21';
import { takimYerlesimi, baglantiListesi, baglantiYolu, UYUM_ADLARI } from './saha.js?v=0.19';

const YENILEME = 15000;
const SAKLA = 'halisaha-anahtar';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sayi = (x, k) => x.toLocaleString('tr-TR', { minimumFractionDigits: k, maximumFractionDigits: k });
const puanYazisi = (x) => Number(x).toLocaleString('tr-TR', { maximumFractionDigits: 1 });

let seciliHafta = null;
let d = null; // sunucudan gelen son durum
let bekleyen = 0;
let kuyruk = Promise.resolve();

// Sunucu --------------------------------------------------------------------

const saklanan = {
  al() { try { return localStorage.getItem(SAKLA); } catch { return this.v ?? null; } },
  yaz(v) {
    this.v = v;
    try { v ? localStorage.setItem(SAKLA, v) : localStorage.removeItem(SAKLA); } catch { /* gizli sekme */ }
  },
};

async function cagir(ad, p = {}) {
  let y;
  try {
    y = await fetch(`${ADRES}/rest/v1/rpc/${ad}`, {
      method: 'POST',
      headers: { apikey: ANAHTAR, 'content-type': 'application/json' },
      body: JSON.stringify(p),
      signal: AbortSignal.timeout?.(12000),
    });
  } catch {
    throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.');
  }
  if (!y.ok) throw new Error(`Sunucu isteği kabul etmedi (${y.status}). Sürerse yöneticiye haber ver.`);
  const s = await y.json();
  if (s?.giris) { saklanan.yaz(null); if (d) d.ben = null; }
  if (s?.hata) throw new Error(s.hata);
  return s;
}

// Değişiklikler sırayla gider; ekrana yalnızca en sonuncunun yanıtı işlenir.
function degistir(ad, p) {
  bekleyen++;
  const hafta = seciliHafta;
  const is = kuyruk.then(async () => {
    const s = await cagir(ad, { p_anahtar: saklanan.al(), ...p });
    return s.hafta === hafta ? s : cagir('hafta_durumu', { p_anahtar: saklanan.al(), p_hafta: hafta });
  });
  kuyruk = is.catch(() => {});
  return is.then(
    (s) => { bekleyen--; uyar(); if (!bekleyen && hafta === seciliHafta) uygula(s); return s; },
    (h) => { bekleyen--; throw h; },
  );
}

async function yenile() {
  if (bekleyen || document.hidden) return;
  try {
    const hafta = seciliHafta;
    const s = await cagir('hafta_durumu', { p_anahtar: saklanan.al(), p_hafta: hafta });
    if (bekleyen || hafta !== seciliHafta) return;
    uyar();
    uygula(s);
  } catch (h) { uyar(h.message); }
}

function uygula(s) {
  const ilk = seciliHafta === null;
  if (ilk) seciliHafta = s.hafta;
  if (saklanan.al() && !s.ben) saklanan.yaz(null);
  const ayni = d && JSON.stringify(d) === JSON.stringify(s);
  d = s;
  if (ilk && !bekleyen) {
    const hedef = sekmeIcinHafta(sekme());
    if (hedef != null && hedef !== seciliHafta) { haftayaGec(hedef); return; }
  }
  if (!ayni) ciz();
}

function uyar(m) {
  const u = $('#uyari');
  u.hidden = !m;
  if (m && u.textContent !== m) u.textContent = m;
}

// Hesaplananlar --------------------------------------------------------------

const oyuncu = (id) => [...d.oyuncular, ...(d.arsiv ?? [])].find((o) => o.id === id);
const ben = () => d.ben && oyuncu(d.ben.id);
const asil = () => d.gelenler.slice(0, KADRO).map(oyuncu).filter(Boolean);
const yedek = () => d.gelenler.slice(KADRO).map(oyuncu);
const puanlanacaklar = () => (d.hafta === 0 ? d.oyuncular : asil()).filter((o) => o.id !== d.ben?.id);
const puansizlar = () => puanlanacaklar().filter((o) => !(o.id in d.puanlarim));
const puanAcik = () => d.hafta === 0 ? (d.baslangic_acik || !!d.ben?.yonetici) : d.asama === 'puanlama' && d.gelenler.includes(d.ben?.id);
const ASAMALAR = { hazirlik: 'Kadro hazırlanıyor', puanlama: 'Maç sonrası puanlama açık', tamamlandi: 'Hafta tamamlandı', baslangic: 'Başlangıç puanları' };
const donemAdi = () => d.hafta === 0 ? 'Başlangıç' : `${d.hafta}. hafta`;
function sekmeIcinHafta(s) {
  if (!d?.haftalar?.length) return null;
  if (s === 'puanla') {
    const acik = [...d.haftalar].reverse().find((h) => h.asama === 'puanlama');
    if (acik) return acik.hafta;
    if (d.asama === 'hazirlik') {
      const biten = [...d.haftalar].reverse().find((h) => h.asama !== 'hazirlik');
      if (biten) return biten.hafta;
      if (d.baslangic_acik) return 0;
    }
  } else if (s === 'mac') {
    const son = d.haftalar.at(-1);
    if (son && son.asama === 'hazirlik') return son.hafta;
  }
  return null;
}
async function haftayaGec(hafta) {
  seciliHafta = hafta;
  await yenile();
}

let takimOnbellek = {};
function takimlar() {
  const kadro = asil();
  const k = JSON.stringify([d.denge_modu, d.sabit_takimlar, kadro.map((o) => [o.id, o.ad, o.ort, o.mevki, o.yan])]);
  if (takimOnbellek.k !== k) {
    const t = (d.sabit_takimlar && sabitTakimlar(kadro, d.sabit_takimlar)) || takimKur(kadro);
    takimOnbellek = { k, t };
  }
  return takimOnbellek;
}

function haftaKontrolu() {
  const baslangicVar = d.hafta === 0 || d.ben?.yonetici || d.ortalamalar.some((p) => p.hafta === 0);
  return `<div class="hafta-secimi"><label for="hafta-sec">Dönem</label><select class="yazi" id="hafta-sec" ${bekleyen ? 'disabled' : ''}>
    ${d.haftalar.map((h) => `<option value="${h.hafta}"${d.hafta === h.hafta ? ' selected' : ''}>${h.hafta}. hafta · ${h.tarih.split('-').reverse().join('.')}</option>`).join('')}
    ${baslangicVar ? `<option value="0"${d.hafta === 0 ? ' selected' : ''}>Başlangıç puanları</option>` : ''}</select>
    <span class="asama">${esc(ASAMALAR[d.asama])}</span></div>`;
}

const mevkiYazisi = (o) => o.mevki
  ? `${o.mevki}: ${MEVKI[o.mevki]}` + (o.yan.length ? `, gerekirse ${o.yan.map((m) => `${m}: ${MEVKI[m]}`).join(' veya ')}` : '')
  : 'Mevkisini seçmedi';

const fotoOnbellek = new Map();
const fotoIstekleri = new Map();
let kartGorunumu = 'genel';
const gecerliKartGorunumu = () => (kartGorunumu !== 'genel' && kartGorunumu !== 0 && !d.haftalar.some((h) => h.hafta === kartGorunumu)) ? 'genel' : kartGorunumu;
const kartEtiketi = (h) => h === 'genel' ? 'GENEL' : h === 0 ? 'BAŞLANGIÇ' : `${h}. HAFTA`;
const kartOzellikleri = (id, hafta = 'genel') => hafta === 'genel'
  ? (d.kartlar ?? []).find((o) => o.oyuncu === id)
  : (d.kartlar_haftalik ?? []).find((o) => o.oyuncu === id && o.hafta === hafta);
const kartGeneli = (id, hafta = 'genel') => {
  if (hafta === 'genel') return ligTablosu(d).find((o) => o.id === id)?.genel ?? null;
  const hp = (d.ortalamalar ?? []).find((p) => p.oyuncu === id && p.hafta === hafta);
  if (hp) return Number(hp.puan);
  const oz = kartOzellikleri(id, hafta);
  return oz ? ozellikGeneli(oz) : null;
};
function avatar(o) {
  return `<span class="avatar" aria-hidden="true">${o.foto ? `<img data-foto="${o.id}:${o.foto}" alt="" decoding="async">` : esc(o.ad.slice(0,2).toLocaleUpperCase('tr-TR'))}</span>`;
}
function oyuncuBaglantisi(o, detay = '') {
  return `<button type="button" class="oyuncu-baglanti" data-is="kart" data-kim="${o.id}" aria-label="${esc(o.ad)} oyuncu kartı">${avatar(o)}<span>${esc(o.ad)}${detay ? `<small>${detay}</small>` : ''}</span></button>`;
}
function fotograflariYukle() {
  for (const img of document.querySelectorAll('img[data-foto]')) {
    const k = img.dataset.foto;
    if (fotoOnbellek.has(k)) { img.src = fotoOnbellek.get(k); continue; }
    if (!fotoIstekleri.has(k)) {
      const istek = cagir('oyuncu_foto_al', { p_oyuncu: Number(k.split(':')[0]) }).then((veri) => {
        if (typeof veri !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(veri)) return;
        // Aynı oyuncunun eski fotoğrafını bellekte tutma.
        for (const eski of fotoOnbellek.keys()) if (eski.split(':')[0] === k.split(':')[0]) fotoOnbellek.delete(eski);
        fotoOnbellek.set(k, veri);
        for (const e of document.querySelectorAll(`img[data-foto="${k}"]`)) e.src = veri;
      }).catch(() => {}).finally(() => fotoIstekleri.delete(k));
      fotoIstekleri.set(k, istek);
    }
  }
}
function kartMetniniSigdir(kart) {
  const ad = kart.querySelector('h3');
  if (!ad) return;
  ad.style.removeProperty('font-size');
  const boy = parseFloat(getComputedStyle(ad).fontSize);
  if (ad.scrollWidth > ad.clientWidth) ad.style.fontSize = `${boy * ad.clientWidth / ad.scrollWidth * .98}px`;
}
const kartBoyutIzleyici = new ResizeObserver((kayitlar) => kayitlar.forEach(({target}) => kartMetniniSigdir(target)));
function kartlariOlceklendir() {
  kartBoyutIzleyici.disconnect();
  for (const kart of document.querySelectorAll('.oyuncu-karti')) {
    kartBoyutIzleyici.observe(kart);
    kartMetniniSigdir(kart);
  }
}
document.fonts.ready.then(kartlariOlceklendir);

function kartIcerigi(o) {
  const gorunum = gecerliKartGorunumu();
  const haftalikVeriVar = Array.isArray(d.kartlar_haftalik);
  const ozellik = kartOzellikleri(o.id, gorunum);
  const genel = kartGeneli(o.id, gorunum);
  const etiket = kartEtiketi(gorunum);
  const l = ligTablosu(d).find((x) => x.id === o.id);
  const donemler = [...d.haftalar].reverse();
  const baslangicVar = (d.ortalamalar ?? []).some((p) => p.hafta === 0) || (d.kartlar_haftalik ?? []).some((k) => k.hafta === 0);
  const mvpSayi = gorunum === 'genel'
    ? (l?.mvp ?? 0)
    : (d.oduller ?? []).filter((v) => v.hafta === gorunum && v.alan === o.id && v.tur === 'mvp').reduce((t, v) => t + v.oy, 0);
  const ortaEtiket = gorunum === 'genel' ? 'Maç ortalaması' : gorunum === 0 ? 'Başlangıç puanı' : `${gorunum}. hafta puanı`;
  const secici = `<div class="hafta-secimi kart-gorunum-secim"><label for="kart-gorunum">Kart</label><select class="yazi" id="kart-gorunum" data-kart-gorunum="${o.id}">
    <option value="genel"${gorunum === 'genel' ? ' selected' : ''}>Genel (ortalama)</option>
    ${donemler.map((h) => `<option value="${h.hafta}"${gorunum === h.hafta ? ' selected' : ''}>${h.hafta}. hafta · ${h.tarih.split('-').reverse().join('.')}</option>`).join('')}
    ${baslangicVar ? `<option value="0"${gorunum === 0 ? ' selected' : ''}>Başlangıç puanları</option>` : ''}
  </select></div>`;
  const bosNot = gorunum === 'genel'
    ? 'Özellikler ilk değerlendirmeden sonra görünür.'
    : !haftalikVeriVar
      ? 'Haftalık özellik verisi henüz yüklenmedi.'
      : 'Bu dönem için özellik değerlendirmesi yok.';
  return `${secici}<div class="kart-sahnesi">${oyuncuKarti(o, ozellik, genel, etiket)}</div>
    <div class="kart-istatistik"><div><strong>${genel == null ? '—' : sayi(genel, 2)}</strong><span>${ortaEtiket}</span></div><div><strong>${l?.puanlar.filter((p) => p.hafta > 0).length ?? 0}</strong><span>Puanlanan maç</span></div><div><strong>${mvpSayi}</strong><span>MVP oyu</span></div></div>
    ${!ozellik ? `<p class="kart-bos-not">${bosNot}</p>` : `<dl class="ozellik-detay">${OZELLIKLER.map(([k, ad]) => `<div><dt>${ad}</dt><dd><span style="--deger:${yuzluk(ozellik[k])}%"></span><b>${yuzluk(ozellik[k])}</b></dd></div>`).join('')}</dl>`}`;
}
function kartimEkrani() {
  const o = ben();
  if (!o) return `<div class="bolum-bas"><h2>Oyuncu kartım</h2></div><p class="bos">Kartını görmek için giriş yap.</p><button class="dugme ana genis" data-is="kimlik">Giriş yap</button>`;
  return `<div class="bolum-bas"><h2>Oyuncu kartım</h2><button type="button" class="dugme kart-indir" data-is="kart-indir">↓ PNG indir</button></div>
    <div class="kartim-duzeni"><section>${kartIcerigi(o)}</section><section class="kart-ayarlar"><h3>Kartını düzenle</h3>
    <button class="dugme ana genis" data-is="foto" data-kim="${o.id}">${o.foto ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}</button>
    <button class="dugme genis" data-is="duzenle" data-kim="${o.id}">Mevkimi düzenle</button>
    <p class="soluk">Kart puanların, arkadaşlarının değerlendirmeleriyle güncellenir.</p></section></div>`;
}

// Ekranlar -------------------------------------------------------------------


const TAC = '<svg class="ikon ikon-tac" viewBox="0 0 24 20" aria-hidden="true"><path d="M2 16L0 5l6 5 6-8 6 8 6-5-2 11H2zm0 2h20v2H2v-2z"/></svg>';
const CIRKEF = '<svg class="ikon ikon-cirkef" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4l3 4c1.2-.5 2.6-.8 4-.8s2.8.3 4 .8l3-4 1 6c.6 1.2 1 2.5 1 4 0 4.4-4 8-9 8s-9-3.6-9-8c0-1.5.4-2.8 1-4l1-6zm4.5 9a1.5 1.5 0 100 3 1.5 1.5 0 000-3zm5 0a1.5 1.5 0 100 3 1.5 1.5 0 000-3z"/></svg>';
const CIZGILER = `<svg class="saha-cizgileri" viewBox="0 0 100 190" preserveAspectRatio="none" aria-hidden="true"><rect x="3" y="3" width="94" height="184"/>
  <path d="M3 95h94M24 3v25h52V3M24 187v-25h52v25M38 3v10h24V3M38 187v-10h24v10M42 3V.5h16V3M42 187v2.5h16V187"/><circle cx="50" cy="95" r="13"/></svg>`;

function haftaBirincileri(tur) {
  const oylar = (d.oduller ?? []).filter((o) => o.hafta === d.hafta && o.tur === tur);
  if (!oylar.length) return new Set();
  const en = Math.max(...oylar.map((o) => o.oy));
  return new Set(oylar.filter((o) => o.oy === en).map((o) => o.alan));
}

const haftaOrtalamasiKaydi = (id, h = d.hafta) => d.ortalamalar.find((p) => p.hafta === h && p.oyuncu === id);
const haftaPuani = (id, h = d.hafta) => {
  const k = haftaOrtalamasiKaydi(id, h);
  return k ? Number(k.puan) : null;
};
const gorunenPuan = (o) => (d.hafta === 0 || d.asama !== 'hazirlik') ? haftaPuani(o.id) : o.ort;

function takimBaglantilari(yerlesim) {
  return baglantiListesi(yerlesim).map(([a, b], i) => {
    const yol = baglantiYolu(a, b);
    const degerler = [a.uyum, b.uyum].filter((v) => v != null);
    const uyum = degerler.length ? Math.min(...degerler) : 'belirsiz';
    return `<g class="saha-bagi uyum-${uyum}" style="--gecikme:-${i * .37}s"><path class="bag-hale" d="${yol}"/><path class="bag-kablo" d="${yol}"/><path class="bag-akim" d="${yol}"/></g>`;
  }).join('');
}

function takimCiz(yerlesim, ust, mvpSet, cirkefSet) {
  return yerlesim.map(({ o, x, y, uyum }) => {
    const p = gorunenPuan(o);
    const rozet = `${mvpSet.has(o.id) ? `<span class="rozet rozet-mvp" title="Maçın oyuncusu">${TAC}</span>` : ''}${cirkefSet.has(o.id) ? `<span class="rozet rozet-cirkef" title="Maçın çirkefi">${CIRKEF}</span>` : ''}`;
    const uyumAdi = UYUM_ADLARI[uyum] ?? 'Mevki seçilmemiş';
    return `<li data-oyuncu="${o.id}" class="${ust ? 'a' : 'b'} uyum-${uyum ?? 'belirsiz'}${o.id === d.ben?.id ? ' ben' : ''}" style="left:${x}%;top:${y}%" title="${esc(o.ad)} — ${o.gorev}: ${esc(MEVKI[o.gorev])} · ${uyumAdi}">
      <button type="button" class="saha-oyuncusu mini-kart" data-is="kart" data-kim="${o.id}" aria-label="${esc(o.ad)} oyuncu kartı">
        <span class="mini-portre">${o.foto ? `<img data-foto="${o.id}:${o.foto}" alt="" decoding="async">` : '<svg viewBox="0 0 70 80" aria-hidden="true"><circle cx="35" cy="24" r="15"/><path d="M7 80V66a28 28 0 0 1 56 0v14z"/></svg>'}</span>
        <span class="mini-puan">${p == null ? '—' : yuzluk(p)}</span>${rozet}
        <span class="mini-ad">${esc(o.ad)}</span><span class="mini-mevki" aria-label="${esc(MEVKI[o.gorev])}, ${uyumAdi}"><i aria-hidden="true"></i>${esc(o.gorev)}</span>
      </button></li>`;
  }).join('');
}

function takimPuani(takim, yedekOrt) {
  if (d.asama === 'hazirlik') return asil().every(o=>o.ort==null) ? null : yedekOrt;
  const puanlar=takim.map(o=>haftaPuani(o.id)).filter(x=>x!=null);
  return puanlar.length ? puanlar.reduce((t,x)=>t+x,0)/puanlar.length : null;
}

function macEkrani() {
  if (d.hafta === 0) {
    const liste = d.oyuncular.map((o) => ({ ...o, kayit: haftaOrtalamasiKaydi(o.id, 0) }));
    return `<div class="bolum-bas"><h2>Başlangıç kadrosu</h2><span class="soluk">${liste.length} kişi</span></div>
      <p class="soluk">İlk takımlar bu puanlarla kurulacak.</p>
      <div class="bolum"><a class="dugme ana baglanti" href="#puanla">Başlangıç puanı ver</a></div>
      ${haftaKontrolu()}<ul class="liste bolum">${liste.map((o) => `<li><span class="kim">${oyuncuBaglantisi(o, mevkiYazisi(o))}</span>
        <span class="ort">${o.kayit ? sayi(Number(o.kayit.puan), 2) : '<small class="soluk" style="font:400 .9375rem \'Sofia Sans\'">Henüz puan yok</small>'}</span></li>`).join('')}</ul>`;
  }
  const b = ben();
  const { t } = takimlar();
  const kadro = asil();
  const bekle = yedek();
  const macSonrasi = d.asama !== 'hazirlik';
  const kalan = b ? puansizlar().length : 0;

  const hatirlat = kalan && puanAcik() ? `<a class="hatirlat" href="#puanla">${kalan} oyuncuya daha puan vermedin</a>` : '';

  let saha = '<p class="bos">Takımlar en az 2 kişi gelince burada kurulur.</p>';
  if (t) {
    const ortA = takimPuani(t.a, t.ortA);
    const ortB = takimPuani(t.b, t.ortB);
    const not = macSonrasi ? `${d.hafta}. hafta · Maç sonrası puanları` :
      `${d.sabit_takimlar ? '🔒 Takımlar kilitli' : 'Otomatik denge'} · ${d.hafta === 1 ? 'Başlangıç puanları' : d.denge_modu === 'onceki' ? 'Önceki hafta' : 'Genel ortalama'}`;
    const ort = (x) => x == null ? '' : sayi(x, 2);
    const dizilis = (x) => x.length === 7 ? '<small class="dizilis">2–3–1</small>' : '';
    const mvpSet = haftaBirincileri('mvp');
    const cirkefSet = haftaBirincileri('cirkef');
    const yerA = takimYerlesimi(t.a, true), yerB = takimYerlesimi(t.b, false);
    saha = `<div class="takim-adi a"><span><strong>Atletico Yavuztürk</strong>${dizilis(t.a)}</span><strong>${ort(ortA)}</strong></div>
      <div class="saha">${CIZGILER}<svg class="saha-baglantilari" viewBox="0 0 100 212" preserveAspectRatio="none" aria-hidden="true">${takimBaglantilari(yerA)}${takimBaglantilari(yerB)}</svg><ul class="saha-kadro" aria-label="Maç dizilişi">${takimCiz(yerA, true, mvpSet, cirkefSet)}${takimCiz(yerB, false, mvpSet, cirkefSet)}</ul></div>
      <div class="takim-adi"><span><strong>Real Yavuztürk</strong>${dizilis(t.b)}</span><strong>${ort(ortB)}</strong></div>
      <div class="saha-alt-araclar"><div class="uyum-aciklama"><span>Mevki uyumu</span><span class="uyum-2"><i></i>Asıl</span><span class="uyum-1"><i></i>Yan</span><span class="uyum-0"><i></i>Farklı</span></div><button type="button" class="dugme kadro-indir" data-is="kadro-indir">↓ Kadroyu indir</button></div>
      <p class="saha-notu">${not}</p>`;
  }

  const satir = (o, i) => {
    const p = gorunenPuan(o);
    return `<li><span class="sira">${i + 1}</span><span class="kim">${oyuncuBaglantisi(o)}</span><span class="soluk" title="${o.mevki ? esc(MEVKI[o.mevki]) : ''}">${o.mevki ?? ''}</span>${p == null ? '' : `<strong>${sayi(p, 2)}</strong>`}</li>`;
  };
  const yonetim = !d.ben?.yonetici ? '' : `<div class="hafta-yonetim">
    ${d.asama === 'hazirlik' ? `<button class="dugme ana" data-is="kadro">Bu haftanın kadrosunu seç</button>
      <button class="dugme" data-is="asama" data-deger="puanlama">Maç bitti · Puanlamayı aç</button>` : ''}
    ${d.asama === 'puanlama' ? `<button class="dugme ana" data-is="asama" data-deger="tamamlandi">Puanlamayı tamamla</button>
      <button class="dugme" data-is="asama" data-deger="hazirlik">Hazırlığa dön</button>
      ${d.hafta === d.haftalar.at(-1).hafta ? '<button class="dugme" data-is="hafta-ekle">Sonraki haftayı oluştur</button>' : ''}` : ''}
    ${d.asama === 'tamamlandi' ? `<button class="dugme" data-is="asama" data-deger="puanlama">Puanlamayı yeniden aç</button>
      ${d.hafta === d.haftalar.at(-1).hafta ? '<button class="dugme ana" data-is="hafta-ekle">Sonraki haftayı oluştur</button>' : ''}` : ''}
    ${kadro.length >= 2 ? '<button class="dugme" data-is="takim-duzenle">Takımları düzenle</button>' : ''}
    <button class="dugme" data-is="tarih-duzenle">Tarihi değiştir</button>
    <select class="yazi" id="denge-modu" aria-label="Takım puan hesabı" ${bekleyen ? 'disabled' : ''}>
      <option value="genel"${d.denge_modu !== 'onceki' ? ' selected' : ''}>Takım hesabı: Genel ortalama</option>
      <option value="onceki"${d.denge_modu === 'onceki' ? ' selected' : ''}>Takım hesabı: Önceki hafta puanı</option>
    </select>
    </div>`;
  return `${yonetim ? `<details class="mac-yonetim"><summary>Maç yönetimi</summary>${yonetim}</details>` : ''}<div class="mac"><section aria-label="Takımlar">${hatirlat}${saha}${haftaKontrolu()}</section>
    <div><section class="bolum"><div class="bolum-bas"><h2>Kadro</h2><span class="soluk">${kadro.length} / ${KADRO} kişi</span></div>
      <ol class="liste">${kadro.map(satir).join('') || '<li class="soluk">Henüz gelen yok.</li>'}</ol></section>
    ${bekle.length ? `<section class="bolum"><div class="bolum-bas"><h2>Yedekler</h2></div><p class="soluk">Kadrodan biri çıkınca sıradaki yedek girer.</p><ol class="liste">${bekle.map(satir).join('')}</ol></section>` : ''}</div></div>`;
}

function odulEkrani() {
  if (!d.hafta) return '';
  const oylar = (d.oduller ?? []).filter((o) => o.hafta === d.hafta);
  return `<section class="odul-kartlari bolum">${[['mvp','Maçın oyuncusu',TAC],['cirkef','Maçın çirkefi',CIRKEF]].map(([tur,ad,ikon]) => {
    const liste = oylar.filter((o) => o.tur === tur).sort((a,b) => b.oy-a.oy || a.alan-b.alan);
    const en = liste[0]?.oy;
    const birinciler = liste.filter((o) => o.oy === en);
    return `<div class="odul-karti odul-${tur}"><h2>${ikon}${ad}</h2><p class="odul-sonuc">${birinciler.length ? birinciler.map((o) => `${ikon}${esc(oyuncu(o.alan)?.ad ?? '')}`).join(' / ') : 'Henüz oy yok'}</p>
      ${en ? `<p class="soluk">${en} oy${birinciler.length > 1 ? ' · Eşitlik' : ''}</p>` : ''}
      ${puanAcik() ? `<label for="odul-${tur}">Senin seçimin</label><select class="yazi" id="odul-${tur}" data-odul="${tur}"><option value="">Seçim yok</option>
        ${asil().filter((o) => o.id !== d.ben?.id).map((o) => `<option value="${o.id}"${d.secimlerim[tur] === o.id ? ' selected' : ''}>${esc(o.ad)}</option>`).join('')}</select>` : ''}
      ${liste.length ? `<details><summary>Tüm oylar</summary><ul>${liste.map((o) => `<li>${esc(oyuncu(o.alan)?.ad ?? '')}: ${o.oy} oy</li>`).join('')}</ul></details>` : ''}</div>`;
  }).join('')}</section>`;
}

const puanSecenekleri = (secili) => `<option value="">—</option>${Array.from({length:19},(_,i)=>1+i*.5).map((v)=>`<option value="${v}"${secili===v?' selected':''}>${puanYazisi(v)}</option>`).join('')}`;
const taslakOzellik = new Map();

function puanEkrani() {
  const b = ben();
  if (!b) return `<h2>${donemAdi()} değerlendirmesi</h2><p class="bos">Puan vermek için adını seçip giriş yap.</p>
    <button class="dugme ana genis" data-is="kimlik">Adını seç</button>`;
  if (d.asama === 'hazirlik') return `<h2>${donemAdi()} · Maç bekleniyor</h2><p class="bos">Maçtan sonra puanlama açılacak.</p>
    ${d.ben?.yonetici ? '<button class="dugme ana" data-is="asama" data-deger="puanlama">Maç bitti · Puanlamayı aç</button>' : ''}`;
  const acik = puanAcik();
  const digerleri = puanlanacaklar();
  const not = acik ? '' :
    d.asama === 'tamamlandi' || (d.hafta === 0 && !d.baslangic_acik) ? 'Bu dönemin puanlaması kapandı.' : 'Bu maçta oynamadığın için yalnızca sonuçları görebilirsin.';
  const ortalama = (id) => d.ortalamalar.find((p) => p.hafta === d.hafta && p.oyuncu === id);
  return `${not ? `<p class="soluk">${not}</p>` : ''}
    ${odulEkrani()}
    <ul class="puanlar bolum">${(acik ? digerleri : (d.hafta ? asil() : d.oyuncular)).map((o) => {
      const p = o.id in d.puanlarim ? Number(d.puanlarim[o.id]) : null;
      const oz = taslakOzellik.get(`${d.hafta}:${o.id}`) ?? d.ozelliklerim?.[o.id];
      const sonuc = ortalama(o.id);
      return `<li><div class="bas">${oyuncuBaglantisi(o)}<span>${sonuc ? `${sayi(Number(sonuc.puan),2)} · ${sonuc.oy} oy` : 'Henüz puan yok'}</span></div>
        ${acik ? `<div class="puan-islemleri"><label class="hizli-puan puan-genel"><span>Genel</span><select class="yazi" data-genel-puan="${o.id}" aria-label="${esc(o.ad)} genel puanı">${puanSecenekleri(p)}</select></label>
          <div class="puan-ozellik-izgara">${OZELLIKLER.map(([k, ad, kisa]) => {
            const v = oz?.[k] != null ? Number(oz[k]) : null;
            return `<label class="ozellik-sec" title="${ad}"><span>${kisa}</span><select class="yazi" data-ozellik-puan="${o.id}" data-ozellik-alan="${k}" aria-label="${esc(o.ad)} ${ad}">${puanSecenekleri(v)}</select></label>`;
          }).join('')}</div></div>` : ''}</li>`;
    }).join('')}</ul>`;
}

let ligGorunumu = 'genel';
let ligSirala = 'genel';
const LIG_SIRALAMA = [
  ['genel', 'Genel ortalama'],
  ...OZELLIKLER.map(([k, ad, kisa]) => [k, `${ad} (${kisa})`]),
  ['mvp', 'MVP oyu'],
  ['cirkef', 'Çirkef oyu'],
];
function ligYonetimi() {
  if (!d.ben?.yonetici) return '';
  const haric = new Set(d.lig_haric ?? []);
  const oyuncular = [...d.oyuncular, ...(d.arsiv ?? [])];
  return `<details class="lig-yonetim"><summary>Lig yarışını yönet <small>${haric.size} oyuncu dışarıda</small></summary>
    <p class="soluk">Düzenli gelmeyen oyuncuları yarıştan çıkarabilir, istediğinde geri alabilirsin. Hesapları ve geçmiş puanları korunur.</p>
    <ul class="liste">${oyuncular.map((o) => {
      const disarida = haric.has(o.id);
      return `<li><span class="kim">${esc(o.ad)}<small>${disarida ? 'Yarış dışında' : 'Lig yarışında'}</small></span>
        <button type="button" class="dugme${disarida ? ' ana' : ''}" data-is="lig-yarisi" data-kim="${o.id}" data-deger="${disarida}" aria-label="${esc(o.ad)} oyuncusunu ${disarida ? 'lig yarışına geri al' : 'lig yarışından çıkar'}" ${bekleyen ? 'disabled' : ''}>${disarida ? 'Geri al' : 'Yarıştan çıkar'}</button></li>`;
    }).join('')}</ul></details>`;
}

function ligEkrani() {
  const donemler = [...d.haftalar].reverse();
  const baslangicVar = d.ortalamalar.some((p) => p.hafta === 0);
  if (ligGorunumu !== 'genel' && ligGorunumu !== 0 && !d.haftalar.some((h) => h.hafta === ligGorunumu)) {
    ligGorunumu = 'genel';
  }
  const l = ligYarisi(d);
  const seciliHafta = ligGorunumu === 'genel' ? null : ligGorunumu;
  const haftaAdi = seciliHafta === 0 ? 'Başlangıç' : `${seciliHafta}. hafta`;
  const oylarHafta = (id, tur) => (d.oduller ?? [])
    .filter((v) => v.hafta === seciliHafta && v.alan === id && v.tur === tur)
    .reduce((t, v) => t + v.oy, 0);
  const siralaDegeri = (o, anahtar) => {
    if (anahtar === 'genel') return seciliHafta == null ? (o.genel ?? -1) : (o.haftaPuan ?? -1);
    if (anahtar === 'mvp') return seciliHafta == null ? o.mvp : o.haftaMvp;
    if (anahtar === 'cirkef') return seciliHafta == null ? o.cirkef : o.haftaCirkef;
    return o.ozellik?.[anahtar] != null ? Number(o.ozellik[anahtar]) : -1;
  };
  const satirlar = l
    .map((o) => {
      const hp = seciliHafta == null ? null : o.puanlar.find((p) => p.hafta === seciliHafta);
      const oz = kartOzellikleri(o.id, seciliHafta == null ? 'genel' : seciliHafta);
      return {
        ...o,
        ozellik: oz,
        haftaPuan: hp ? Number(hp.puan) : null,
        haftaMvp: seciliHafta ? oylarHafta(o.id, 'mvp') : 0,
        haftaCirkef: seciliHafta ? oylarHafta(o.id, 'cirkef') : 0,
      };
    })
    .sort((a, b) => siralaDegeri(b, ligSirala) - siralaDegeri(a, ligSirala)
      || siralaDegeri(b, 'genel') - siralaDegeri(a, 'genel')
      || (b.genel ?? -1) - (a.genel ?? -1)
      || (a.sira ?? a.id) - (b.sira ?? b.id));
  const enMvp = Math.max(0, ...satirlar.map((o) => (seciliHafta == null ? o.mvp : o.haftaMvp)));
  const enCirkef = Math.max(0, ...satirlar.map((o) => (seciliHafta == null ? o.cirkef : o.haftaCirkef)));
  const cirkef = satirlar
    .map((o) => ({ ...o, c: seciliHafta == null ? o.cirkef : o.haftaCirkef }))
    .filter((o) => o.c)
    .sort((a, b) => b.c - a.c);
  const siraBasligi = (anahtar, etiket) => `<th class="${ligSirala === anahtar ? 'sirali' : ''}"><button type="button" class="lig-sirala-baslik" data-is="lig-sirala" data-deger="${anahtar}" aria-pressed="${ligSirala === anahtar}">${etiket}</button></th>`;
  return `<div class="bolum-bas lig-baslik"><h2>${seciliHafta == null ? 'Genel lig sıralaması' : `${haftaAdi} · Lig`}</h2><span class="soluk">${satirlar.length} oyuncu</span></div>
    ${ligYonetimi()}
    <div class="lig-kontroller">
      <div class="hafta-secimi"><label for="lig-gorunum">Görünüm</label><select class="yazi" id="lig-gorunum">
        <option value="genel"${ligGorunumu === 'genel' ? ' selected' : ''}>Genel (tüm zamanlar)</option>
        ${donemler.map((h) => `<option value="${h.hafta}"${ligGorunumu === h.hafta ? ' selected' : ''}>${h.hafta}. hafta · ${h.tarih.split('-').reverse().join('.')}</option>`).join('')}
        ${baslangicVar ? `<option value="0"${ligGorunumu === 0 ? ' selected' : ''}>Başlangıç puanları</option>` : ''}
      </select></div>
      <div class="hafta-secimi"><label for="lig-sirala">Sırala</label><select class="yazi" id="lig-sirala">
        ${LIG_SIRALAMA.map(([k, ad]) => `<option value="${k}"${ligSirala === k ? ' selected' : ''}>${ad}</option>`).join('')}
      </select></div>
    </div>
    <p class="soluk">${seciliHafta == null ? 'Tüm zamanlar' : `${haftaAdi} sonuçları`} · ${LIG_SIRALAMA.find(([k]) => k === ligSirala)?.[1] ?? 'Genel ortalama'} sıralaması</p>
    <div class="tablo-kaydir bolum lig-tablo-kaydir lig-genis-kaydir"><table class="lig-tablosu lig-tablosu-genis"><thead><tr><th>#</th><th>Oyuncu</th>${siraBasligi('genel', seciliHafta == null ? 'Genel' : haftaAdi)}${OZELLIKLER.map(([k, , kisa]) => siraBasligi(k, kisa)).join('')}${siraBasligi('mvp', 'MVP')}${siraBasligi('cirkef', 'Çirkef')}${seciliHafta == null ? '<th>Dönem</th>' : '<th>Genel</th>'}</tr></thead><tbody>
      ${satirlar.map((o, i) => {
        const mvp = seciliHafta == null ? o.mvp : o.haftaMvp;
        const cir = seciliHafta == null ? o.cirkef : o.haftaCirkef;
        const anaPuan = seciliHafta == null ? o.genel : o.haftaPuan;
        return `<tr><td>${i + 1}</td><th scope="row"><div class="lig-oyuncu">${oyuncuBaglantisi(o)}${(mvp && mvp === enMvp) || (cir && cir === enCirkef) ? `<span class="lig-rozetler">${mvp && mvp === enMvp ? TAC : ''}${cir && cir === enCirkef ? CIRKEF : ''}</span>` : ''}</div>${o.aktif ? '' : '<small class="soluk"> · Silindi</small>'}</th><td class="${ligSirala === 'genel' ? 'sirali' : ''}"><strong>${anaPuan == null ? '—' : sayi(anaPuan, 2)}</strong></td>${OZELLIKLER.map(([k]) => `<td class="${ligSirala === k ? 'sirali' : ''}">${yuzluk(o.ozellik?.[k]) ?? '—'}</td>`).join('')}<td class="${ligSirala === 'mvp' ? 'sirali' : ''}">${mvp}</td><td class="${ligSirala === 'cirkef' ? 'sirali' : ''}">${cir}</td><td>${seciliHafta == null ? o.puanlar.length : (o.genel == null ? '—' : sayi(o.genel, 2))}</td></tr>`;
      }).join('')}</tbody></table></div>
    <section class="bolum"><h2>${CIRKEF}${seciliHafta == null ? 'En çok çirkef oyu alanlar' : `${haftaAdi} · Çirkef oyları`}</h2><p class="soluk">${seciliHafta == null ? 'Bütün haftalardaki çirkef oylarının toplamı.' : 'Bu haftadaki çirkef oyları.'}</p><ol class="liste">${cirkef.map((o, i) => `<li><span class="sira">${i + 1}</span><span class="kim">${i === 0 ? CIRKEF : ''}${oyuncuBaglantisi(o)}</span><strong>${o.c} oy</strong></li>`).join('') || '<li class="soluk">Henüz çirkef oyu yok.</li>'}</ol></section>`;
}

function oyuncuEkrani() {
  const y = d.ben?.yonetici;
  const l = d.oyuncular;
  const genel = new Map(ligTablosu(d).map((o) => [o.id,o.genel]));
  return `<div class="bolum-bas"><h2>Geniş kadro</h2><span class="soluk">${l.length} kişi</span></div>
    <ul class="liste">${l.map((o) => `<li><span class="kim">${oyuncuBaglantisi(o, mevkiYazisi(o))}</span>
      <span class="ort">${genel.get(o.id) == null ? `<small class="soluk" style="font:400 .9375rem 'Sofia Sans'">Henüz puan yok</small>` : sayi(genel.get(o.id), 2)}</span>
      ${y || o.id === d.ben?.id ? `<button type="button" class="dugme" data-is="duzenle" data-kim="${o.id}" aria-label="${esc(o.ad)}: düzenle">Düzenle</button>` : ''}</li>`).join('')}</ul>
    ${y ? '<button type="button" class="dugme genis bolum" data-is="ekle">Oyuncu ekle</button>' : ''}
    ${y && d.arsiv.length ? `<details class="bolum"><summary>Silinen oyuncular (${d.arsiv.length})</summary><ul class="liste">${d.arsiv.map((o) => `<li><span class="kim">${oyuncuBaglantisi(o)}</span><button class="dugme" data-is="geri-al" data-kim="${o.id}">Geri ekle</button></li>`).join('')}</ul></details>` : ''}`;
}

const oyFiltresi = { veren: '', alan: '' };
function oyEkrani() {
  if (!ben()) return `<h2>Kim kime kaç puan verdi?</h2><p class="bos">Puan dökümünü görmek için giriş yap.</p>
    <button type="button" class="dugme ana genis" data-is="kimlik">Adını seç</button>`;
  if (d.oy_gorebilir === false) return `<h2>Kim kime kaç puan verdi?</h2><p class="bos">Puan dökümünü görme yetkisi şu an kapalı. Yalnızca yönetici ve izin verilen oyuncular görebilir.</p>`;
  for (const k of Object.keys(oyFiltresi)) {
    if (oyFiltresi[k] && !oyuncu(Number(oyFiltresi[k]))) oyFiltresi[k] = '';
  }
  const tumu = d.oylar ?? [];
  const kisiler = [...d.oyuncular,...d.arsiv];
  const oylar = tumu.filter((o) => (!oyFiltresi.veren || o.veren === Number(oyFiltresi.veren)) &&
    (!oyFiltresi.alan || o.alan === Number(oyFiltresi.alan)));
  const filtre = (k, ad) => `<div><label for="oy-${k}">${ad}</label><select class="yazi" id="oy-${k}" data-oy-filtre="${k}" aria-controls="oy-tablosu">
    <option value="">Herkes</option>${kisiler.map((o) => `<option value="${o.id}"${oyFiltresi[k] === String(o.id) ? ' selected' : ''}>${esc(o.ad)}</option>`).join('')}</select></div>`;
  const y = d.ben?.yonetici;
  const verenler = [...new Set(tumu.map((o) => o.veren))].map((id) => oyuncu(id)).filter(Boolean);
  const ozMap = new Map((d.ozellik_oylari ?? []).map((o) => [`${o.veren}:${o.alan}`, o]));
  const satirHtml = (o) => {
    const oz = ozMap.get(`${o.veren}:${o.alan}`);
    const ozSatir = oz
      ? `<tr class="oy-ozellik-satir"><td colspan="${y ? 4 : 3}"><div class="oy-ozellikler">${OZELLIKLER.map(([k, ad, kisa]) => `<span title="${ad}"><b>${kisa}</b> ${puanYazisi(oz[k])}</span>`).join('')}</div></td></tr>`
      : '';
    return `<tr${oz ? ' class="oy-ana-satir"' : ''}><td>${esc(oyuncu(o.veren)?.ad ?? '')}</td><td>${esc(oyuncu(o.alan)?.ad ?? '')}</td><td><strong>${puanYazisi(o.puan)}</strong><span class="soluk"> / 10</span></td>${y ? `<td><button type="button" class="dugme" data-is="oy-sil" data-veren="${o.veren}" data-alan="${o.alan}">Sil</button></td>` : ''}</tr>${ozSatir}`;
  };
  return `<div class="bolum-bas"><h2>${donemAdi()} · Verilen puanlar</h2><span class="soluk" aria-live="polite">${oylar.length} / ${tumu.length} oy</span></div>

    <div class="puan-verenler">
      <p class="soluk">Puan verenler (${verenler.length} kişi):</p>
      <div class="veren-listesi">${verenler.length ? verenler.map((o) => `<span class="veren-etiket">${esc(o.ad)}</span>`).join('') : '<span class="soluk">Henüz kimse puan vermedi.</span>'}</div>
    </div>
    <div class="oy-filtreleri">${filtre('veren', 'Puan veren')}${filtre('alan', 'Puan alan')}</div>
    <table class="oy-tablosu" id="oy-tablosu"><thead><tr><th scope="col">Puan veren</th><th scope="col">Puan alan</th><th scope="col">Puan</th>${y ? '<th scope="col"></th>' : ''}</tr></thead>
      <tbody>${oylar.map(satirHtml).join('') ||
        `<tr><td colspan="${y ? 4 : 3}" class="bos">Bu seçimde gösterilecek puan yok.</td></tr>`}</tbody></table>
    ${y ? '<div class="bolum"><button type="button" class="dugme" data-is="sifirla">Puanları / veritabanını sıfırla</button></div>' : ''}`;
}

function yonetimEkrani() {
  if (!d.ben?.yonetici) return `<h2>Yönetim</h2><p class="bos">Bu bölüm yalnızca yöneticiler içindir.</p>`;
  const kadro = asil();
  return `<div class="bolum-bas"><h2>Yönetim paneli</h2><span class="soluk">${donemAdi()}</span></div>
    <section class="bolum"><h3>Hafta ve maç ayarları</h3>
      <div class="hafta-yonetim">
        ${d.hafta > 0 && d.asama === 'hazirlik' ? `<button class="dugme ana" data-is="kadro">Bu haftanın kadrosunu seç</button>
          <button class="dugme" data-is="asama" data-deger="puanlama">Maç bitti · Puanlamayı aç</button>` : ''}
        ${d.hafta > 0 && d.asama === 'puanlama' ? `<button class="dugme ana" data-is="asama" data-deger="tamamlandi">Puanlamayı tamamla</button>
          <button class="dugme" data-is="asama" data-deger="hazirlik">Hazırlığa dön</button>
          ${d.hafta === d.haftalar.at(-1).hafta ? '<button class="dugme" data-is="hafta-ekle">Sonraki haftayı oluştur</button>' : ''}` : ''}
        ${d.hafta > 0 && d.asama === 'tamamlandi' ? `<button class="dugme" data-is="asama" data-deger="puanlama">Puanlamayı yeniden aç</button>
          ${d.hafta === d.haftalar.at(-1).hafta ? '<button class="dugme ana" data-is="hafta-ekle">Sonraki haftayı oluştur</button>' : ''}` : ''}
        ${d.hafta > 0 && kadro.length >= 2 ? '<button class="dugme" data-is="takim-duzenle">Takımları düzenle</button>' : ''}
        ${d.hafta > 0 ? `<button class="dugme" data-is="tarih-duzenle">Tarihi değiştir</button>
          <select class="yazi" id="denge-modu-yonetim" data-denge-modu aria-label="Takım puan hesabı" ${bekleyen ? 'disabled' : ''}>
            <option value="genel"${d.denge_modu !== 'onceki' ? ' selected' : ''}>Takım hesabı: Genel ortalama</option>
            <option value="onceki"${d.denge_modu === 'onceki' ? ' selected' : ''}>Takım hesabı: Önceki hafta puanı</option>
          </select>` : ''}
        ${d.hafta !== 0 ? '<button class="dugme" data-is="baslangic">Başlangıç puanlarını düzenle</button>' : ''}
      </div>
    </section>
    <section class="bolum"><div class="bolum-bas"><h3>Oyuncular, PIN ve yetkiler</h3><button type="button" class="dugme ana" data-is="ekle">Oyuncu ekle</button></div>
      <ul class="liste">${d.oyuncular.map((o) => `<li><span class="kim">${esc(o.ad)}${o.yonetici ? ' <small class="admin-etiket">ADMIN</small>' : ''}<small>${o.kayitli ? 'PIN tanımlı' : 'PIN yok'}</small></span>
        <button type="button" class="dugme" data-is="duzenle" data-kim="${o.id}">Düzenle / PIN / Yetki</button></li>`).join('')}</ul>
      ${d.arsiv.length ? `<details class="bolum"><summary>Silinen oyuncular (${d.arsiv.length})</summary><ul class="liste">${d.arsiv.map((o) => `<li><span class="kim">${oyuncuBaglantisi(o)}</span><button class="dugme" data-is="geri-al" data-kim="${o.id}">Geri ekle</button></li>`).join('')}</ul></details>` : ''}
    </section>
    <section class="bolum"><h3>Puanlar ve veritabanı</h3>
      <div class="hafta-yonetim">
        <a class="dugme baglanti" href="#oylar">Verilen puanları gör / oy sil</a>
        <button type="button" class="dugme" data-is="gorunurluk">Puan görünürlüğü</button>
        <button type="button" class="dugme" data-is="sifirla">Puanları / veritabanını sıfırla</button>
      </div>
      <p class="soluk">Şu anki puan dökümü: ${d.oy_gorunurluk === 'yonetici' ? 'Yalnızca yöneticiler' : d.oy_gorunurluk === 'secili' ? `Yönetici + ${(d.oy_gorenler ?? []).length} seçili oyuncu` : 'Giriş yapan herkes'}</p>
    </section>`;
}

const EKRANLAR = { kartim: kartimEkrani, mac: macEkrani, puanla: puanEkrani, oyuncular: oyuncuEkrani, oylar: oyEkrani, lig: ligEkrani, yonetim: yonetimEkrani };
const sekme = () => (Object.hasOwn(EKRANLAR, location.hash.slice(1)) ? location.hash.slice(1) : 'mac');

let oncekiSekme;
function ciz() {
  if (!d) return;
  const s = sekme();
  for (const a of document.querySelectorAll('.sekmeler a')) {
    if (a.hash === `#${s}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#kimlik').hidden = false;
  $('#kimlik').textContent = ben()?.ad ?? 'Adını seç';
  $('#sekme-oylar').hidden = !d.oy_gorebilir;
  $('#sekme-yonetim').hidden = !d.ben?.yonetici;

  // Yeniden çizimden sonra odak ve sahadaki oyuncuların eski yerleri korunur.
  const o = document.activeElement?.dataset;
  const odakId = $('#icerik').contains(document.activeElement) ? document.activeElement.id : '';
  const odak = o?.is && $('#icerik').contains(document.activeElement)
    ? `[data-is="${o.is}"]${o.kim ? `[data-kim="${o.kim}"][data-deger="${o.deger}"]` : ''}` : null;
  const eski = new Map([...document.querySelectorAll('.saha li')].map((e) => [e.dataset.oyuncu, [e.style.left, e.style.top]]));

  $('#icerik').innerHTML = EKRANLAR[s]() + (['puanla','oylar','yonetim'].includes(s) ? haftaKontrolu() : '');
  fotograflariYukle();
  kartlariOlceklendir();
  if (oncekiSekme !== s && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('#icerik').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  oncekiSekme = s;
  requestAnimationFrame(sekmeIsaretiniTasi);

  if (odak) $('#icerik').querySelector(odak)?.focus({ preventScroll: true });
  else if (odakId) document.getElementById(odakId)?.focus({ preventScroll: true });
  const oynayan = [...document.querySelectorAll('.saha li')].filter((e) => eski.has(e.dataset.oyuncu))
    .map((e) => [e, e.style.left, e.style.top]);
  for (const [e] of oynayan) [e.style.left, e.style.top] = eski.get(e.dataset.oyuncu);
  if (oynayan.length) {
    void $('.saha').offsetWidth;
    for (const [e, sol, ust] of oynayan) [e.style.left, e.style.top] = [sol, ust];
  }
}

function sekmeIsaretiniTasi() {
  const a = document.querySelector('.sekmeler a[aria-current]');
  const isaret = $('.sekme-isaret');
  if (a) { isaret.style.width = `${a.offsetWidth}px`; isaret.style.transform = `translateX(${a.offsetLeft}px)`; }
}
addEventListener('resize', sekmeIsaretiniTasi);

// Pencereler -----------------------------------------------------------------

const pencere = $('#pencere');

function ac(html, gonder) {
  pencere.innerHTML = `<form method="dialog">${html}<p class="hata" role="alert" hidden></p></form>`;
  const f = pencere.firstChild;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const dugme = e.submitter;
    if (dugme) dugme.disabled = true;
    try { await gonder(new FormData(f, dugme), dugme?.value); } catch (h) { pencereHatasi(h.message); }
    if (dugme) dugme.disabled = false;
  };
  if (!pencere.open) pencere.showModal();
  fotograflariYukle();
  kartlariOlceklendir();
}
function pencereHatasi(m) { const h = pencere.querySelector('.hata'); h.textContent = m; h.hidden = false; }
pencere.addEventListener('click', (e) => { if (e.target === pencere) pencere.close(); });

const VAZGEC = '<button type="button" class="dugme" data-is="kapat">Vazgeç</button>';

function kartPenceresi(o) {
  ac(`<div class="pencere-bas"><h2>Oyuncu kartı</h2><button type="button" class="ikon-dugme" data-is="kapat" aria-label="Kapat">×</button></div>
    ${kartIcerigi(o)}${o.id === d.ben?.id ? '<button type="button" class="dugme ana genis" data-is="kart-indir">↓ Kartımı indir</button>' : ''}${d.ben && (d.ben.yonetici || o.id === d.ben.id) && o.aktif ? `<div class="kart-eylemler"><button type="button" class="dugme ana" data-is="foto" data-kim="${o.id}">${o.foto ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}</button><button type="button" class="dugme" data-is="duzenle" data-kim="${o.id}">Düzenle</button></div>` : ''}`, async () => {});
}
function ozellikPenceresi(o) {
  if (!puanAcik() || o.id === d.ben?.id) return;
  const hafta = d.hafta;
  const eski = d.ozelliklerim?.[o.id];
  ac(`<div class="pencere-bas"><h2>${esc(o.ad)}</h2><button type="button" class="ikon-dugme" data-is="kapat" aria-label="Kapat">×</button></div>
    <p class="soluk">Hız, şut, pas, dribbling, defans ve fizik · 1–10</p>
    <div class="ozellik-formu">${OZELLIKLER.map(([k, ad]) => `<label for="oz-${k}"><span>${ad}</span><output for="oz-${k}">${puanYazisi(eski?.[k] ?? d.puanlarim[o.id] ?? 5)}</output><input id="oz-${k}" name="${k}" type="range" min="1" max="10" step="0.5" value="${eski?.[k] ?? d.puanlarim[o.id] ?? 5}"></label>`).join('')}</div>
    <div class="ozellik-genel"><span>Genel puan</span><strong id="ozellik-genel"></strong></div>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Puanları kaydet</button></div>`, async (v) => {
      const ozellikler = Object.fromEntries(OZELLIKLER.map(([k]) => [k, Number(v.get(k))]));
      await degistir('oyuncu_ozellik_ver', { p_hafta: hafta, p_alan: o.id, p_ozellikler: ozellikler });
      pencere.close();
    });
  const guncelle = () => {
    const v = {};
    for (const [k] of OZELLIKLER) {
      const e = pencere.querySelector(`[name="${k}"]`);
      v[k] = Number(e.value);
      e.previousElementSibling.textContent = puanYazisi(v[k]);
      e.style.setProperty('--ilerleme', `${(v[k]-1)/9*100}%`);
    }
    $('#ozellik-genel').textContent = `${puanYazisi(ozellikGeneli(v))} / 10`;
  };
  pencere.querySelector('.ozellik-formu').oninput = guncelle;
  guncelle();
}
function fotoPenceresi(o) {
  let yeni;
  ac(`<div class="pencere-bas"><h2>${esc(o.ad)} · Fotoğraf</h2><button type="button" class="ikon-dugme" data-is="kapat" aria-label="Kapat">×</button></div>
    <div class="foto-onizleme">${o.foto ? `<img data-foto="${o.id}:${o.foto}" alt="${esc(o.ad)}">` : '<span>Fotoğraf seç</span>'}</div>
    <label class="foto-sec dugme genis" for="foto-dosya">Galeriden seç<input id="foto-dosya" type="file" accept="image/jpeg,image/png,image/webp"></label>
    <p class="soluk">Yüzünün net göründüğü bir portre seç.</p>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana" value="kaydet" disabled>Kaydet</button></div>
    ${o.foto ? '<button class="dugme genis" value="kaldir" formnovalidate>Fotoğrafı kaldır</button>' : ''}`, async (v, is) => {
      if (is !== 'kaldir' && !yeni) throw new Error('Önce bir fotoğraf seç.');
      await degistir('oyuncu_foto_kaydet', { p_oyuncu: o.id, p_veri: is === 'kaldir' ? null : yeni });
      kartPenceresi(oyuncu(o.id));
    });
  $('#foto-dosya').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const kaydet = pencere.querySelector('[value="kaydet"]');
    kaydet.disabled = true; yeni = undefined;
    try {
      const veri = await fotografHazirla(f);
      // Dosya işlenirken pencere kapatılmış/değiştirilmiş olabilir.
      if (!pencere.contains(kaydet)) return;
      yeni = veri;
      pencere.querySelector('.foto-onizleme').innerHTML = `<img src="${veri}" alt="Yeni fotoğraf">`;
      kaydet.disabled = false;
      pencere.querySelector('.hata').hidden = true;
    } catch(h) { if (pencere.contains(kaydet)) pencereHatasi(h.message); }
  };
}

function girisPenceresi() {
  ac(`<h2>Sen kimsin?</h2>
    <fieldset><legend>Adın</legend><div class="secenekler">${d.oyuncular.map((o) =>
      `<label><input type="radio" name="kim" value="${o.id}" required><span>${esc(o.ad)}</span></label>`).join('')}</div></fieldset>
    <div><label class="alan" for="pin">PIN</label>
      <input class="yazi pin" id="pin" name="pin" type="password" inputmode="numeric" autocomplete="off" pattern="[0-9]{4}" maxlength="4" required title="4 rakam">
      <p class="soluk" id="pin-notu">Yöneticinin sana verdiği 4 rakamlı PIN’i gir.</p></div>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Giriş yap</button></div>`,
  async (v) => {
    const s = await cagir('giris', { p_oyuncu: Number(v.get('kim')), p_pin: v.get('pin') });
    saklanan.yaz(s.anahtar);
    uygula(await cagir('hafta_durumu', { p_anahtar: s.anahtar, p_hafta: seciliHafta }));
    uyar();
    if (ben() && !ben().mevki) duzenlePenceresi(ben()); else pencere.close();
  });
  pencere.querySelector('fieldset').onchange = (e) => {
    const o = oyuncu(Number(e.target.value));
    $('#pin-notu').textContent = o.kayitli ? `${o.ad} için belirlenmiş PIN’i gir.` : 'Bu hesabın PIN’i henüz belirlenmedi. Yöneticiye haber ver.';
  };
}

function duzenlePenceresi(o) {
  const kendim = o.id === d.ben.id;
  const y = d.ben.yonetici;
  const secenek = (tur, ad, secili) => MEVKILER.map((m) =>
    `<label><input type="${tur}" name="${ad}" value="${m}"${secili(m) ? ' checked' : ''}><span><b>${m}</b>${MEVKI[m]}</span></label>`).join('');
  ac(`<h2>${kendim ? 'Hangi mevkide oynarsın?' : esc(o.ad)}</h2>
    ${y ? `<div><label class="alan" for="ad">Ad</label><input class="yazi" id="ad" name="ad" value="${esc(o.ad)}" minlength="2" maxlength="24" required autocomplete="off"></div>` : ''}
    <button type="button" class="dugme genis" data-is="foto" data-kim="${o.id}">${o.foto ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}</button>
    <fieldset><legend>Asıl mevki</legend><div class="secenekler mevki-secimi">${secenek('radio', 'mevki', (m) => o.mevki === m)}</div></fieldset>
    <fieldset><legend>Gerekirse oynayabileceği</legend>
      <div class="secenekler mevki-secimi">${secenek('checkbox', 'yan', (m) => o.yan.includes(m))}</div></fieldset>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana" value="kaydet">Kaydet</button></div>
    ${y ? `<div class="yonetim">
      <button class="dugme" value="pin" formnovalidate>PIN belirle</button>
      ${!kendim ? `<button class="dugme" value="yonetici" formnovalidate>${o.yonetici ? 'Yöneticiliği al' : 'Yönetici yap'}</button>
      <button class="dugme" value="sil" formnovalidate>Oyuncuyu sil</button>` : ''}</div>` : ''}`,
  async (v, is) => {
    if (is === 'pin') {
      pinPenceresi(o);
      return;
    } else if (is === 'yonetici') {
      await degistir('yonetici_kaydet', { p_oyuncu: o.id, p_yonetici: !o.yonetici });
    } else if (is === 'sil') {
      if (!confirm(`${o.ad} geniş kadrodan silinsin mi? Geçmiş maçları ve puanları korunur. Silinen oyunculardan geri ekleyebilirsin.`)) return;
      await degistir('oyuncu_kaydet', { p_oyuncu: o.id, p_ad: o.ad, p_aktif: false });
    } else {
      const ad = v.get('ad')?.trim();
      if (y && ad !== o.ad) await degistir('oyuncu_kaydet', { p_oyuncu: o.id, p_ad: ad, p_aktif: true });
      await degistir('mevki_kaydet', { p_oyuncu: o.id, p_mevki: v.get('mevki') || null, p_yan: v.getAll('yan') });
    }
    pencere.close();
  });
  // Asıl mevki aynı zamanda yan mevki olamaz.
  const f = pencere.firstChild;
  const esitle = () => {
    const m = new FormData(f).get('mevki');
    for (const c of f.querySelectorAll('[name=yan]')) { c.disabled = c.value === m; if (c.disabled) c.checked = false; }
  };
  f.onchange = esitle;
  esitle();
}

const PIN_ALANI = `<div><label class="alan" for="yeni-pin">4 rakamlı PIN</label>
  <input class="yazi pin" id="yeni-pin" name="pin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4}" minlength="4" maxlength="4" required title="4 rakam"></div>`;

function pinPenceresi(o) {
  ac(`<h2>${esc(o.ad)}: PIN belirle</h2>${PIN_ALANI}
    <p class="soluk">Kaydedince bu oyuncunun açık oturumları kapanır.</p>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">PIN’i kaydet</button></div>`,
  async (v) => {
    await degistir('pin_kaydet', { p_oyuncu: o.id, p_pin: v.get('pin') });
    pencere.close();
  });
}

function eklePenceresi() {
  ac(`<h2>Oyuncu ekle</h2><div><label class="alan" for="ad">Ad</label>
    <input class="yazi" id="ad" name="ad" minlength="2" maxlength="24" required autocomplete="off"></div>${PIN_ALANI}
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Oyuncu ekle</button></div>`,
  async (v) => {
    const ad = v.get('ad').trim();
    const s = await degistir('oyuncu_kaydet', { p_oyuncu: null, p_ad: ad, p_aktif: true });
    const o = s.oyuncular.find((o) => o.ad === ad);
    await degistir('pin_kaydet', { p_oyuncu: o.id, p_pin: v.get('pin') });
    pencere.close();
  });
}

function kadroPenceresi() {
  ac(`<h2>${donemAdi()} · Maça gelenler</h2><p class="soluk">Geniş kadrodan en fazla 14 oyuncu seç. Bu seçim yalnızca bu haftayı etkiler.</p>
    <p id="kadro-sayi" aria-live="polite"></p><fieldset><legend>Oyuncular</legend><div class="kadro-secimi">${d.oyuncular.map((o) =>
      `<label><input type="checkbox" name="kadro" value="${o.id}"${d.gelenler.includes(o.id) ? ' checked' : ''}><span>${esc(o.ad)}</span><small>${o.mevki ?? ''}</small></label>`).join('')}</div></fieldset>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Kadroyu kaydet</button></div>`,async (v) => {
      await degistir('hafta_kadro_kaydet',{p_hafta:d.hafta,p_oyuncular:v.getAll('kadro').map(Number)}); pencere.close();
    });
  const say = () => {
    const n=pencere.querySelectorAll('[name=kadro]:checked').length;
    $('#kadro-sayi').textContent=`${n} / 14 oyuncu seçildi`;
    pencere.querySelector('button.ana').disabled=n>14;
  };
  pencere.firstChild.onchange=say; say();
}

function takimDuzenlePenceresi() {
  const { t } = takimlar();
  if (!t) return;
  const aSet = new Set(t.a.map((o) => o.id));
  const kadro = asil();
  ac(`<h2>${donemAdi()} · Takımları düzenle</h2>
    <p class="soluk">Bu maça özel takımını seç. Kaydettiğinde takımlar kilitlenir; puanlar değişse de oyuncular takım değiştirmez.</p>
    <p id="takim-ozet" aria-live="polite"></p>
    <div class="kadro-secimi">${kadro.map((o) => `<label><input type="checkbox" name="a" value="${o.id}"${aSet.has(o.id) ? ' checked' : ''}><span>${esc(o.ad)}</span><small class="takim-etiket"></small></label>`).join('')}</div>
    <div class="pencere-alt">${VAZGEC}${d.sabit_takimlar ? '<button type="submit" class="dugme" value="oto">Otomatiğe dön</button>' : ''}<button class="dugme ana" value="kaydet">Takımları kaydet</button></div>`,
  async (v, is) => {
    if (is === 'oto') {
      await degistir('hafta_takim_kaydet', { p_hafta: d.hafta, p_takimlar: null });
    } else {
      const a = v.getAll('a').map(Number);
      const aIds = new Set(a);
      const b = kadro.map((o) => o.id).filter((id) => !aIds.has(id));
      await degistir('hafta_takim_kaydet', { p_hafta: d.hafta, p_takimlar: { a, b } });
    }
    pencere.close();
  });
  const say = () => {
    const aIds = new Set([...pencere.querySelectorAll('[name=a]:checked')].map((c) => Number(c.value)));
    const a = kadro.filter((o) => aIds.has(o.id));
    const b = kadro.filter((o) => !aIds.has(o.id));
    for (const c of pencere.querySelectorAll('[name=a]')) {
      c.parentElement.querySelector('.takim-etiket').textContent = c.checked ? 'Atletico Yavuztürk' : 'Real Yavuztürk';
    }
    const gecerli = a.length > 0 && b.length > 0 && Math.abs(a.length - b.length) <= 1;
    $('#takim-ozet').textContent = `Atletico Yavuztürk: ${a.length} · Real Yavuztürk: ${b.length}` + (gecerli ? '' : ' (kişi sayıları dengeli olmalı)');
    pencere.querySelector('button.ana').disabled = !gecerli;
  };
  pencere.firstChild.onchange = say;
  say();
}

function kadroIndirPenceresi() {
  const {t}=takimlar();
  if (!t) return;
  const an={hafta:d.hafta,tarih:d.mac,kilitli:!!d.sabit_takimlar,ortalamalar:{a:takimPuani(t.a,t.ortA),b:takimPuani(t.b,t.ortB)},
    takimlar:{a:t.a.map(o=>({...o,puan:yuzluk(gorunenPuan(o))})),b:t.b.map(o=>({...o,puan:yuzluk(gorunenPuan(o))}))},fotograflar:{}};
  const controller=new AbortController();
  ac(`<h2>Kadroyu indir</h2><p class="soluk">Atletico Yavuztürk ve Real Yavuztürk; takım puanları, oyuncu adları, fotoğrafları ve mevkileriyle birlikte.</p>
    <fieldset><legend>Dosya biçimi</legend><div class="indirme-bicimleri">
      <label><input type="radio" name="format" value="gif" checked><span><b>GIF</b><small>Hareketli elektrik akışı</small></span></label>
      <label><input type="radio" name="format" value="png"><span><b>PNG</b><small>Tek kare görsel</small></span></label>
    </div></fieldset><p id="kadro-indirme-durum" class="soluk" role="status" aria-live="polite" hidden></p>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">İndir</button></div>`,async(v)=>{
      const durum=$('#kadro-indirme-durum');durum.hidden=false;durum.textContent='Fotoğraflar hazırlanıyor…';
      try {
        await Promise.all([...an.takimlar.a,...an.takimlar.b].filter(o=>o.foto).map(async o=>{
          const k=`${o.id}:${o.foto}`;
          an.fotograflar[o.id]=fotoOnbellek.get(k)??await cagir('oyuncu_foto_al',{p_oyuncu:o.id});
          if (!an.fotograflar[o.id]) delete an.fotograflar[o.id];
        }));
        controller.signal.throwIfAborted();
        const {kadroIndir}=await import('./kadro-indir.js?v=0.20.3');
        await kadroIndir(an,v.get('format'),p=>{durum.textContent=`Kadro hazırlanıyor… %${p}`;},controller.signal);
        pencere.close();
      } catch(h) { if(h.name!=='AbortError') throw h; }
    });
  pencere.addEventListener('close',()=>controller.abort(),{once:true});
}

function gorunurlukPenceresi() {
  const mod = d.oy_gorunurluk ?? 'herkes';
  const gorenler = new Set(d.oy_gorenler ?? []);
  const secenek = (v, ad) => `<label><input type="radio" name="mod" value="${v}"${mod === v ? ' checked' : ''}><span>${ad}</span></label>`;
  ac(`<h2>Puan dökümü görünürlüğü</h2>
    <p class="soluk">Kim kime kaç puan verdi tablosunu kimler görebilsin?</p>
    <div class="kadro-secimi">
      ${secenek('herkes', 'Giriş yapan herkes')}
      ${secenek('yonetici', 'Yalnızca yöneticiler')}
      ${secenek('secili', 'Yönetici + seçili oyuncular')}
    </div>
    <fieldset id="gorenler-alani" ${mod === 'secili' ? '' : 'hidden'}><legend>Görebilecek oyuncular</legend>
      <div class="kadro-secimi">${d.oyuncular.filter((o) => !o.yonetici).map((o) =>
        `<label><input type="checkbox" name="goren" value="${o.id}"${gorenler.has(o.id) ? ' checked' : ''}><span>${esc(o.ad)}</span></label>`).join('')}</div></fieldset>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Kaydet</button></div>`,
  async (v) => {
    await degistir('oy_gorunurluk_kaydet', { p_mod: v.get('mod'), p_gorenler: v.getAll('goren').map(Number) });
    pencere.close();
  });
  pencere.firstChild.onchange = (e) => {
    if (e.target.name === 'mod') $('#gorenler-alani').hidden = e.target.value !== 'secili';
  };
}

function sifirlaPenceresi() {
  ac(`<h2>Puanları / veritabanını sıfırla</h2>
    <p class="soluk">Oyuncular ve PIN'leri korunur. Ne sıfırlansın?</p>
    <div class="yonetim">
      <button class="dugme" value="donem">${esc(donemAdi())} puanlarını sil</button>
      <button class="dugme" value="tumu">Tüm sezon puanlarını ve haftaları sıfırla (1. haftaya dön)</button>
    </div>
    <div class="pencere-alt">${VAZGEC}</div>`,
  async (_v, is) => {
    const mesaj = is === 'tumu'
      ? 'TÜM haftalar, tüm puanlar ve ödüller silinip 1. haftaya dönülsün mü? Bu işlem geri alınamaz.'
      : `${donemAdi()} dönemindeki tüm puanlar ve ödüller silinsin mi?`;
    if (!confirm(mesaj)) return;
    const s = await cagir('veritabani_sifirla', { p_anahtar: saklanan.al(), p_kapsam: is, p_hafta: d.hafta });
    if (is === 'tumu') seciliHafta = s.hafta;
    uygula(s);
    pencere.close();
  });
}

function tarihDuzenlePenceresi() {
  ac(`<h2>${donemAdi()} · Maç tarihini değiştir</h2>
    <label class="alan" for="mac-tarih">Yeni maç tarihi</label>
    <input class="yazi" id="mac-tarih" name="tarih" type="date" value="${d.mac}" required>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Tarihi kaydet</button></div>`,
  async (v) => {
    await degistir('hafta_tarih_kaydet', { p_hafta: d.hafta, p_tarih: v.get('tarih') });
    pencere.close();
  });
}

function asamaPenceresi(asama) {
  const baslik = asama === 'tamamlandi' ? 'Puanlama tamamlansın mı?' : asama === 'hazirlik' ? 'Hazırlığa dönülsün mü?' : 'Puanlamayı aç';
  const aciklama = asama === 'tamamlandi'
    ? 'Bu haftanın puanları ve seçimleri korunacak; artık oy değiştirilemeyecek. Sonra yeni haftayı oluşturabilirsin.'
    : asama === 'hazirlik'
      ? 'Kadro tekrar düzenlenebilir hale gelecek; mevcut puanlar silinmez.'
      : 'Seçili kadro bu maçın oyuncuları olarak kaydedilecek; maça gelenler puan ve ödül oyu verebilir.';
  const dugme = asama === 'tamamlandi' ? 'Haftayı tamamla' : asama === 'hazirlik' ? 'Hazırlığa dön' : 'Puanlamayı aç';
  ac(`<h2>${baslik}</h2><p>${aciklama}</p>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">${dugme}</button></div>`,async () => {
      await degistir('hafta_asama_kaydet',{p_hafta:d.hafta,p_asama:asama}); pencere.close();
    });
}

function yeniHaftaPenceresi() {
  const tarih=new Date(`${d.mac}T12:00:00Z`); tarih.setUTCDate(tarih.getUTCDate()+7);
  ac(`<h2>${d.hafta+1}. haftayı oluştur</h2><label class="alan" for="yeni-tarih">Maç tarihi (gece 00.00)</label>
    <input class="yazi" id="yeni-tarih" name="tarih" type="date" value="${tarih.toISOString().slice(0,10)}" min="${d.mac}" required>
    <p class="soluk">Yeni hafta boş kadroyla açılır. Önceki haftaların puanları korunur.</p>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana">Haftayı oluştur</button></div>`,async (v) => {
      const s=await cagir('hafta_ekle',{p_anahtar:saklanan.al(),p_tarih:v.get('tarih')});
      seciliHafta=s.hafta; uygula(s); pencere.close();
    });
}

function kimlikPenceresi() {
  const b = ben();
  if (!b) return girisPenceresi();
  ac(`<h2>${esc(b.ad)}</h2><p class="soluk">${mevkiYazisi(b)}</p>
    <button type="button" class="dugme genis" data-is="kart" data-kim="${b.id}">Oyuncu kartım</button>
    <button type="button" class="dugme ana genis" data-is="duzenle" data-kim="${b.id}">Mevkimi değiştir</button>
    <div class="pencere-alt">${VAZGEC}<button class="dugme" style="flex:1">Bu telefondan çıkış yap</button></div>`,
  async () => {
    await cagir('cikis', { p_anahtar: saklanan.al() });
    saklanan.yaz(null);
    pencere.close();
    uygula(await cagir('hafta_durumu', { p_hafta: seciliHafta }));
  });
}

// Dokunuşlar -----------------------------------------------------------------

const ISLER = {
  kimlik: kimlikPenceresi,
  'kadro-indir': kadroIndirPenceresi,
  'kart-indir': async (e) => {
    const o = ben(); if (!o) return girisPenceresi();
    e.disabled = true;
    const yazi = e.textContent; e.textContent = 'Hazırlanıyor…';
    try {
      let foto;
      if (o.foto) {
        const k = `${o.id}:${o.foto}`;
        foto = fotoOnbellek.get(k) ?? await cagir('oyuncu_foto_al', { p_oyuncu: o.id });
      }
      const g = gecerliKartGorunumu();
      await kartIndir(o, kartOzellikleri(o.id, g), kartGeneli(o.id, g), foto, kartEtiketi(g));
    } finally { e.disabled = false; e.textContent = yazi; }
  },
  'lig-sirala': (e) => {
    ligSirala = e.dataset.deger;
    ciz();
  },
  kart: (e) => kartPenceresi(oyuncu(Number(e.dataset.kim))),
  ozellik: (e) => ozellikPenceresi(oyuncu(Number(e.dataset.kim))),
  foto: (e) => fotoPenceresi(oyuncu(Number(e.dataset.kim))),
  kapat: () => pencere.close(),
  ekle: eklePenceresi,
  duzenle: (e) => duzenlePenceresi(oyuncu(Number(e.dataset.kim))),
  katil: (e) => degistir('hafta_kendi_katilim', { p_hafta: d.hafta, p_geliyor: !!e.dataset.deger }),
  baslangic: () => { if (location.hash === '#yonetim') location.hash = '#puanla'; return haftayaGec(0); },
  kadro: kadroPenceresi,
  'takim-duzenle': takimDuzenlePenceresi,
  'lig-yarisi': async (e) => {
    await degistir('lig_yarisi_kaydet', { p_oyuncu: Number(e.dataset.kim), p_ligde: e.dataset.deger === 'true' });
    const panel = document.querySelector('.lig-yonetim');
    if (panel) panel.open = true;
  },
  'tarih-duzenle': tarihDuzenlePenceresi,
  asama: (e) => asamaPenceresi(e.dataset.deger),
  'hafta-ekle': yeniHaftaPenceresi,
  'oy-sil': (e) => degistir('hafta_oy_sil', { p_hafta: d.hafta, p_veren: Number(e.dataset.veren), p_alan: Number(e.dataset.alan) }),
  gorunurluk: gorunurlukPenceresi,
  sifirla: sifirlaPenceresi,
  'geri-al': (e) => { const o=oyuncu(Number(e.dataset.kim)); return degistir('oyuncu_kaydet', {p_oyuncu:o.id,p_ad:o.ad,p_aktif:true}); },

};

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-is]');
  if (!b || !d) return;
  try { await ISLER[b.dataset.is](b); } catch (h) {
    // Kaydedilemeyen puan ekranda kalmasın diye gerçek durum yeniden alınır.
    try { uygula(await cagir('hafta_durumu', { p_anahtar: saklanan.al(), p_hafta: seciliHafta })); } catch { /* bağlantı yok */ }
    ciz();
    uyar(h.message);
    $('#uyari').scrollIntoView({ block: 'center' });
  }
});

document.addEventListener('change', async (e) => {
  try {
    if (e.target.dataset.genelPuan) {
      e.target.disabled = true;
      await degistir('hafta_puan_ver', { p_hafta: d.hafta, p_alan: Number(e.target.dataset.genelPuan), p_puan: e.target.value ? Number(e.target.value) : null });
      return;
    }
    if (e.target.dataset.ozellikPuan) {
      const id = Number(e.target.dataset.ozellikPuan);
      const secimler = [...document.querySelectorAll(`[data-ozellik-puan="${id}"]`)];
      const ozellikler = {};
      let dolu = 0;
      for (const s of secimler) {
        if (s.value) { ozellikler[s.dataset.ozellikAlan] = Number(s.value); dolu++; }
      }
      const anahtar = `${d.hafta}:${id}`;
      if (dolu < OZELLIKLER.length) {
        if (dolu > 0) taslakOzellik.set(anahtar, ozellikler);
        else taslakOzellik.delete(anahtar);
        return;
      }
      secimler.forEach((s) => { s.disabled = true; });
      taslakOzellik.delete(anahtar);
      await degistir('oyuncu_ozellik_ver', { p_hafta: d.hafta, p_alan: id, p_ozellikler: ozellikler });
      return;
    }
    if (e.target.id === 'kart-gorunum') {
      kartGorunumu = e.target.value === 'genel' ? 'genel' : Number(e.target.value);
      const kim = Number(e.target.dataset.kartGorunum);
      if (pencere.open && kim) kartPenceresi(oyuncu(kim)); else ciz();
      return;
    }
    if (e.target.id === 'lig-sirala') {
      ligSirala = e.target.value;
      ciz();
      return;
    }
    if (e.target.id === 'lig-gorunum') {
      ligGorunumu = e.target.value === 'genel' ? 'genel' : Number(e.target.value);
      ciz();
      return;
    }
    if (e.target.id === 'hafta-sec') {
      if (bekleyen) { e.target.value=String(seciliHafta); return; }
      await haftayaGec(Number(e.target.value));
      return;
    }
    if (e.target.id === 'denge-modu' || e.target.hasAttribute('data-denge-modu')) {
      if (bekleyen) { e.target.value = d.denge_modu ?? 'genel'; return; }
      await degistir('hafta_denge_kaydet', { p_hafta: d.hafta, p_mod: e.target.value });
      return;
    }
    if (e.target.dataset.odul) {
      await degistir('hafta_odul_ver', {p_hafta:d.hafta,p_tur:e.target.dataset.odul,p_alan:e.target.value ? Number(e.target.value) : null});
      return;
    }
    const k = e.target.dataset.oyFiltre;
    if (Object.hasOwn(oyFiltresi, k)) { oyFiltresi[k] = e.target.value; ciz(); }
  } catch(h) { uyar(h.message); await yenile(); }
});

const altMenu=$('.sekmeler');
let menuSonY=scrollY,menuMesafe=0,menuYon=0,menuKaresi=false;
function menuGoster() { altMenu.classList.remove('menu-gizli');menuMesafe=0; }
addEventListener('scroll',()=>{
  if(menuKaresi) return;menuKaresi=true;
  requestAnimationFrame(()=>{
    menuKaresi=false;
    const y=Math.max(0,scrollY),fark=y-menuSonY,yon=Math.sign(fark);menuSonY=y;
    if(y<60 || altMenu.querySelector(':focus-visible')) {menuGoster();return;}
    if(!yon)return;
    if(yon!==menuYon)menuMesafe=0;
    menuYon=yon;menuMesafe+=Math.abs(fark);
    if(menuMesafe>12)altMenu.classList.toggle('menu-gizli',yon>0);
  });
},{passive:true});
altMenu.addEventListener('focusin',menuGoster);

addEventListener('hashchange', async () => {
  const hedef = sekmeIcinHafta(sekme());
  if (hedef != null && hedef !== seciliHafta && !bekleyen) await haftayaGec(hedef);
  else ciz();
  menuGoster();
  scrollTo(0, 0);
});
document.addEventListener('visibilitychange', yenile);

if (ADRES && ANAHTAR) {
  if (ORNEK) {
    $('#ornek').hidden = false;
    $('#ornek').textContent = 'Önizleme · Örnek veriler';
  }
  yenile();
  setInterval(yenile, YENILEME);
} else {
  $('#icerik').innerHTML = '<p class="bos">Veritabanı henüz bağlanmadı. Adımlar depodaki BENIOKU.md dosyasında.</p>';
}
