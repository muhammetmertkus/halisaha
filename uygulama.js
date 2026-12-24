import { ADRES, ANAHTAR, ORNEK } from './ayar.js';
import { KADRO, takimKur } from './takim.js';
import { MEVKILER, MEVKI_ADLARI as MEVKI, HATLAR } from './mevkiler.js';

const YENILEME = 15000;
const SAKLA = 'halisaha-anahtar';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sayi = (x, k) => x.toLocaleString('tr-TR', { minimumFractionDigits: k, maximumFractionDigits: k });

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
  const is = kuyruk.then(() => cagir(ad, { p_anahtar: saklanan.al(), ...p }));
  kuyruk = is.catch(() => {});
  return is.then(
    (s) => { bekleyen--; uyar(); if (!bekleyen) uygula(s); return s; },
    (h) => { bekleyen--; throw h; },
  );
}

async function yenile() {
  if (bekleyen || document.hidden) return;
  try {
    const s = await cagir('durum', { p_anahtar: saklanan.al() });
    if (bekleyen) return;
    uyar();
    uygula(s);
  } catch (h) { uyar(h.message); }
}

function uygula(s) {
  if (saklanan.al() && !s.ben) saklanan.yaz(null);
  const ayni = d && JSON.stringify(d) === JSON.stringify(s);
  d = s;
  if (!ayni) ciz();
}

function uyar(m) {
  const u = $('#uyari');
  u.hidden = !m;
  if (m && u.textContent !== m) u.textContent = m;
}

// Hesaplananlar --------------------------------------------------------------

const oyuncu = (id) => d.oyuncular.find((o) => o.id === id);
const ben = () => d.ben && oyuncu(d.ben.id);
const asil = () => d.gelenler.slice(0, KADRO).map(oyuncu);
const yedek = () => d.gelenler.slice(KADRO).map(oyuncu);
const puansizlar = () => d.oyuncular.filter((o) => o.id !== d.ben?.id && !(o.id in d.puanlarim));

let takimOnbellek = {};
function takimlar() {
  const kadro = asil();
  const k = JSON.stringify(kadro.map((o) => [o.id, o.ad, o.ort, o.mevki, o.yan]));
  if (takimOnbellek.k !== k) {
    takimOnbellek = { k, t: takimKur(kadro) };
  }
  return takimOnbellek;
}

function tarihYazisi() {
  const [y, a, g] = d.mac.split('-').map(Number);
  const yaz = (x) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(x);
  const cmt = Date.UTC(y, a - 1, g);
  return `${yaz(cmt - 864e5)} Cuma’yı ${yaz(cmt)} Cumartesi’ye bağlayan gece, 00.00–01.00`;
}

const mevkiYazisi = (o) => o.mevki
  ? `${o.mevki}: ${MEVKI[o.mevki]}` + (o.yan.length ? `, gerekirse ${o.yan.map((m) => `${m}: ${MEVKI[m]}`).join(' veya ')}` : '')
  : 'Mevkisini seçmedi';

// Ekranlar -------------------------------------------------------------------

const FORMA = '<svg viewBox="0 0 44 40" aria-hidden="true"><path d="M14 1c2 4 14 4 16 0l13 7-5 11-5-2v22H11V17l-5 2L1 8z"/></svg>';
const CIZGILER = `<svg viewBox="0 0 100 142" aria-hidden="true"><rect x="3" y="3" width="94" height="136"/>
  <path d="M3 71h94M28 3v14h44V3M28 139v-14h44v14M42 3V.5h16V3M42 139v2.500h16V139"/><circle cx="50" cy="71" r="13"/></svg>`;
const SATIR = { K: 8, D: 20, O: 32, F: 43 };

