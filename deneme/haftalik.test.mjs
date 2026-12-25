import test from 'node:test';
import assert from 'node:assert/strict';
import { veritabaniAc } from './sahte-supabase.mjs';
import { ligTablosu } from '../lig.js';

async function hazirla(t) {
  const v = await veritabaniAc();
  t.after(() => v.db.close());
  await v.db.exec("update public.oyuncular set pin=extensions.crypt('1234',extensions.gen_salt('bf')); select public.yonetici_yap('mert','1234');");
  const anahtarlar = {};
  for (const id of [1,2,3,6,20]) anahtarlar[id]=(await v.cagir('giris',{p_oyuncu:id,p_pin:'1234'})).anahtar;
  const c = (ad,p={},id=6) => v.cagir(ad,{p_anahtar:anahtarlar[id],...p});
  const durum = (hafta=1) => c('hafta_durumu',{p_hafta:hafta});
  const kadro = (ids,hafta=1) => c('hafta_kadro_kaydet',{p_hafta:hafta,p_oyuncular:ids});
  const asama = (p_asama,hafta=1) => c('hafta_asama_kaydet',{p_hafta:hafta,p_asama});
  const puan = (hafta,alan,puan,id=1) => c('hafta_puan_ver',{p_hafta:hafta,p_alan:alan,p_puan:puan},id);
  return {...v,c,durum,kadro,asama,puan,anahtarlar};
}

test('ilk hafta hazırlanır; yönetici puanlamayı istediği zaman açar, kadro ve hafta yönetimi yetkilidir',async(t) => {
  const {db,c,durum,kadro,asama,puan}=await hazirla(t);
  let d=await durum();
  assert.equal(d.hafta,1); assert.equal(d.asama,'hazirlik'); assert.equal(d.baslangic_acik,true);
  assert.equal(d.oyuncular.length,20);
  assert.match((await puan(1,2,8)).hata,/açık değil/);
  assert.match((await c('hafta_kadro_kaydet',{p_hafta:1,p_oyuncular:[1,2]},1)).hata,/yönetici/);
  assert.match((await c('hafta_asama_kaydet',{p_hafta:1,p_asama:'puanlama'},1)).hata,/yönetici/);
  assert.match((await c('hafta_ekle',{p_tarih:'2030-01-01'},1)).hata,/yönetici/);
  for(const ids of [null,[1,1],[1,999],Array.from({length:15},(_,i)=>i+1)]) assert.match((await kadro(ids)).hata,/14 farklı/);
  await kadro([6,1,2,3]);
  assert.deepEqual((await durum()).gelenler,[6,1,2,3]);
  assert.match((await c('hafta_ekle',{p_tarih:'2030-01-01'})).hata,/tamamla/);
  d=await asama('puanlama'); assert.equal(d.asama,'puanlama');
  assert.match((await kadro([1,2])).hata,/hazırlıkta/);
  assert.match((await c('hafta_kendi_katilim',{p_hafta:1,p_geliyor:false},1)).hata,/kapandı/);
  assert.match((await c('puan_ver',{p_alan:2,p_puan:7},1)).hata,/Başlangıç puanlaması kapandı/);
  await puan(0,2,7); // Yönetici başlangıç puanını düzenleyebilir.
  assert.match((await puan(1,2,7,20)).hata,/oynayanlar/);
  assert.match((await puan(1,20,7)).hata,/oynayanlar/);
  assert.match((await puan(1,1,7)).hata,/Kendine/);
  assert.match((await puan(1,2,11)).hata,/1 ile 10/);
  await db.exec('set role anon');
  for (const table of ['maclar','hafta_puanlari','hafta_odulleri']) await assert.rejects(db.query(`select * from public.${table}`),/permission denied/);
  await assert.rejects(db.query('select * from public.lig_ortalamalari()'),/permission denied/);
  await db.exec('reset role');
});

