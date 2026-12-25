import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { veritabaniAc } from './sahte-supabase.mjs';
import { yuzluk, ozellikGeneli, oyuncuKarti } from '../kart.js';

async function hazirla(t) {
  const v = await veritabaniAc();
  t.after(() => v.db.close());
  await v.db.exec("update public.oyuncular set pin=extensions.crypt('1234',extensions.gen_salt('bf')); select public.yonetici_yap('mert','1234');");
  const anahtarlar = {};
  for (const id of [1,2,3,6,20]) anahtarlar[id]=(await v.cagir('giris',{p_oyuncu:id,p_pin:'1234'})).anahtar;
  const c = (ad,p={},id=6) => v.cagir(ad,{p_anahtar:anahtarlar[id],...p});
  const ozellikler = {hiz:8,sut:9,pas:7,dribbling:8.5,defans:6,fizik:9.5};
  const puan = (hafta=0,alan=3,id=1,oz=ozellikler) => c('oyuncu_ozellik_ver',{p_hafta:hafta,p_alan:alan,p_ozellikler:oz},id);
  return {...v,c,puan,anahtarlar,ozellikler};
}

test('kart puanları 100 üzerinden; bilinmeyen değerler ve oyuncu adları güvenli gösterilir', () => {
  assert.equal(yuzluk(8.5),85); assert.equal(yuzluk(10),100); assert.equal(yuzluk(null),null);
  assert.equal(ozellikGeneli({hiz:8,sut:9,pas:7,dribbling:8.5,defans:6,fizik:9.5}),8);
  const html = oyuncuKarti({id:1,ad:'<img src=x>',mevki:'OS'},null,8.5);
  assert.ok(html.includes('85')); assert.ok(html.includes('&#60;img')); assert.ok(!html.includes('<img src=x>'));
  assert.ok(html.includes('kart-sis'));
  const uzun = oyuncuKarti({id:3,ad:'Abdurrahman Yıldızhan',mevki:'DF'},null,7.5);
  assert.ok(uzun.includes('font-size:6.6cqw'));
  assert.ok(!oyuncuKarti({id:2,ad:'Oyuncu'},null,null).includes('>0<'));
});

test('altı özellik atomik kaydedilir; eski genel oy korunur, oy değişimi ve silme birlikte işler', async(t) => {
  const {c,puan,ozellikler}=await hazirla(t);
  await c('puan_ver',{p_alan:2,p_puan:8.5},1);
  let d=await puan();
  assert.equal(d.puanlarim[3],8);
  assert.deepEqual(d.ozelliklerim[3],ozellikler);
  assert.equal(Number(d.kartlar.find(k=>k.oyuncu===3).hiz),8);
  d=await puan(0,3,1,{...ozellikler,hiz:10});
  assert.equal(d.puanlarim[3],8.5);
  assert.equal(d.kartlar.find(k=>k.oyuncu===3).donem,1);
  d=await c('hafta_durumu',{p_hafta:0});
  assert.deepEqual(d.ozelliklerim,{});
  d=await c('hafta_puan_ver',{p_hafta:0,p_alan:3,p_puan:9},1);
  assert.equal(d.puanlarim[3],9);
  assert.deepEqual(d.ozelliklerim[3],{...ozellikler,hiz:10});
  assert.equal(Number(d.kartlar.find(k=>k.oyuncu===3).hiz),10);
  d=await c('hafta_puan_ver',{p_hafta:0,p_alan:3,p_puan:null},1);
  assert.deepEqual(d.ozelliklerim,{}); assert.deepEqual(d.kartlar,[]);
  await puan();
  d=await c('hafta_oy_sil',{p_hafta:0,p_veren:1,p_alan:3});
  assert.deepEqual(d.kartlar,[]);
  assert.equal(d.oylar.find(o=>o.alan===2).puan,8.5);
});

test('özellik doğrulaması, maç katılımı, öz değerlendirme ve kapalı hafta kuralları uygulanır', async(t) => {
  const {c,puan,ozellikler}=await hazirla(t);
  for (const v of [null,[],{}, {...ozellikler,hiz:null},{...ozellikler,hiz:'8'},{...ozellikler,hiz:11},{...ozellikler,hiz:8.1},{...ozellikler,fazla:7}]) {
    assert.ok((await puan(0,3,1,v)).hata);
  }
  assert.match((await puan(0,1)).hata,/Kendine/);
  assert.match((await puan(1)).hata,/açık değil/);
  await c('hafta_kadro_kaydet',{p_hafta:1,p_oyuncular:[1,2,3,6]});
  await c('hafta_asama_kaydet',{p_hafta:1,p_asama:'puanlama'});
  assert.match((await puan(1,20)).hata,/oynayanlar/);
  assert.match((await puan(1,3,20)).hata,/oynayanlar/);
  assert.match((await puan(0)).hata,/kapandı/);
  await puan(1);
  await c('hafta_asama_kaydet',{p_hafta:1,p_asama:'tamamlandi'});
  assert.match((await puan(1)).hata,/açık değil/);
  const d=await c('hafta_durumu',{p_hafta:1},1);
  assert.deepEqual(d.ozelliklerim[3],ozellikler);
});

