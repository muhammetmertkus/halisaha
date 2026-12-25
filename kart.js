export const OZELLIKLER = [
  ['hiz', 'Hız', 'HIZ'], ['sut', 'Şut', 'ŞUT'], ['pas', 'Pas', 'PAS'],
  ['dribbling', 'Dribbling', 'DRİ'], ['defans', 'Defans', 'DEF'], ['fizik', 'Fizik', 'FİZ'],
];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const yuzluk = (v) => v == null ? null : Math.round(Math.min(10, Math.max(0, Number(v))) * 10);
export const ozellikGeneli = (v) => Math.round(OZELLIKLER.reduce((t, [k]) => t + Number(v[k]), 0) / 6 * 2) / 2;
export const SILUET = '<svg class="portre-siluet" viewBox="0 0 280 330" aria-hidden="true"><defs><linearGradient id="portre-ton" x2="0" y2="1"><stop stop-color="#84bbb7"/><stop offset="1" stop-color="#173b42"/></linearGradient></defs><path fill="url(#portre-ton)" d="M96 128c-8-8-13-18-13-31V73c0-37 22-60 57-60s57 23 57 60v24c0 13-5 23-13 31l-17 18v25l48 17c28 10 41 31 46 66l8 76H11l8-76c5-35 18-56 46-66l48-17v-25z"/><path fill="#16363e" d="m113 171 27 30 27-30 20 7-47 61-47-61z"/></svg>';
export const KART_YOLU = 'M170 9C151 32 135 38 118 24C87 39 58 49 20 57L20 424Q20 466 59 479L170 518L281 479Q320 466 320 424L320 57C282 49 253 39 222 24C205 38 189 32 170 9Z';

function kartCercevesi(id) {
  return `<svg class="kart-cerceve" viewBox="0 0 340 530" aria-hidden="true"><defs>
    <linearGradient id="altin-${id}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#946528"/><stop offset=".17" stop-color="#fff0ad"/><stop offset=".3" stop-color="#b98a39"/><stop offset=".48" stop-color="#ffedab"/><stop offset=".65" stop-color="#38c6c5"/><stop offset=".8" stop-color="#eed48d"/><stop offset="1" stop-color="#936c31"/></linearGradient>
    <clipPath id="kart-klip-${id}" clipPathUnits="objectBoundingBox"><path d="${KART_YOLU}" transform="scale(.0029411765 .0018867925)"/></clipPath>
  </defs>
  <path d="${KART_YOLU}" fill="none" stroke="#03131d" stroke-width="13"/>
  <path d="${KART_YOLU}" fill="none" stroke="url(#altin-${id})" stroke-width="7"/>
  <path d="${KART_YOLU}" fill="none" stroke="#e2ffe4" stroke-width="1"/>
  <g transform="translate(170 265) scale(.956) translate(-170 -265)"><path d="${KART_YOLU}" fill="none" stroke="#e6cc7b" stroke-width="1.3"/></g>
  <g fill="#d8bf72" stroke="#fff1b6" stroke-width=".7"><path d="m170 15 8 10-8 10-8-10z"/><path d="m170 494 7 9-7 8-7-8z"/></g>
  <g fill="none" stroke="url(#altin-${id})" stroke-width="2"><path d="m21 158-12 17 12 17m298-34 12 17-12 17M21 380l-12 17 12 17m298-34 12 17-12 17M47 75l63-22m183 22-63-22M55 461l61 22m169-22-61 22"/></g>
  <g fill="#e8ce87"><path d="m32 74 3 6 6 3-6 3-3 6-3-6-6-3 6-3zM299 277l3 6 6 3-6 3-3 6-3-6-6-3 6-3z"/></g>
  </svg>`;
}