test('başlangıç 8 ve haftalık 7 => 7,5; her dönem eşit ağırlıklı, oy değişikliği çift yazılmaz',async(t) => {
  const {db,c,durum,kadro,asama,puan,sql}=await hazirla(t);
  await puan(0,3,8);
  await db.exec("update public.maclar set tarih=current_date-14 where hafta=1;");
  await kadro([1,2,3,6]); await asama('puanlama');
  await puan(1,3,6); let d=await puan(1,3,7,2);
  const bul=() => ligTablosu(d).find(o=>o.id===3);
  assert.equal(bul().genel,7.25); // (8 + (6+7)/2)/2
  d=await puan(1,3,7); assert.equal(bul().genel,7.5);
  d=await puan(1,3,7); assert.equal(bul().genel,7.5);
  assert.equal(d.oylar.length,2);
  assert.deepEqual(d.ortalamalar.filter(p=>p.oyuncu===3).map(p=>[p.hafta,Number(p.puan)]),[[0,8],[1,7]]);
  d=await puan(1,3,null,2); assert.equal(bul().genel,7.5);
  assert.deepEqual((await durum(0)).puanlarim,{}); // Yönetici nitelikli puan vermedi.
  d=await asama('tamamlandi');
  assert.match((await puan(1,3,10)).hata,/açık değil/);
  d=await asama('hazirlik'); assert.equal(d.asama,'hazirlik');
  d=await asama('puanlama'); assert.equal(d.asama,'puanlama');
  d=await asama('tamamlandi');
  const tarih=(await db.query("select (tarih+7)::text t from public.maclar where hafta=1")).rows[0].t;
  d=await c('hafta_ekle',{p_tarih:tarih});
  assert.equal(d.hafta,2); assert.deepEqual(d.gelenler,[]); assert.deepEqual(d.puanlarim,{});
  await kadro([1,3,6],2); await asama('puanlama',2);
  d=await puan(2,3,9);
  assert.equal(bul().genel,8); // (8+7+9)/3
  assert.equal(d.oyuncular.find(o=>o.id===3).ort,7.5); // Takım dengesi yalnızca önceki dönemler.
  const h1=await durum(1); assert.equal(Number(h1.ortalamalar.find(p=>p.hafta===1&&p.oyuncu===3).puan),7);
  await db.exec(sql);
  d=await durum(2); assert.equal(bul().genel,8); assert.equal(d.haftalar.length,2);
  assert.equal(ligTablosu(d).find(o=>o.id===20).genel,null);
});

test('maçın oyuncusu ve çirkefi: tek oy, değişiklik, eşitlik, haftalık ayrım ve kapanış',async(t) => {
  const {db,c,kadro,asama,durum}=await hazirla(t);
  await db.exec("update public.maclar set tarih=current_date-14 where hafta=1;");
  await kadro([1,2,3,6]); await asama('puanlama');
  const oy=(tur,alan,id=1,hafta=1)=>c('hafta_odul_ver',{p_hafta:hafta,p_tur:tur,p_alan:alan},id);
  assert.match((await oy('mvp',1)).hata,/Kendini/);
  assert.match((await oy('mvp',20)).hata,/oynayanlar/);
  assert.match((await oy('mvp',2,20)).hata,/oynayanlar/);
  assert.match((await oy('baska',2)).hata,/Geçersiz/);
  await oy('mvp',3); await oy('mvp',3); await oy('cirkef',2);
  let d=await oy('cirkef',3,2);
  assert.deepEqual(d.oduller.filter(v=>v.tur==='cirkef').map(v=>v.oy),[1,1]);
  d=await oy('cirkef',3); assert.equal(d.oduller.find(v=>v.tur==='cirkef').oy,2);
  d=await oy('cirkef',null,2); assert.equal(d.oduller.find(v=>v.tur==='cirkef').oy,1);
  await asama('tamamlandi'); assert.match((await oy('mvp',2)).hata,/açık değil/);
  const tarih=(await db.query("select (tarih+7)::text t from public.maclar where hafta=1")).rows[0].t;
  await c('hafta_ekle',{p_tarih:tarih}); await kadro([1,2,3],2); await asama('puanlama',2);
  d=await oy('cirkef',3,1,2);
  assert.equal(ligTablosu(d).find(o=>o.id===3).cirkef,2);
  assert.deepEqual((await durum(1)).secimlerim,{}); // Yönetici oy kullanmadı.
});

