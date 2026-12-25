// Ayarlar doluysa Supabase, --yerel ile kalıcı yerel, --ornek ile geçici örnek veriler.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { veritabaniAc } from './sahte-supabase.mjs';
import { ADRES, ANAHTAR } from '../ayar.js';

const KOK = fileURLToPath(new URL('..', import.meta.url));
const TUR = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const DOSYALAR = new Set(['index.html', 'uygulama.js', 'takim.js', 'lig.js', 'kart.js', 'saha.js', 'kadro-indir.js', 'gif-worker.js', 'vendor/gifenc.js', 'mevkiler.js', 'ayar.js', 'stil.css', 'simge.svg',
  'yazitipi/sofia-sans-latin-wght-normal.woff2', 'yazitipi/sofia-sans-latin-ext-wght-normal.woff2',
  'yazitipi/sofia-sans-extra-condensed-latin-wght-normal.woff2', 'yazitipi/sofia-sans-extra-condensed-latin-ext-wght-normal.woff2']);
const ISLER = new Set(['durum', 'giris', 'cikis', 'puan_ver', 'mevki_kaydet', 'katil', 'oyuncu_kaydet', 'pin_sifirla', 'pin_kaydet', 'hafta_durumu', 'hafta_puan_ver', 'hafta_kadro_kaydet', 'hafta_asama_kaydet', 'hafta_ekle', 'hafta_odul_ver', 'hafta_kendi_katilim', 'hafta_denge_kaydet', 'hafta_takim_kaydet', 'hafta_oy_sil', 'veritabani_sifirla', 'hafta_tarih_kaydet', 'yonetici_kaydet', 'oy_gorunurluk_kaydet', 'oyuncu_foto_al', 'oyuncu_foto_kaydet', 'oyuncu_ozellik_ver', 'lig_yarisi_kaydet']);

export async function sunucuAc({ port = 4173, ornek = false, canli = false, dataDir = join(KOK, '.veri') } = {}) {
  if (canli && ornek) throw new Error('Canlı ve örnek mod birlikte açılamaz.');
  const { db, cagir } = canli ? {} : await veritabaniAc(ornek ? undefined : dataDir);
  // İlk yerel kurulumda yönetici oluşturulur; yeniden açınca PIN ve oturum korunur.
  if (db) {
    const { rows } = await db.query('select 1 from oyuncular where yonetici');
    if (!rows.length) {
      await db.exec("update public.oyuncular set pin = extensions.crypt('1234', extensions.gen_salt('bf')) where pin is null");
      await db.query("select yonetici_yap((select ad from public.oyuncular order by id offset 5 limit 1), '1234')");
    }
  }

  if (db) {
    for (const dosya of (await readdir(join(KOK, 'fotograflar'))).filter((ad) => ad.endsWith('.png') || ad.endsWith('.webp'))) {
      const ext = extname(dosya);
      const ad = dosya.slice(0, -ext.length);
      const mime = ext === '.png' ? 'image/png' : 'image/webp';
      const veri = `data:${mime};base64,` + (await readFile(join(KOK, 'fotograflar', dosya))).toString('base64');
      await db.query('insert into public.oyuncu_fotograflari(oyuncu,veri) select id,$1 from public.oyuncular where ad=$2 on conflict(oyuncu) do nothing', [veri, ad]);
    }
  }

  if (ornek) {
    await db.exec(`
    select setseed(0.42);
    insert into puanlar select v.id, a.id, least(10, greatest(1, 4 + (a.id * 7) % 5 + floor(random() * 3)::int))
      from oyuncular v, oyuncular a where v.id <> a.id and v.id <= 10 and v.id <> 6;
    insert into oyuncu_ozellikleri
      select 0,veren,alan,least(10,puan+.5),puan,greatest(1,puan-.5),puan,greatest(1,puan-1),least(10,puan+1) from puanlar;
    update oyuncular set mevki = (array['KL','DF','OS','FV','DF','OS','OS','DF','FV','OS','DF','OS','KL','DF'])[id],
      yan = case when id % 3 = 0 then array['FV'] else '{}' end where id <> 6 and id <= 14;
    update oyuncular set yan = array_remove(yan, mevki);`);
  }

  const server = createServer(async (istek, yanit) => {
    const yol = new URL(istek.url, 'http://localhost').pathname;
    const yaz = (kod, tur, govde) => yanit.writeHead(kod, { 'content-type': tur + '; charset=utf-8', 'cache-control': 'no-store' })
      .end(istek.method === 'HEAD' ? undefined : govde);
    try {
      if (yol.startsWith('/rest/v1/rpc/')) {
        if (canli) return yaz(404, 'application/json', '{"hata":"Bu önizleme canlı veritabanına bağlı."}');
        if (istek.method !== 'POST') return yaz(405, 'application/json', '{"hata":"POST gerekli."}');
        const ad = yol.slice(13);
        if (!ISLER.has(ad)) return yaz(404, 'application/json', '{"hata":"İşlem bulunamadı."}');
        let g = '';
        for await (const p of istek) {
          g += p;
          if (Buffer.byteLength(g) > (ad === 'oyuncu_foto_kaydet' ? 230000 : 16384)) return yaz(413, 'application/json', '{"hata":"İstek çok büyük."}');
        }
        return yaz(200, 'application/json', JSON.stringify(await cagir(ad, JSON.parse(g || '{}'))));
      }
      if (!['GET', 'HEAD'].includes(istek.method)) return yaz(405, 'text/plain', 'GET gerekli.');
      if (yol === '/ayar.js' && !canli) return yaz(200, TUR['.js'], `export const ADRES = location.origin;\nexport const ANAHTAR = 'deneme';\nexport const ORNEK = ${ornek};\n`);
      const ad = yol === '/' ? 'index.html' : yol.slice(1);
      if (!DOSYALAR.has(ad)) return yaz(404, 'text/plain', 'Dosya bulunamadı.');
      yaz(200, TUR[extname(ad)], await readFile(join(KOK, ad)));
    } catch (h) {
      yaz(h.code === 'ENOENT' ? 404 : 400, 'application/json', JSON.stringify({ hata: 'İstek işlenemedi.' }));
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
  } catch (h) { await db?.close(); throw h; }
  return {
    adres: `http://localhost:${server.address().port}`,
    async kapat() {
      await new Promise((resolve, reject) => server.close((h) => h ? reject(h) : resolve()));
      await db?.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ornek = process.argv.includes('--ornek');
  const canli = !ornek && !process.argv.includes('--yerel') && !!ADRES && !!ANAHTAR;
  const s = await sunucuAc({ port: Number(process.env.PORT || 4173), ornek, canli });
  console.log(`${s.adres}\n${canli ? 'Canlı mod: Supabase veritabanına bağlı.' : ornek ? 'Örnek mod: veriler kapanınca silinir.' : 'Yerel mod: veriler .veri klasöründe korunur.'}${canli ? '' : '\nYerel yönetici: Mert / 1234'}`);
  let kapaniyor = false;
  const kapat = async () => {
    if (kapaniyor) return;
    kapaniyor = true;
    await s.kapat();
  };
  process.on('SIGINT', kapat);
  process.on('SIGTERM', kapat);
}