let kartSirasi = 0;
export function oyuncuKarti(o, ozellik, genel, etiket = 'GENEL') {
  const cerceveId = `${o.id}-${++kartSirasi}`;
  const adUzunluk = String(o.ad ?? '').trim().length;
  const adBoy = adUzunluk > 16 ? '6.6cqw' : adUzunluk > 12 ? '7.8cqw' : adUzunluk > 9 ? '8.6cqw' : '9.4cqw';
  return `<article class="oyuncu-karti" aria-label="${esc(o.ad)} oyuncu kartı">
    <div class="kart-ic" style="clip-path:url(#kart-klip-${cerceveId})"><div class="kart-isik"></div><div class="kart-fasetler"></div><div class="kart-sis"></div>
      <div class="kart-kunye"><strong>${yuzluk(genel) ?? '—'}</strong><span>${esc(o.mevki ?? '—')}</span><small>${esc(etiket)}</small><i>✦</i></div>
      <span class="kart-seri">YAVUZTÜRK<br><b>UNDERGROUND</b></span>
      ${o.foto ? `<div class="kart-foto-hale"><img data-foto="${o.id}:${o.foto}" alt="" decoding="async"></div>` : ''}
      <div class="kart-portre">${o.foto ? `<img data-foto="${o.id}:${o.foto}" alt="${esc(o.ad)}" decoding="async">` : SILUET}</div>
      <div class="kart-sis-on" aria-hidden="true"></div>
      <div class="kart-bilgiler"><h3 style="font-size:${adBoy}">${esc(o.ad)}</h3>
        <dl class="kart-ozellikler">${OZELLIKLER.map(([k, ad, kisa]) => `<div><dt title="${ad}"><abbr title="${ad}">${kisa}</abbr></dt><dd>${yuzluk(ozellik?.[k]) ?? '—'}</dd></div>`).join('')}</dl>
        <div class="kart-alt"><span>YAVUZTÜRK</span><span>✦</span><span>UNDERGROUND</span></div>
      </div>
    </div>${kartCercevesi(cerceveId)}
  </article>`;
}

// Büyük telefon fotoğrafları paylaşılmadan önce tam çerçeve WebP olarak küçültülür.
export async function fotografHazirla(dosya) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(dosya.type)) throw new Error('JPG, PNG veya WebP fotoğraf seç.');
  if (dosya.size > 20 * 1024 * 1024) throw new Error('Fotoğraf en fazla 20 MB olabilir.');
  const adres = URL.createObjectURL(dosya);
  const resim = new Image();
  try {
    resim.src = adres;
    await resim.decode();
    if (resim.naturalWidth * resim.naturalHeight > 60000000) throw new Error('Daha küçük bir fotoğraf seç.');
    const oran = Math.min(1, 720 / Math.max(resim.naturalWidth, resim.naturalHeight));
    const tuval = document.createElement('canvas');
    tuval.width = Math.max(1, Math.round(resim.naturalWidth * oran));
    tuval.height = Math.max(1, Math.round(resim.naturalHeight * oran));
    tuval.getContext('2d').drawImage(resim, 0, 0, tuval.width, tuval.height);
    for (const kalite of [0.88, 0.78, 0.68, 0.56, 0.45]) {
      const veri = tuval.toDataURL('image/webp', kalite);
      if (veri.length <= 220000) return veri;
    }
    throw new Error('Fotoğraf küçültülemedi. Daha sade bir fotoğraf seç.');
  } catch (h) {
    if (h.name === 'EncodingError') throw new Error('Fotoğraf açılamadı. Başka bir dosya seç.');
    throw h;
  } finally { URL.revokeObjectURL(adres); }
}