test('oyuncu adı, silme ve geri ekleme: geçmiş kadro, puan ve seçim kaybolmaz',async(t)=>{
  const {db,c,kadro,asama,puan,anahtarlar}=await hazirla(t);
  await puan(0,3,8);
  await db.exec("update public.maclar set tarih=current_date-14 where hafta=1;");
  await kadro([1,2,3,6]); await asama('puanlama'); await puan(1,3,7);
  await c('hafta_odul_ver',{p_hafta:1,p_tur:'cirkef',p_alan:3},1);
  await asama('tamamlandi');
  await c('oyuncu_kaydet',{p_oyuncu:3,p_ad:'Volkan K.',p_aktif:true});
  let d=await c('oyuncu_kaydet',{p_oyuncu:3,p_ad:'Volkan K.',p_aktif:false});
  assert.ok(!d.oyuncular.some(o=>o.id===3)); assert.equal(d.arsiv.find(o=>o.id===3).ad,'Volkan K.');
  assert.ok(d.gelenler.includes(3));
  assert.equal(ligTablosu(d).find(o=>o.id===3).genel,7.5);
  assert.equal(ligTablosu(d).find(o=>o.id===3).cirkef,1);
  assert.equal((await c('hafta_durumu',{p_hafta:1},3)).ben,null);
  d=await c('oyuncu_kaydet',{p_oyuncu:3,p_ad:'Volkan K.',p_aktif:true});
  assert.ok(d.oyuncular.some(o=>o.id===3));
  const tarih=(await db.query("select (tarih+7)::text t from public.maclar where hafta=1")).rows[0].t;
  await c('hafta_ekle',{p_tarih:tarih}); await kadro([1,2,3,6],2);
  d=await c('oyuncu_kaydet',{p_oyuncu:3,p_ad:'Volkan K.',p_aktif:false});
  assert.equal((await c('hafta_durumu',{p_hafta:2})).gelenler.includes(3),false);
  assert.equal((await c('hafta_durumu',{p_hafta:1})).gelenler.includes(3),true);
  assert.ok(!JSON.stringify(d).includes(anahtarlar[3]));
});

test('yönetici denge modunu (genel/önceki) ve maça özel takımları belirleyebilir',async(t)=>{
  const {c,kadro,asama,puan}=await hazirla(t);
  await puan(0,3,8);
  await kadro([1,2,3,6]); await asama('puanlama'); await puan(1,3,6);
  await asama('tamamlandi');
  await c('hafta_ekle',{p_tarih:'2030-01-04'});
  await kadro([1,2,3,6],2);
  let d=await c('hafta_denge_kaydet',{p_hafta:2,p_mod:'onceki'});
  assert.equal(d.denge_modu,'onceki');
  assert.equal(d.oyuncular.find(o=>o.id===3).ort,6);
  assert.match((await c('hafta_denge_kaydet',{p_hafta:2,p_mod:'genel'},1)).hata,/yönetici/);
  d=await c('hafta_denge_kaydet',{p_hafta:2,p_mod:'genel'});
  assert.equal(d.oyuncular.find(o=>o.id===3).ort,7);
  d=await c('hafta_takim_kaydet',{p_hafta:2,p_takimlar:{a:[1,3],b:[2,6]}});
  assert.deepEqual(d.sabit_takimlar,{a:[1,3],b:[2,6]});
  assert.match((await c('hafta_takim_kaydet',{p_hafta:2,p_takimlar:{a:[1],b:[2,3,6]}})).hata,/dengeli/);
  d=await c('hafta_takim_kaydet',{p_hafta:2,p_takimlar:null});
  assert.equal(d.sabit_takimlar,null);
});

test('yönetici tekil oy silebilir, dönem veya tüm veritabanını sıfırlayabilir',async(t)=>{
  const {c,kadro,asama,puan}=await hazirla(t);
  await puan(0,3,8);
  await kadro([1,2,3,6]); await asama('puanlama'); await puan(1,3,6);
  await c('hafta_odul_ver',{p_hafta:1,p_tur:'mvp',p_alan:3},1);
  assert.match((await c('hafta_oy_sil',{p_hafta:1,p_veren:1,p_alan:3},1)).hata,/yönetici/);
  let d=await c('hafta_oy_sil',{p_hafta:1,p_veren:1,p_alan:3});
  assert.equal(d.oylar.length,0);
  assert.match((await c('veritabani_sifirla',{p_kapsam:'tumu'},1)).hata,/yönetici/);
  d=await c('veritabani_sifirla',{p_kapsam:'donem',p_hafta:0});
  assert.equal(d.oylar.length,0);
  d=await c('veritabani_sifirla',{p_kapsam:'tumu'});
  assert.equal(d.hafta,1); assert.equal(d.haftalar.length,1); assert.equal(d.gelenler.length,0);
  assert.equal(d.oyuncular.length,20);
});