test('özellik ortalamaları dönemleri eşit ağırlıklandırır; sıfırlama eski özellik bırakmaz', async(t) => {
  const {c,puan,db}=await hazirla(t);
  const sabit=(n)=>({hiz:n,sut:n,pas:n,dribbling:n,defans:n,fizik:n});
  await puan(0,3,1,sabit(8));
  await c('hafta_kadro_kaydet',{p_hafta:1,p_oyuncular:[1,2,3,6]});
  await c('hafta_asama_kaydet',{p_hafta:1,p_asama:'puanlama'});
  await puan(1,3,1,sabit(6));
  let d=await puan(1,3,2,sabit(8));
  assert.equal(Number(d.kartlar.find(k=>k.oyuncu===3).hiz),7.5);
  d=await c('veritabani_sifirla',{p_kapsam:'donem',p_hafta:1});
  assert.equal(Number(d.kartlar.find(k=>k.oyuncu===3).hiz),8);
  await c('veritabani_sifirla',{p_kapsam:'tumu'});
  assert.equal((await db.query('select count(*) n from oyuncu_ozellikleri')).rows[0].n,0);
});

test('fotoğraf kayıt yetkileri, doğrulama, sürüm değişimi ve doğrudan tablo erişimi', async(t) => {
  const {c,cagir,db,anahtarlar}=await hazirla(t);
  const veri='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNuoAAAAASUVORK5CYII=';
  assert.ok((await cagir('oyuncu_foto_kaydet',{p_anahtar:null,p_oyuncu:1,p_veri:veri})).giris);
  assert.match((await c('oyuncu_foto_kaydet',{p_oyuncu:2,p_veri:veri},1)).hata,/kendi/);
  for(const p_veri of ['https://example.com/image.jpg','data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,'+'A'.repeat(230000)]) {
    assert.ok((await c('oyuncu_foto_kaydet',{p_oyuncu:1,p_veri},1)).hata);
  }
  await c('oyuncu_foto_kaydet',{p_oyuncu:1,p_veri:veri},1);
  let d=await c('hafta_durumu',{p_hafta:0});
  assert.equal(d.oyuncular.find(o=>o.id===1).foto,1);
  assert.equal(JSON.stringify(d).includes(veri),false);
  assert.equal(await cagir('oyuncu_foto_al',{p_oyuncu:1}),veri);
  await c('oyuncu_foto_kaydet',{p_oyuncu:1,p_veri:veri});
  d=await c('hafta_durumu'); assert.equal(d.oyuncular.find(o=>o.id===1).foto,2);
  await c('oyuncu_foto_kaydet',{p_oyuncu:1,p_veri:null},1);
  assert.equal(await cagir('oyuncu_foto_al',{p_oyuncu:1}),null);
  await db.exec("update oturumlar set acilis=now()-interval '8 days'");
  assert.ok((await c('oyuncu_foto_kaydet',{p_oyuncu:1,p_veri:veri},1)).giris);
  assert.ok((await c('oyuncu_ozellik_ver',{p_hafta:0,p_alan:2,p_ozellikler:{}},1)).giris);
  await db.exec('set role anon');
  for(const table of ['oyuncu_fotograflari','oyuncu_ozellikleri']) await assert.rejects(db.query(`select * from public.${table}`),/permission denied/);
  await db.exec('reset role');
});

test('v0.17 yükseltmesi tekrar çalıştırıldığında oturum, puan ve fotoğraf korunur', async(t) => {
  const {db,c,puan}=await hazirla(t);
  await puan();
  const once=await c('hafta_durumu',{p_hafta:0},1);
  const sql=await readFile(new URL('../guncelleme-v017.sql',import.meta.url),'utf8');
  await db.exec(sql); await db.exec(sql);
  // Eski sürümün fonksiyonlarından sonra güncel yükseltme yeniden uygulanır.
  const migrations = new URL('../supabase/migrations/',import.meta.url);
  for (const ad of (await readdir(migrations)).filter(ad=>ad.endsWith('.sql')).sort()) await db.exec(await readFile(new URL(ad,migrations),'utf8'));
  const sonra=await c('hafta_durumu',{p_hafta:0},1);
  assert.deepEqual(sonra,once);
});