function takimCiz(takim, ust) {
  return HATLAR.map((m) => {
    const s = takim.filter((o) => o.yer === m).sort((a, b) => a.id - b.id);
    return s.map((o, i) => {
      const x = (100 / (s.length + 1)) * (i + 1);
      // Üç kişilik satırda kenarlar biraz dışa açılır.
      const sol = s.length === 3 ? [20, 50, 80][i] : x;
      const y = ust ? SATIR[m] : 100 - SATIR[m];
      return `<li data-oyuncu="${o.id}" class="${ust ? 'a' : 'b'}${o.id === d.ben?.id ? ' ben' : ''}" style="left:${sol}%;top:${y}%" title="${esc(o.ad)} — ${o.gorev}: ${esc(MEVKI[o.gorev])}">
        <span class="forma">${FORMA}<span>${o.ort == null ? '' : sayi(o.ort, 1)}</span><small class="gorev">${o.gorev}</small></span>
        <span class="ad">${esc(o.ad)}</span></li>`;
    }).join('');
  }).join('');
}

function macEkrani() {
  const b = ben();
  const { t } = takimlar();
  const kadro = asil();
  const bekle = yedek();
  const sira = b ? d.gelenler.indexOf(b.id) : -1;
  const kalan = b ? puansizlar().length : 0;
  const ortalamasiz = kadro.filter((o) => o.ort == null).length;

  const durumum = !b ? '' : `<div class="katilim">
    <p>${sira < 0 ? 'Bu maçın kadrosunda değilsin.' : sira < KADRO ? 'Bu maçın kadrosundasın.' : `${sira - KADRO + 1}. yedeksin.`}</p>
    <button type="button" class="dugme ${sira < 0 ? 'ana' : ''}" data-is="katil" data-deger="${sira < 0 ? 1 : ''}">${sira < 0 ? 'Geliyorum' : 'Gelemiyorum'}</button></div>`;
  const hatirlat = kalan ? `<a class="hatirlat" href="#puanla">${kalan} oyuncuya daha puan vermedin</a>` : '';

  let saha = '<p class="bos">Takımlar en az 2 kişi gelince burada kurulur.</p>';
  if (t) {
    const fark = Math.abs(t.ortA - t.ortB);
    const not = [
      ortalamasiz === kadro.length
        ? 'Henüz kimseye puan verilmedi. İlk puanla birlikte ortalamalar görünür ve takımlar denkleşir.'
        : `Takım ortalamaları arasında ${sayi(fark, 2)} puan var.`,
      ortalamasiz && ortalamasiz < kadro.length ? `${ortalamasiz} oyuncuya henüz puan verilmedi, onlar grubun ortalaması kadar sayılıyor.` : '',
      ortalamasiz === kadro.length ? '' : 'Puanlar ve mevkiler değiştikçe takımlar otomatik güncellenir.',
    ].filter(Boolean).join(' ');
    const ort = (x) => ortalamasiz === kadro.length ? '' : sayi(x, 2);
    const dizilis = (x) => x.length === 7 ? '<small class="dizilis">3–2–1</small>' : '';
    saha = `<div class="takim-adi a"><span><strong>Yelekliler</strong>${dizilis(t.a)}</span><strong>${ort(t.ortA)}</strong></div>
      <ul class="saha">${CIZGILER}${takimCiz(t.a, true)}${takimCiz(t.b, false)}</ul>
      <div class="takim-adi"><span><strong>Yeleksizler</strong>${dizilis(t.b)}</span><strong>${ort(t.ortB)}</strong></div>
      <p class="saha-notu">${not}</p>
      <details class="mevki-aciklama"><summary>Mevkiler nasıl kullanılıyor?</summary>
        <p>Önce takım puanları denkleştirilir, sonra asıl ve yan mevkilere en uygun dağılım seçilir. Beş oyuncu defans seçebilir; herkesin tercihi korunur, sahadaki görevleri farklı olabilir.</p>
        <p>Varsayılan diziliş 3–2–1: 1 kaleci, 3 defans, 2 orta saha ve 1 forvet. Mevki seçenekleri KL: Kaleci, DF: Defans, OS: Orta saha ve FV: Forvet. Formanın yanındaki kısaltma bu maçtaki saha görevini gösterir.</p></details>`;
  }

  const satir = (o, i) => `<li><span class="sira">${i + 1}</span><span class="kim">${esc(o.ad)}</span><span class="soluk" title="${o.mevki ? esc(MEVKI[o.mevki]) : ''}">${o.mevki ?? ''}</span></li>`;
  return `<div class="mac"><section aria-label="Takımlar">${durumum}${hatirlat}${saha}</section>
    <div><section class="bolum"><div class="bolum-bas"><h2>Kadro</h2><span class="soluk">${kadro.length} / ${KADRO} kişi</span></div>
      <ol class="liste">${kadro.map(satir).join('') || '<li class="soluk">Henüz gelen yok.</li>'}</ol></section>
    ${bekle.length ? `<section class="bolum"><div class="bolum-bas"><h2>Yedekler</h2></div><p class="soluk">Kadrodan biri çıkınca sıradaki yedek girer.</p><ol class="liste">${bekle.map(satir).join('')}</ol></section>` : ''}</div></div>`;
}