test('yönetici tarih değiştirebilir, kendi PINini ve başkasına yönetici yetkisini verebilir',async(t)=>{
  const {c}=await hazirla(t);
  let d=await c('hafta_tarih_kaydet',{p_hafta:1,p_tarih:'2030-02-01'});
  assert.equal(d.mac,'2030-02-01');
  d=await c('yonetici_kaydet',{p_oyuncu:1,p_yonetici:true});
  assert.equal(d.oyuncular.find(o=>o.id===1).yonetici,true);
  d=await c('yonetici_kaydet',{p_oyuncu:1,p_yonetici:false});
  assert.equal(d.oyuncular.find(o=>o.id===1).yonetici,false);
  assert.match((await c('yonetici_kaydet',{p_oyuncu:6,p_yonetici:false})).hata,/En az bir/);
  d=await c('pin_kaydet',{p_oyuncu:6,p_pin:'2137'});
  assert.equal(d.hata,undefined);
});

test('yönetici puan dökümü görünürlüğünü herkes, yönetici veya seçili oyuncular yapabilir',async(t)=>{
  const {c}=await hazirla(t);
  await c('hafta_puan_ver',{p_hafta:0,p_alan:2,p_puan:8},1);
  assert.equal((await c('hafta_durumu',{p_hafta:0},2)).oylar.length,1);
  assert.match((await c('oy_gorunurluk_kaydet',{p_mod:'yonetici'},1)).hata,/yönetici/);
  await c('oy_gorunurluk_kaydet',{p_mod:'yonetici'});
  let u2=await c('hafta_durumu',{p_hafta:0},2);
  assert.equal(u2.oy_gorebilir,false); assert.equal(u2.oylar.length,0);
  assert.equal((await c('hafta_durumu',{p_hafta:0},6)).oylar.length,1);
  await c('oy_gorunurluk_kaydet',{p_mod:'secili',p_gorenler:[2]});
  assert.equal((await c('hafta_durumu',{p_hafta:0},2)).oylar.length,1);
  assert.equal((await c('hafta_durumu',{p_hafta:0},3)).oylar.length,0);
});

test('puanlama açıkken sonraki hafta oluşturulabilir; iki hafta aynı anda bağımsız yürür',async(t)=>{
  const {c,kadro,asama,puan}=await hazirla(t);
  await kadro([1,2,3,6]); await asama('puanlama');
  let d=await c('hafta_ekle',{p_tarih:'2030-01-11'});
  assert.equal(d.hafta,2); assert.equal(d.asama,'hazirlik');
  d=await puan(1,3,9);
  assert.equal(d.hafta,1); assert.equal(d.asama,'puanlama');
  await kadro([1,2,6,20],2);
  assert.deepEqual((await c('hafta_durumu',{p_hafta:2})).gelenler,[1,2,6,20]);
  assert.deepEqual((await c('hafta_durumu',{p_hafta:1})).gelenler,[1,2,3,6]);
});

test('buçuklu puanlama (0,5 adım): başlangıç ve haftalık oylarda kaydedilir, geçersiz ondalık reddedilir',async(t)=>{
  const {c,kadro,asama,puan}=await hazirla(t);
  let d=await puan(0,3,7.5);
  assert.equal(d.puanlarim[3],7.5);
  assert.equal(Number(d.ortalamalar.find(p=>p.hafta===0&&p.oyuncu===3).puan),7.5);
  assert.match((await puan(0,3,7.3)).hata,/0,5/);
  assert.match((await puan(0,3,0.5)).hata,/1 ile 10/);
  assert.match((await puan(0,3,10.5)).hata,/1 ile 10/);
  await kadro([1,2,3,6]); await asama('puanlama');
  d=await puan(1,3,8.5);
  assert.equal(d.puanlarim[3],8.5);
  assert.equal(d.oylar.find(o=>o.veren===1&&o.alan===3).puan,8.5);
  assert.equal(ligTablosu(d).find(o=>o.id===3).genel,8); // (7.5 + 8.5) / 2
  d=await puan(1,3,null);
  assert.equal(d.puanlarim[3],undefined);
});

test('onceki hafta modunda o hafta oynamayan oyuncu son oynadığı haftanın puanını alır',async(t)=>{
  const {c,kadro,asama,puan}=await hazirla(t);
  await puan(0,2,8);
  await kadro([1,3,6],1); await asama('puanlama',1);
  await puan(1,3,6);
  await asama('tamamlandi',1);
  await c('hafta_ekle',{p_tarih:'2030-01-18'});
  await kadro([1,2,3,6],2);
  const d=await c('hafta_denge_kaydet',{p_hafta:2,p_mod:'onceki'});
  assert.equal(d.oyuncular.find(o=>o.id===3).ort,6); // 1. hafta puanı
  assert.equal(d.oyuncular.find(o=>o.id===2).ort,8); // 1. haftada oynamadı -> başlangıç puanı
});

