import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sunucuAc } from './sunucu.mjs';

test('yerel sunucu yeniden açılınca puan, mevki, katılım ve oturum korunur', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'halisaha-'));
  let s;
  t.after(async () => { if (s) await s.kapat(); await rm(dataDir, { recursive: true, force: true }); });
  const cagir = async (ad, p = {}) => {
    const r = await fetch(`${s.adres}/rest/v1/rpc/${ad}`, { method: 'POST', body: JSON.stringify(p) });
    assert.equal(r.status, 200);
    return r.json();
  };
  s = await sunucuAc({ port: 0, dataDir });
  const { anahtar } = await cagir('giris', { p_oyuncu: 6, p_pin: '1234' });
  assert.ok(anahtar);
  await cagir('puan_ver', { p_anahtar: anahtar, p_alan: 1, p_puan: 8 });
  await cagir('mevki_kaydet', { p_anahtar: anahtar, p_oyuncu: 6, p_mevki: 'OS', p_yan: ['DF'] });
  await cagir('katil', { p_anahtar: anahtar, p_oyuncu: 6, p_geliyor: false });
  await s.kapat(); s = null;
  s = await sunucuAc({ port: 0, dataDir });
  const d = await cagir('durum', { p_anahtar: anahtar });
  assert.equal(d.ben.yonetici, true);
  assert.deepEqual(d.puanlarim, { 1: 8 });
  assert.equal(d.oyuncular.find((o) => o.id === 6).mevki, 'OS');
  assert.equal(d.gelenler.includes(6), false);
  for (const yol of ['/', '/uygulama.js', '/mevkiler.js', '/saha.js', '/kadro-indir.js', '/gif-worker.js', '/vendor/gifenc.js', '/stil.css', '/simge.svg']) {
    assert.equal((await fetch(s.adres + yol)).status, 200);
  }
  for (const yol of ['/kurulum.sql', '/deneme/sunucu.mjs', '/.git/config', '/.veri/PG_VERSION', '/node_modules/@electric-sql/pglite/package.json']) {
    assert.equal((await fetch(s.adres + yol)).status, 404);
  }
  assert.equal((await fetch(`${s.adres}/rest/v1/rpc/durum`)).status, 405);
  assert.equal((await fetch(`${s.adres}/rest/v1/rpc/takim_sabitle`, { method: 'POST', body: '{}' })).status, 404);
  assert.equal((await fetch(`${s.adres}/rest/v1/rpc/yonetici_yap`, { method: 'POST', body: '{}' })).status, 404);
});

test('örnek mod gerçek yerel verilerden ayrıdır ve ayarlarda belirtilir', async (t) => {
  const s = await sunucuAc({ port: 0, ornek: true });
  t.after(() => s.kapat());
  assert.match(await (await fetch(`${s.adres}/ayar.js`)).text(), /ORNEK = true/);
  const d = await (await fetch(`${s.adres}/rest/v1/rpc/durum`, { method: 'POST', body: '{}' })).json();
  assert.equal(d.oyuncular.length, 20);
  assert.ok(d.oyuncular.every((o) => o.ort > 0));
});

test('canlı önizleme bağlantı ayarlarını korur ve yerel veritabanını açmaz', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'halisaha-canli-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const s = await sunucuAc({ port: 0, canli: true, dataDir });
  t.after(() => s.kapat());
  const ayar = await (await fetch(`${s.adres}/ayar.js`)).text();
  assert.equal(ayar, await readFile(new URL('../ayar.js', import.meta.url), 'utf8'));
  assert.deepEqual(await readdir(dataDir), []);
  assert.equal((await fetch(s.adres)).status, 200);
  assert.equal((await fetch(`${s.adres}/rest/v1/rpc/durum`, { method: 'POST', body: '{}' })).status, 404);
});