// Canvas export: yerel fontlar ve fotoğraf dosyaya gömülür; dış hizmet kullanılmaz.
export async function kartIndir(o, ozellik, genel, foto, etiket = 'GENEL') {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1020; canvas.height = 1590;
  const ctx = canvas.getContext('2d');
  ctx.scale(3, 3);
  const yol = new Path2D(KART_YOLU);
  ctx.save(); ctx.clip(yol);

  // Zemin ve turkuaz ışık
  let renk = ctx.createLinearGradient(0, 0, 300, 500);
  renk.addColorStop(0, '#133349'); renk.addColorStop(.5, '#073744'); renk.addColorStop(1, '#041823');
  ctx.fillStyle = renk; ctx.fillRect(0, 0, 340, 530);

  renk = ctx.createRadialGradient(195, 190, 8, 195, 190, 260);
  renk.addColorStop(0, '#2aa8a6'); renk.addColorStop(.55, '#125e6688'); renk.addColorStop(1, '#08242c00');
  ctx.fillStyle = renk; ctx.fillRect(0, 0, 340, 530);

  // Çapraz ince çizgiler ve fasetler
  ctx.lineWidth = 1;
  for (let i = -300; i < 500; i += 42) {
    ctx.strokeStyle = '#a5f5df22'; ctx.beginPath(); ctx.moveTo(i, 530); ctx.lineTo(i + 350, 0); ctx.stroke();
  }
  for (const [x, y, w, h] of [[23, 95, 46, 194], [262, 75, 54, 244], [38, 299, 32, 123], [266, 338, 32, 114]]) {
    ctx.fillStyle = '#41d9cd22'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y - 28); ctx.lineTo(x + w * .4, y + h); ctx.lineTo(x - 15, y + h + 30); ctx.fill();
    ctx.strokeStyle = '#ebcb6a88'; ctx.beginPath(); ctx.moveTo(x + w, y - 28); ctx.lineTo(x + w * .4, y + h); ctx.stroke();
  }

  // Arka sis/duman katmanı
  for (const [cx, cy, r, c0] of [
    [110, 285, 130, 'rgba(56, 209, 198, 0.28)'],
    [235, 250, 125, 'rgba(245, 207, 118, 0.16)'],
    [175, 340, 150, 'rgba(24, 148, 152, 0.34)'],
  ]) {
    const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, r);
    g.addColorStop(0, c0); g.addColorStop(1, 'rgba(4, 24, 35, 0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 340, 530);
  }

  if (foto) {
    const img = new Image(); img.src = foto; await img.decode();
    // Tam kartı boşluksuz doldurur (object-fit: cover, center 15%); alt kısım yumuşakça erir.
    const pW = 340, pH = 530;
    const pTuval = document.createElement('canvas');
    pTuval.width = pW; pTuval.height = pH;
    const pCtx = pTuval.getContext('2d');
    const oran = Math.max(pW / img.naturalWidth, pH / img.naturalHeight);
    const w = img.naturalWidth * oran, h = img.naturalHeight * oran;
    const ox = (pW - w) / 2;
    const oy = Math.min(0, Math.max(pH - h, (pH - h) * 0.15));
    pCtx.drawImage(img, ox, oy, w, h);

    pCtx.globalCompositeOperation = 'destination-in';
    const altMask = pCtx.createLinearGradient(0, pH * 0.50, 0, pH * 0.90);
    altMask.addColorStop(0, 'rgba(0,0,0,1)');
    altMask.addColorStop(.32, 'rgba(0,0,0,0.72)');
    altMask.addColorStop(.68, 'rgba(0,0,0,0.2)');
    altMask.addColorStop(1, 'rgba(0,0,0,0)');
    pCtx.fillStyle = altMask; pCtx.fillRect(0, 0, pW, pH);

    ctx.drawImage(pTuval, 0, 0);
  } else {
    ctx.fillStyle = '#5b9a9c'; ctx.beginPath(); ctx.arc(184, 170, 44, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(184, 296, 87, 105, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Ön koyu mavi geçiş ve sis/duman (kartın en altına kadar kesintisiz)
  renk = ctx.createLinearGradient(0, 222, 0, 530);
  renk.addColorStop(0, 'rgba(4, 32, 46, 0)');
  renk.addColorStop(.38, 'rgba(4, 32, 46, 0.42)');
  renk.addColorStop(.62, 'rgba(3, 22, 36, 0.88)');
  renk.addColorStop(.82, 'rgba(2, 15, 26, 0.98)');
  renk.addColorStop(1, '#020f1a');
  ctx.fillStyle = renk; ctx.fillRect(0, 222, 340, 308);

  for (const [cx, cy, r, c0] of [
    [90, 345, 110, 'rgba(56, 198, 197, 0.16)'],
    [250, 335, 105, 'rgba(232, 200, 120, 0.10)'],
  ]) {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, c0); g.addColorStop(1, 'rgba(3, 22, 36, 0)');
    ctx.fillStyle = g; ctx.fillRect(0, 220, 340, 310);
  }

  // Künye ve seri yazıları
  ctx.shadowColor = '#00121c'; ctx.shadowBlur = 10; ctx.textAlign = 'center'; ctx.fillStyle = '#fff0b6';
  ctx.font = '800 76px "Sofia Forma", sans-serif'; ctx.fillText(String(yuzluk(genel) ?? '—'), 62, 158);
  ctx.font = '650 27px "Sofia Forma", sans-serif'; ctx.fillText(o.mevki ?? '—', 62, 188);
  ctx.font = '600 8px "Sofia Sans", sans-serif'; ctx.fillText(String(etiket), 62, 204);
  ctx.font = '500 21px serif'; ctx.fillText('✦', 62, 237);
  ctx.textAlign = 'right'; ctx.font = '600 7px "Sofia Sans", sans-serif'; ctx.fillText('YAVUZTÜRK', 291, 92); ctx.fillText('UNDERGROUND', 291, 104);

  // Oyuncu adı (uzun isimler otomatik küçülür)
  ctx.textAlign = 'center';
  const ad = o.ad.replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase('tr-TR'));
  let boy = 32; ctx.font = `750 ${boy}px "Sofia Sans", sans-serif`;
  while (ctx.measureText(ad).width > 224 && boy > 16) { boy--; ctx.font = `750 ${boy}px "Sofia Sans", sans-serif`; }
  ctx.fillText(ad, 170, 375);

  ctx.shadowBlur = 0; ctx.strokeStyle = '#d9d49a77'; ctx.lineWidth = .6;
  ctx.beginPath(); ctx.moveTo(58, 389); ctx.lineTo(282, 389); ctx.stroke();

  OZELLIKLER.forEach(([k, , kisa], i) => {
    const x = 76 + i * 37.6;
    ctx.fillStyle = '#e6d59a'; ctx.font = '650 15.5px "Sofia Forma", sans-serif'; ctx.fillText(kisa, x, 412);
    ctx.fillStyle = '#fff0bc'; ctx.font = '750 31px "Sofia Forma", sans-serif'; ctx.fillText(String(yuzluk(ozellik?.[k]) ?? '—'), x, 444);
  });
  ctx.fillStyle = '#c7b778'; ctx.font = '500 6px "Sofia Sans", sans-serif'; ctx.fillText('YAVUZTÜRK', 126, 466); ctx.fillText('UNDERGROUND', 219, 466);
  ctx.restore();

  const altin = ctx.createLinearGradient(0, 0, 340, 530);
  [[0, '#946528'], [.17, '#fff0ad'], [.3, '#b98a39'], [.48, '#ffedab'], [.65, '#38c6c5'], [.8, '#eed48d'], [1, '#936c31']].forEach(([p, c]) => altin.addColorStop(p, c));
  ctx.strokeStyle = '#03131d'; ctx.lineWidth = 13; ctx.stroke(yol);
  ctx.strokeStyle = altin; ctx.lineWidth = 7; ctx.stroke(yol); ctx.strokeStyle = '#e2ffe4'; ctx.lineWidth = 1; ctx.stroke(yol);
  ctx.save(); ctx.translate(170, 265); ctx.scale(.956, .956); ctx.translate(-170, -265); ctx.strokeStyle = '#e6cc7b'; ctx.lineWidth = 1.3; ctx.stroke(yol); ctx.restore();
  ctx.strokeStyle = altin; ctx.lineWidth = 2;
  for (const x of [21, 319]) { const yon = x < 100 ? -1 : 1; for (const y of [158, 380]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 12 * yon, y + 17); ctx.lineTo(x, y + 34); ctx.stroke(); } }
  ctx.fillStyle = '#e8ce87';
  for (const [x, y, r] of [[170, 25, 8], [170, 503, 7], [32, 83, 4], [299, 286, 4]]) {
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill();
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Kart hazırlanamadı. Tekrar dene.');
  const adres = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = adres;
  a.download = `${o.ad.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, '-')}-oyuncu-karti.png`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(adres), 60000);
}