test('lig yarışından çıkarma yalnızca yöneticiye açıktır; hesap, oturum, puan ve kart korunur', async(t) => {
  const {db,c,durum,puan,sql}=await hazirla(t);
  const {ligYarisi}=await import('../lig.js');
  await puan(0,3,8);
  const once=await durum(0);
  const hesap=(await db.query('select to_jsonb(o) as o from public.oyuncular o where id=3')).rows[0];
  const oturumlar=(await db.query('select count(*) as n from public.oturumlar')).rows[0].n;
  assert.ok((await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:false,p_anahtar:null})).giris);
  assert.match((await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:false},1)).hata,/yalnızca yönetici/);
  for(const p of [{p_oyuncu:999,p_ligde:false},{p_oyuncu:null,p_ligde:false},{p_oyuncu:3,p_ligde:null}]) {
    assert.ok((await c('lig_yarisi_kaydet',p)).hata);
  }
  let d=await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:false});
  assert.deepEqual(d.lig_haric,[3]);
  assert.equal(ligYarisi(d).some(o=>o.id===3),false);
  assert.equal(ligTablosu(d).find(o=>o.id===3).genel,8);
  assert.deepEqual(d.gelenler,once.gelenler);
  assert.deepEqual(d.ortalamalar,once.ortalamalar);
  assert.deepEqual((await db.query('select to_jsonb(o) as o from public.oyuncular o where id=3')).rows[0],hesap);
  assert.equal((await db.query('select count(*) as n from public.oturumlar')).rows[0].n,oturumlar);
  assert.equal((await c('hafta_durumu',{},3)).ben.id,3);
  d=await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:false});
  assert.deepEqual(d.lig_haric,[3]);
  await db.exec(sql);
  assert.deepEqual((await durum()).lig_haric,[3]);
  d=await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:true});
  assert.deepEqual(d.lig_haric,[]);
  assert.equal(ligYarisi(d).find(o=>o.id===3).genel,8);
});

test('lig yarışından çıkarma diğer oyuncuların geçmiş puanlarını etkilemez; arşiv oyuncusu da yönetilebilir', async(t) => {
  const {c,puan,durum}=await hazirla(t);
  const {ligYarisi}=await import('../lig.js');
  await puan(0,2,7,3);
  await puan(0,3,8);
  await c('oyuncu_kaydet',{p_oyuncu:3,p_ad:'volkan',p_aktif:false});
  await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:false});
  await c('lig_yarisi_kaydet',{p_oyuncu:2,p_ligde:false});
  let d=await c('lig_yarisi_kaydet',{p_oyuncu:3,p_ligde:true});
  assert.deepEqual(d.lig_haric,[2]);
  assert.equal(ligYarisi(d).some(o=>o.id===3),true);
  assert.equal(ligYarisi(d).some(o=>o.id===2),false);
  d=await durum(0);
  assert.equal(Number(d.ortalamalar.find(o=>o.oyuncu===2).puan),7);
});

test('elle seçilen takımlar puan ve mevki değişince aynı maçta korunur; sonraki maça taşınmaz',async(t)=>{
  const {c,kadro,asama,puan,durum}=await hazirla(t);
  const {sabitTakimlar}=await import('../takim.js');
  await kadro([1,2,3,6]);
  const sabit={a:[1,3],b:[2,6]};
  await c('hafta_takim_kaydet',{p_hafta:1,p_takimlar:sabit});
  await puan(0,3,10,6);await puan(0,2,1,6);
  let d=await c('mevki_kaydet',{p_oyuncu:3,p_mevki:'KL',p_yan:[]});
  d=await durum(1);
  assert.deepEqual(d.sabit_takimlar,sabit);
  const sonuc=sabitTakimlar(d.oyuncular.filter(o=>d.gelenler.includes(o.id)),d.sabit_takimlar);
  assert.deepEqual(sonuc.a.map(o=>o.id).sort(),[1,3]);
  assert.deepEqual(sonuc.b.map(o=>o.id).sort(),[2,6]);
  await asama('puanlama');await puan(1,3,2,1);
  assert.deepEqual((await durum(1)).sabit_takimlar,sabit);
  await asama('tamamlandi');
  d=await c('hafta_ekle',{p_tarih:'2030-01-04'});
  assert.equal(d.sabit_takimlar,null);
  assert.deepEqual((await durum(1)).sabit_takimlar,sabit);
});