function puanEkrani() {
  const b = ben();
  if (!b) {
    return `<h2>Oyunculara puan ver</h2><p class="bos">Puan vermek için adını seçip giriş yap.</p>
      <button type="button" class="dugme ana genis" data-is="kimlik">Adını seç</button>`;
  }
  const digerleri = d.oyuncular.filter((o) => o.id !== b.id);
  const verilen = digerleri.length - puansizlar().length;
  return `<div class="bolum-bas"><h2>Oyunculara puan ver</h2><span class="soluk">${verilen} / ${digerleri.length}</span></div>
    <p class="soluk">1 en düşük, 10 en yüksek. İstediğin zaman değiştirebilirsin; aynı puana yeniden dokununca puan silinir. Verdiğin puanlar, adınla birlikte <a href="#oylar">Puanlar</a> ekranında görünür. Ortalamalar ilk oydan itibaren hesaplanır.</p>
    <ul class="puanlar bolum">${digerleri.map((o) => {
      const p = d.puanlarim[o.id];
      return `<li><div class="bas">${esc(o.ad)}<span>${o.mevki ? MEVKI[o.mevki] : ''}</span></div>
        <div class="cetvel" role="group" aria-label="${esc(o.ad)} için puan">${Array.from({ length: 10 }, (_, i) =>
          `<button type="button" data-is="puan" data-kim="${o.id}" data-deger="${i + 1}" aria-pressed="${p === i + 1}"${i + 1 < p ? ' class="dolu"' : ''}>${i + 1}</button>`).join('')}</div></li>`;
    }).join('')}</ul>`;
}

function oyuncuEkrani() {
  const y = d.ben?.yonetici;
  const l = [...d.oyuncular].sort((a, b) => (b.ort ?? -1) - (a.ort ?? -1) || a.id - b.id);
  return `<div class="bolum-bas"><h2>Oyuncular</h2><span class="soluk">${l.length} kişi</span></div>
    <ul class="liste">${l.map((o) => `<li><span class="kim">${esc(o.ad)}<small>${mevkiYazisi(o)}</small></span>
      <span class="ort">${o.ort == null ? `<small class="soluk" style="font:400 .9375rem 'Sofia Sans'">Henüz puan yok</small>` : sayi(o.ort, 2)}</span>
      ${y || o.id === d.ben?.id ? `<button type="button" class="dugme" data-is="duzenle" data-kim="${o.id}" aria-label="${esc(o.ad)}: düzenle">Düzenle</button>` : ''}</li>`).join('')}</ul>
    ${y ? '<button type="button" class="dugme genis bolum" data-is="ekle">Oyuncu ekle</button>' : ''}`;
}

