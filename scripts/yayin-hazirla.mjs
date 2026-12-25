import { cp, mkdir, rm, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ADRES, ANAHTAR, ORNEK } from '../ayar.js';

if (ORNEK || !ADRES || new URL(ADRES).protocol !== 'https:' || !ANAHTAR.startsWith('sb_publishable_')) {
  throw new Error('Yayın için HTTPS Supabase adresi, publishable anahtar ve ORNEK=false gerekli.');
}

const kok = fileURLToPath(new URL('..', import.meta.url));
const hedef = join(kok, 'dist');
const dosyalar = ['index.html', 'uygulama.js', 'takim.js', 'lig.js', 'kart.js', 'saha.js', 'kadro-indir.js', 'gif-worker.js', 'mevkiler.js', 'ayar.js', 'stil.css', 'simge.svg'];
await rm(hedef, { recursive: true, force: true });
await mkdir(join(hedef, 'yazitipi'), { recursive: true });
for (const ad of dosyalar) await cp(join(kok, ad), join(hedef, ad));
for (const ad of await readdir(join(kok, 'yazitipi'))) {
  if (ad.endsWith('.woff2') || ad === 'LICENSE') await cp(join(kok, 'yazitipi', ad), join(hedef, 'yazitipi', ad));
}
await mkdir(join(hedef,'vendor'),{recursive:true});
for (const ad of ['gifenc.js','gifenc-LICENSE.md']) await cp(join(kok,'vendor',ad),join(hedef,'vendor',ad));
await writeFile(join(hedef, '.nojekyll'), '');
console.log('GitHub Pages yayını hazır: dist/');