const oyFiltresi = { veren: '', alan: '' };
function oyEkrani() {
  if (!ben()) return `<h2>Kim kime kaç puan verdi?</h2><p class="bos">Puan dökümünü görmek için giriş yap.</p>
    <button type="button" class="dugme ana genis" data-is="kimlik">Adını seç</button>`;
  for (const k of Object.keys(oyFiltresi)) {
    if (oyFiltresi[k] && !oyuncu(Number(oyFiltresi[k]))) oyFiltresi[k] = '';
  }
  const tumu = d.oylar ?? [];
  const oylar = tumu.filter((o) => (!oyFiltresi.veren || o.veren === Number(oyFiltresi.veren)) &&
    (!oyFiltresi.alan || o.alan === Number(oyFiltresi.alan)));
  const filtre = (k, ad) => `<div><label for="oy-${k}">${ad}</label><select class="yazi" id="oy-${k}" data-oy-filtre="${k}" aria-controls="oy-tablosu">
    <option value="">Herkes</option>${d.oyuncular.map((o) => `<option value="${o.id}"${oyFiltresi[k] === String(o.id) ? ' selected' : ''}>${esc(o.ad)}</option>`).join('')}</select></div>`;
  return `<div class="bolum-bas"><h2>Kim kime kaç puan verdi?</h2><span class="soluk" aria-live="polite">${oylar.length} / ${tumu.length} oy</span></div>
    <p class="soluk">Giriş yapan oyuncular, verilen puanları isimleriyle görebilir.</p>
    <div class="oy-filtreleri">${filtre('veren', 'Puan veren')}${filtre('alan', 'Puan alan')}</div>
    <table class="oy-tablosu" id="oy-tablosu"><thead><tr><th scope="col">Puan veren</th><th scope="col">Puan alan</th><th scope="col">Puan</th></tr></thead>
      <tbody>${oylar.map((o) => `<tr><td>${esc(oyuncu(o.veren)?.ad ?? '')}</td><td>${esc(oyuncu(o.alan)?.ad ?? '')}</td><td><strong>${o.puan}</strong><span class="soluk"> / 10</span></td></tr>`).join('') ||
        '<tr><td colspan="3" class="bos">Bu seçimde gösterilecek puan yok.</td></tr>'}</tbody></table>`;
}

const EKRANLAR = { mac: macEkrani, puanla: puanEkrani, oyuncular: oyuncuEkrani, oylar: oyEkrani };
const sekme = () => (Object.hasOwn(EKRANLAR, location.hash.slice(1)) ? location.hash.slice(1) : 'mac');

function ciz() {
  if (!d) return;
  const s = sekme();
  for (const a of document.querySelectorAll('.sekmeler a')) {
    if (a.hash === `#${s}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#tarih').textContent = tarihYazisi();
  $('#kimlik').hidden = false;
  $('#kimlik').textContent = ben()?.ad ?? 'Adını seç';

  // Yeniden çizimden sonra odak ve sahadaki oyuncuların eski yerleri korunur.
  const o = document.activeElement?.dataset;
  const odakId = $('#icerik').contains(document.activeElement) ? document.activeElement.id : '';
  const odak = o?.is && $('#icerik').contains(document.activeElement)
    ? `[data-is="${o.is}"]${o.kim ? `[data-kim="${o.kim}"][data-deger="${o.deger}"]` : ''}` : null;
  const eski = new Map([...document.querySelectorAll('.saha li')].map((e) => [e.dataset.oyuncu, [e.style.left, e.style.top]]));

  $('#icerik').innerHTML = EKRANLAR[s]();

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
}
function pencereHatasi(m) { const h = pencere.querySelector('.hata'); h.textContent = m; h.hidden = false; }
pencere.addEventListener('click', (e) => { if (e.target === pencere) pencere.close(); });

const VAZGEC = '<button type="button" class="dugme" data-is="kapat">Vazgeç</button>';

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
    uygula(await cagir('durum', { p_anahtar: s.anahtar }));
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
  const geliyor = d.gelenler.includes(o.id);
  const secenek = (tur, ad, secili) => MEVKILER.map((m) =>
    `<label><input type="${tur}" name="${ad}" value="${m}"${secili(m) ? ' checked' : ''}><span><b>${m}</b>${MEVKI[m]}</span></label>`).join('');
  ac(`<h2>${kendim ? 'Hangi mevkide oynarsın?' : esc(o.ad)}</h2>
    ${y ? `<div><label class="alan" for="ad">Ad</label><input class="yazi" id="ad" name="ad" value="${esc(o.ad)}" minlength="2" maxlength="24" required autocomplete="off"></div>` : ''}
    <fieldset><legend>Asıl mevki</legend><div class="secenekler mevki-secimi">${secenek('radio', 'mevki', (m) => o.mevki === m)}</div></fieldset>
    <fieldset><legend>Gerekirse oynayabileceği</legend>
      <div class="secenekler mevki-secimi">${secenek('checkbox', 'yan', (m) => o.yan.includes(m))}</div></fieldset>
    <div class="pencere-alt">${VAZGEC}<button class="dugme ana" value="kaydet">Kaydet</button></div>
    ${y && !kendim ? `<div class="yonetim">
      <button class="dugme" value="katil" formnovalidate>${geliyor ? 'Bu maçın kadrosundan çıkar' : 'Bu maçın kadrosuna ekle'}</button>
      <button class="dugme" value="pin" formnovalidate>PIN belirle</button>
      <button class="dugme" value="sil" formnovalidate>Oyuncu listesinden çıkar</button></div>` : ''}`,
  async (v, is) => {
    if (is === 'katil') await degistir('katil', { p_oyuncu: o.id, p_geliyor: !geliyor });
    else if (is === 'pin') {
      pinPenceresi(o);
      return;
    } else if (is === 'sil') {
      if (!confirm(`${o.ad} oyuncu listesinden çıkarılsın mı? Aynı adla yeniden eklersen puanları geri gelir.`)) return;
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

function kimlikPenceresi() {
  const b = ben();
  if (!b) return girisPenceresi();
  ac(`<h2>${esc(b.ad)}</h2><p class="soluk">${mevkiYazisi(b)}</p>
    <button type="button" class="dugme ana genis" data-is="duzenle" data-kim="${b.id}">Mevkimi değiştir</button>
    <div class="pencere-alt">${VAZGEC}<button class="dugme" style="flex:1">Bu telefondan çıkış yap</button></div>`,
  async () => {
    await cagir('cikis', { p_anahtar: saklanan.al() });
    saklanan.yaz(null);
    pencere.close();
    uygula(await cagir('durum'));
  });
}

// Dokunuşlar -----------------------------------------------------------------

const ISLER = {
  kimlik: kimlikPenceresi,
  kapat: () => pencere.close(),
  ekle: eklePenceresi,
  duzenle: (e) => duzenlePenceresi(oyuncu(Number(e.dataset.kim))),
  katil: (e) => degistir('katil', { p_oyuncu: d.ben.id, p_geliyor: !!e.dataset.deger }),
  puan: (e) => {
    const kim = Number(e.dataset.kim);
    const p = Number(e.dataset.deger);
    const yeni = d.puanlarim[kim] === p ? null : p;
    d = { ...d, puanlarim: { ...d.puanlarim } };
    if (yeni) d.puanlarim[kim] = yeni; else delete d.puanlarim[kim];
    ciz();
    return degistir('puan_ver', { p_alan: kim, p_puan: yeni });
  },
};

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-is]');
  if (!b || !d) return;
  try { await ISLER[b.dataset.is](b); } catch (h) {
    // Kaydedilemeyen puan ekranda kalmasın diye gerçek durum yeniden alınır.
    try { uygula(await cagir('durum', { p_anahtar: saklanan.al() })); } catch { /* bağlantı yok */ }
    ciz();
    uyar(h.message);
    $('#uyari').scrollIntoView({ block: 'center' });
  }
});

document.addEventListener('change', (e) => {
  const k = e.target.dataset.oyFiltre;
  if (Object.hasOwn(oyFiltresi, k)) { oyFiltresi[k] = e.target.value; ciz(); }
});

addEventListener('hashchange', () => { ciz(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', yenile);

if (ADRES && ANAHTAR) {
  if (ORNEK) {
    $('#ornek').hidden = false;
    $('#ornek').textContent = 'Örnek kadro ve puanlar gösteriliyor. Bu moddaki değişiklikler sunucu kapanınca silinir.';
  }
  yenile();
  setInterval(yenile, YENILEME);
} else {
  $('#icerik').innerHTML = '<p class="bos">Veritabanı henüz bağlanmadı. Adımlar depodaki BENIOKU.md dosyasında.</p>';
}
