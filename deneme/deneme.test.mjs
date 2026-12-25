import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { veritabaniAc as ac } from './sahte-supabase.mjs';
import { takimKur, mevkilereDagit, sabitTakimlar } from '../takim.js';
import { MEVKILER, MEVKI_ADLARI, mevkiGrubu, mevkiKodu } from '../mevkiler.js';

const oyuncu = (id, ort, mevki = null, yan = []) => ({ id, ad: `O${id}`, ort, mevki, yan });
const ort = (t) => t.reduce((s, o) => s + o.guc, 0) / t.length;
const idler = (t) => t.map((o) => o.id).sort((a, b) => a - b);
const aciklar = new Set();
async function veritabaniAc() {
  const v = await ac();
  aciklar.add(v.db);
  await v.db.exec("update public.oyuncular set pin = extensions.crypt('1111', extensions.gen_salt('bf')) where pin is null");
  return v;
}
afterEach(async () => {
  for (const db of aciklar) await db.close();
  aciklar.clear();
});

test('maç tarihi: cumartesi 01.00 olunca sonraki haftaya geçer', async () => {
  const { db } = await veritabaniAc();
  const tarih = async (an) => (await db.query('select mac_tarihi($1::timestamptz)::text t', [an])).rows[0].t;
  assert.equal(await tarih('2026-12-24 13:00+03'), '2026-12-26');
  assert.equal(await tarih('2026-12-25 23:59+03'), '2026-12-26');
  assert.equal(await tarih('2026-12-26 00:59+03'), '2026-12-26');
  assert.equal(await tarih('2026-12-26 01:00+03'), '2027-01-02');
  assert.equal(await tarih('2026-12-27 12:00+03'), '2027-01-02');
  assert.equal(await tarih('2026-12-28 00:30+03'), '2027-01-02');
});

test('geniş kadro 20 kişi, maç kadrosu 14 kişi ve kurulum ikinci kez çalışınca veri bozulmaz', async () => {
  const { db, cagir, sql } = await veritabaniAc();
  const { anahtar } = await cagir('giris', { p_oyuncu: 1, p_pin: '1111' });
  await cagir('puan_ver', { p_anahtar: anahtar, p_alan: 2, p_puan: 7 });
  await db.exec(sql);
  const d = await cagir('durum', { p_anahtar: anahtar });
  assert.equal(d.oyuncular.length, 20);
  assert.equal(d.gelenler.length, 14);
  assert.equal(d.oyuncular[13].ad, 'yuşa');
  assert.deepEqual(d.oyuncular.map((o) => o.ad), ['mahir', 'cevahir', 'volkan', 'ali', 'ilker', 'mert', 'berat', 'gökhan', 'batuhan', 'berker', 'hasan', 'oğuz', 'ufuk', 'yuşa', 'erdoğan', 'ömer', 'sergen', 'erkan', 'cem', 'yasin']);
  assert.deepEqual(d.puanlarim, { 2: 7 });
});

test('anon tablolara ve iç fonksiyonlara erişemez', async () => {
  const { db, cagir } = await veritabaniAc();
  await db.exec('set role anon');
  for (const t of ['oyuncular', 'puanlar', 'oturumlar', 'katilim', 'sabit_takimlar']) {
    await assert.rejects(db.query(`select * from public.${t}`), /permission denied/);
  }
  await db.exec('reset role');
  await assert.rejects(cagir('yonetici_yap', { p_ad: 'mert', p_pin: '1234' }), /permission denied/);
  await assert.rejects(cagir('oturum_oyuncusu', { p_anahtar: crypto.randomUUID() }), /permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(db.query("select public.giris(1, '1111')"), /permission denied/);
  await assert.rejects(db.query('select * from public.oyuncular'), /permission denied/);
  await db.exec('reset role');
});

test('PIN: yalnızca belirlenen PIN ile girilir, 5 yanlışta kilitlenir', async () => {
  const { db, cagir } = await veritabaniAc();
  await db.query("update public.oyuncular set pin = extensions.crypt('4321', extensions.gen_salt('bf')) where id = 3");
  assert.ok((await cagir('giris', { p_oyuncu: 3, p_pin: '4321' })).anahtar);
  assert.ok((await cagir('giris', { p_oyuncu: 3, p_pin: '4321' })).anahtar);
  assert.match((await cagir('giris', { p_oyuncu: 3, p_pin: 'abcd' })).hata, /4 rakam/);
  for (let i = 0; i < 5; i++) {
    assert.match((await cagir('giris', { p_oyuncu: 3, p_pin: '0000' })).hata, /PIN yanlış/);
  }
  assert.match((await cagir('giris', { p_oyuncu: 3, p_pin: '4321' })).hata, /10 dakika/);
});

test('PIN belirlenmemiş hesap ilk girişte sahiplenilemez', async () => {
  const { db, cagir } = await veritabaniAc();
  await db.query('update public.oyuncular set pin = null where id = 2');
  assert.match((await cagir('giris', { p_oyuncu: 2, p_pin: '9999' })).hata, /henüz belirlenmedi/);
  assert.equal((await db.query('select pin from public.oyuncular where id = 2')).rows[0].pin, null);
  await assert.rejects(db.query("select public.yonetici_yap('mert', null)"), /4 rakam/);
});

test('7 gününü dolduran oturum veri değiştiremez ve yeni girişte temizlenir', async () => {
  const { db, cagir } = await veritabaniAc();
  const { anahtar } = await cagir('giris', { p_oyuncu: 1, p_pin: '1111' });
  await db.query("update public.oturumlar set acilis = now() - interval '7 days' where anahtar = $1", [anahtar]);
  assert.equal((await cagir('durum', { p_anahtar: anahtar })).ben, null);
  assert.equal((await cagir('puan_ver', { p_anahtar: anahtar, p_alan: 2, p_puan: 8 })).giris, true);
  assert.ok((await cagir('giris', { p_oyuncu: 1, p_pin: '1111' })).anahtar);
  assert.equal((await db.query('select count(*)::int n from public.oturumlar where anahtar = $1', [anahtar])).rows[0].n, 0);
});

test('yönetici PIN belirler, önceki oturum kapanır; üye başkasının PIN’ini değiştiremez', async () => {
  const { db, cagir } = await veritabaniAc();
  await db.query("select public.yonetici_yap('mert', '9876')");
  const { anahtar: y } = await cagir('giris', { p_oyuncu: 6, p_pin: '9876' });
  const { anahtar: uye } = await cagir('giris', { p_oyuncu: 1, p_pin: '1111' });
  const kaydet = (anahtar, kim, pin) => cagir('pin_kaydet', { p_anahtar: anahtar, p_oyuncu: kim, p_pin: pin });
  assert.match((await kaydet(uye, 2, '9191')).hata, /yönetici/);
  assert.match((await kaydet(y, 1, null)).hata, /4 rakam/);
  assert.equal((await kaydet(y, 6, '9191')).ben.id, 6);
  assert.ok((await cagir('giris', { p_oyuncu: 6, p_pin: '9191' })).anahtar);
  assert.match((await kaydet(y, 999, '9191')).hata, /listede yok/);
  await kaydet(y, 1, '9191');
  assert.equal((await cagir('durum', { p_anahtar: uye })).ben, null);
  assert.match((await cagir('giris', { p_oyuncu: 1, p_pin: '1111' })).hata, /PIN yanlış/);
  assert.ok((await cagir('giris', { p_oyuncu: 1, p_pin: '9191' })).anahtar);
  let d = await cagir('oyuncu_kaydet', { p_anahtar: y, p_oyuncu: null, p_ad: 'yeni oyuncu', p_aktif: true });
  const yeni = d.oyuncular.at(-1).id;
  assert.match((await cagir('giris', { p_oyuncu: yeni, p_pin: '9191' })).hata, /henüz belirlenmedi/);
  d = await kaydet(y, yeni, '9191');
  assert.equal(d.oyuncular.find((o) => o.id === yeni).kayitli, true);
  assert.ok((await cagir('giris', { p_oyuncu: yeni, p_pin: '9191' })).anahtar);
});

test('ortalama ilk oydan itibaren görünür, değişince güncellenir ve son oy silinince boşalır', async () => {
  const { cagir } = await veritabaniAc();
  const a = [];
  for (const id of [1, 2, 3]) a.push((await cagir('giris', { p_oyuncu: id, p_pin: '1111' })).anahtar);
  const ver = (i, alan, p) => cagir('puan_ver', { p_anahtar: a[i], p_alan: alan, p_puan: p });
  const bul = (d, id) => d.oyuncular.find((o) => o.id === id);
  let d = await ver(0, 9, 6);
  assert.equal(Number(bul(d, 9).ort), 6);
  assert.equal(bul(d, 9).oy, 1);
  assert.equal(Number(bul(await cagir('durum'), 9).ort), 6);
  d = await ver(1, 9, 8);
  assert.equal(Number(bul(d, 9).ort), 7);
  assert.equal(bul(d, 9).oy, 2);
  d = await ver(2, 9, 9);
  assert.equal(Number(bul(d, 9).ort), 7.67);
  d = await ver(2, 9, 10);
  assert.equal(Number(bul(d, 9).ort), 8);
  assert.deepEqual(d.puanlarim, { 9: 10 });
  assert.match((await ver(0, 1, 10)).hata, /Kendine/);
  assert.match((await ver(0, 2, 11)).hata, /1 ile 10/);
  assert.equal(Number(bul(await ver(2, 9, null), 9).ort), 7);
  assert.equal(Number(bul(await ver(1, 9, null), 9).ort), 6);
  assert.equal(bul(await ver(0, 9, null), 9).ort, null);
  assert.ok(!('pin' in bul(d, 9)));
  assert.equal((await cagir('puan_ver', { p_anahtar: crypto.randomUUID(), p_alan: 2, p_puan: 5 })).giris, true);
});

test('yetkiler: herkes yalnızca kendini, yönetici herkesi değiştirir', async () => {
  const { db, cagir } = await veritabaniAc();
  const { anahtar: uye } = await cagir('giris', { p_oyuncu: 1, p_pin: '1111' });
  assert.match((await cagir('katil', { p_anahtar: uye, p_oyuncu: 2, p_geliyor: false })).hata, /kendi/);
  assert.match((await cagir('mevki_kaydet', { p_anahtar: uye, p_oyuncu: 2, p_mevki: 'K', p_yan: [] })).hata, /kendi/);
  for (const [f, p] of [['oyuncu_kaydet', { p_oyuncu: null, p_ad: 'Yeni', p_aktif: true }],
    ['pin_sifirla', { p_oyuncu: 2 }]]) {
    assert.match((await cagir(f, { p_anahtar: uye, ...p })).hata, /yönetici/);
  }

  await db.query("select yonetici_yap('mert', '9876')");
  const { anahtar: y } = await cagir('giris', { p_oyuncu: 6, p_pin: '9876' });
  await assert.rejects(cagir('takim_sabitle', { p_anahtar: y, p_takimlar: null }), /permission denied/);
  let d = await cagir('katil', { p_anahtar: y, p_oyuncu: 2, p_geliyor: false });
  assert.equal(Object.hasOwn(d, 'sabit'), false);
  assert.equal(d.gelenler.length, 13);
  // Yeniden gelen sıranın sonuna girer.
  d = await cagir('katil', { p_anahtar: y, p_oyuncu: 2, p_geliyor: true });
  assert.equal(d.gelenler.at(-1), 2);
  d = await cagir('oyuncu_kaydet', { p_anahtar: y, p_oyuncu: 14, p_ad: 'İlker K.', p_aktif: true });
  assert.equal(d.oyuncular.find((o) => o.id === 14).ad, 'İlker K.');
  assert.match((await cagir('oyuncu_kaydet', { p_anahtar: y, p_oyuncu: 14, p_ad: 'ilker', p_aktif: true })).hata, /zaten var/);
  d = await cagir('oyuncu_kaydet', { p_anahtar: y, p_oyuncu: 1, p_ad: 'mahir', p_aktif: false });
  assert.equal(d.oyuncular.length, 19);
  assert.equal((await cagir('durum', { p_anahtar: uye })).ben, null);
  d = await cagir('oyuncu_kaydet', { p_anahtar: y, p_oyuncu: null, p_ad: 'mahir', p_aktif: true });
  assert.equal(d.oyuncular[0].ad, 'mahir');
  assert.match((await cagir('pin_sifirla', { p_anahtar: y, p_oyuncu: 6 })).hata, /siteden/);
});

test('takımlar: 14 kişide fark, mümkün olan en küçüğe 0,25 yakın', () => {
  let t = 7;
  const rasgele = () => (t = (t * 16807) % 2147483647) / 2147483647;
  for (let tur = 0; tur < 30; tur++) {
    const l = Array.from({ length: 14 }, (_, i) =>
      oyuncu(i + 1, Math.round((3 + rasgele() * 7) * 100) / 100, 'KDOF'[Math.floor(rasgele() * 4)]));
    let enAz = Infinity;
    const top = l.reduce((s, o) => s + o.ort, 0);
    for (let m = 0; m < 1 << 14; m++) {
      let n = 0, s = 0;
      for (let i = 0; i < 14; i++) if (m & (1 << i)) { n++; s += l[i].ort; }
      if (n === 7) enAz = Math.min(enAz, Math.abs(2 * s - top) / 7);
    }
    const r = takimKur(l);
    assert.equal(r.a.length, 7);
    assert.equal(r.b.length, 7);
    for (const takim of [r.a, r.b]) {
      assert.deepEqual(['K','D','O','F'].map((yer) => takim.filter((o) => o.yer === yer).length), [1, 2, 3, 1]);
    }
    assert.deepEqual(idler([...r.a, ...r.b]), l.map((o) => o.id));
    assert.ok(Math.abs(ort(r.a) - ort(r.b)) <= enAz + 0.25 + 1e-6);
    // Giriş sırası sonucu değiştirmez.
    const ters = takimKur([...l].reverse());
    assert.deepEqual(idler(ters.a), idler(r.a));
  }
});

test('hat dengesi: aynı mevkiden 4-1 yerine 3-2 bölünür ve az olana yüksek puanlı düşer', () => {
  const l = [
    oyuncu(1, 5.75, 'DF'), oyuncu(2, 7.50, 'DF', ['OS']), oyuncu(3, 7.00, 'FV', ['OS']),
    oyuncu(4, 4.89, 'DF'), oyuncu(5, 7.38, 'OS', ['DF']), oyuncu(6, 6.00, 'DF', ['FV', 'KL', 'OS']),
    oyuncu(7, 6.88, 'OS'), oyuncu(8, 7.67, 'OS', ['DF', 'FV', 'KL']), oyuncu(9, 6.88, 'OS'),
    oyuncu(10, 5.13, 'OS', ['DF']), oyuncu(11, 6.44, 'FV'), oyuncu(12, 6.11, 'OS'),
    oyuncu(13, 6.22, 'FV'), oyuncu(14, 7.33, 'OS'),
  ];
  const r = takimKur(l);
  for (const m of ['D', 'O', 'F']) {
    const ca = r.a.filter((o) => mevkiGrubu(o.mevki) === m).length;
    const cb = r.b.filter((o) => mevkiGrubu(o.mevki) === m).length;
    assert.ok(Math.abs(ca - cb) <= 1, `${m}: ${ca} vs ${cb}`);
  }
  const fva = r.a.filter((o) => mevkiGrubu(o.mevki) === 'F');
  const fvb = r.b.filter((o) => mevkiGrubu(o.mevki) === 'F');
  const az = fva.length < fvb.length ? fva : fvb;
  const cok = fva.length < fvb.length ? fvb : fva;
  assert.ok(ort(az) >= ort(cok));
});

test('iki kaleci ayrı takımlara düşer ve kaleye geçer', () => {
  const l = [oyuncu(1, 9, 'K'), oyuncu(2, 4, 'K'), ...Array.from({ length: 12 }, (_, i) =>
    oyuncu(i + 3, 5 + (i % 5), 'DOFOD'[i % 5]))];
  const r = takimKur(l);
  for (const t of [r.a, r.b]) {
    assert.deepEqual(t.filter((o) => o.yer === 'K').map((o) => o.mevki), ['K']);
  }
});

test('eksik ve tek sayıda kadroda da takım kurulur', () => {
  for (let n = 2; n <= 14; n++) {
    const r = takimKur(Array.from({ length: n }, (_, i) => oyuncu(i + 1, i % 3 ? 5 + i / 4 : null)));
    assert.equal(r.a.length + r.b.length, n);
    assert.ok(r.a.length - r.b.length <= 1);
    assert.ok([...r.a, ...r.b].every((o) => o.yer));
  }
  assert.equal(takimKur([oyuncu(1, 5)]), null);
});

test('mevki dağıtımı yan mevkiyi kullanır, eski sabitleme yok sayılır', () => {
  const t = [oyuncu(1, 5, 'F', ['K']), ...[2, 3, 4, 5, 6, 7].map((i) => oyuncu(i, 5, 'DDOOFO'[i - 2]))];
  assert.equal(mevkilereDagit(t).yerler[0].yer, 'K');
  assert.equal(sabitTakimlar(t, { a: [1, 2, 3], b: [4, 5] }), null);
  assert.equal(sabitTakimlar(t, { a: [1, 2, 3, 4], b: [5, 6, 7] }).a.length, 4);
  for (const bozuk of [{}, { a: null, b: [] }, { a: [1, 1, 2, 3], b: [4, 5, 6] },
    { a: [1, 2, 3, 4], b: [5, 6, 999] }, { a: [1], b: [2, 3, 4, 5, 6, 7] }]) {
    assert.equal(sabitTakimlar(t, bozuk), null);
  }
});

test('bir takımda beş oyuncu defans tercihi yapabilir; asıl mevkileri değiştirilmez', () => {
  const t = [oyuncu(1, 6, 'KL'), ...[2, 3, 4, 5, 6].map((id) => oyuncu(id, 6, 'DF')), oyuncu(7, 6, 'FV')];
  const once = structuredClone(t);
  const {yerler} = mevkilereDagit(t);
  assert.equal(yerler.length, 7);
  assert.equal(yerler.filter((o) => mevkiGrubu(o.mevki) === 'D').length, 5);
  assert.equal(yerler.filter((o) => o.yer === 'D').length, 2);
  assert.equal(yerler.filter((o) => o.yer === 'O').length, 3);
  assert.equal(yerler.filter((o) => o.yer === 'K').length, 1);
  assert.equal(yerler.filter((o) => o.yer === 'F').length, 1);
  assert.ok(yerler.every((o) => mevkiGrubu(o.gorev) === o.yer));
  assert.deepEqual(t, once);
});

test('dört mevki seçilebilir; eski ayrıntılı tercihler puan kaybı olmadan sadeleşir', async () => {
  const {db, cagir, sql} = await veritabaniAc();
  const {anahtar} = await cagir('giris', {p_oyuncu: 1, p_pin: '1111'});
  assert.deepEqual(MEVKILER, ['KL', 'DF', 'OS', 'FV']);
  for (const m of MEVKILER) {
    const yan = MEVKILER.find((x) => x !== m);
    const d = await cagir('mevki_kaydet', {p_anahtar: anahtar, p_oyuncu: 1, p_mevki: m, p_yan: [m, yan, yan]});
    assert.equal(d.hata, undefined, m);
    const o = d.oyuncular.find((o) => o.id === 1);
    assert.equal(o.mevki, m);
    assert.deepEqual(o.yan, [yan]);
    assert.ok(MEVKI_ADLARI[m]);
  }
  assert.match((await cagir('mevki_kaydet', {p_anahtar: anahtar, p_oyuncu: 1, p_mevki: 'YANLIS', p_yan: []})).hata, /Geçersiz/);
  const eski = {SLB:'DF', SĞB:'DF', STP:'DF', LBR:'DF', SLA:'OS', SĞA:'OS', SLK:'OS', SĞK:'OS', DOS:'OS', OOS:'OS', OA:'OS', GÖ:'OS', SLF:'FV', SĞF:'FV', GF:'FV', SF:'FV'};
  for (const [kod, beklenen] of Object.entries(eski)) {
    assert.equal(mevkiKodu(kod), beklenen);
    const d = await cagir('mevki_kaydet', {p_anahtar: anahtar, p_oyuncu: 1, p_mevki: kod, p_yan: []});
    assert.equal(d.oyuncular.find((o) => o.id === 1).mevki, beklenen);
  }
  await cagir('puan_ver', {p_anahtar: anahtar, p_alan: 2, p_puan: 7});
  await db.exec("alter table public.oyuncular drop constraint oyuncular_mevki_check; alter table public.oyuncular drop constraint oyuncular_yan_check; update public.oyuncular set mevki='SLB', yan=array['STP','LBR','OOS','GÖ','SF','FV'] where id=1;");
  await db.exec(sql);
  const o = (await cagir('durum')).oyuncular.find((o) => o.id === 1);
  assert.equal(o.mevki, 'DF');
  assert.deepEqual(o.yan, ['OS', 'FV']);
  assert.deepEqual((await cagir('durum', {p_anahtar: anahtar})).puanlarim, {2: 7});
  const d = await cagir('mevki_kaydet', {p_anahtar: anahtar, p_oyuncu: 1, p_mevki: 'K', p_yan: ['D']});
  assert.equal(d.oyuncular.find((o) => o.id === 1).mevki, 'KL');
});

test('puan dökümü giriş yapanlara gösterilir; oylar güncellenir, silinen oyuncunun geçmiş oyları korunur', async () => {
  const {db, cagir} = await veritabaniAc();
  const a = (await cagir('giris', {p_oyuncu: 1, p_pin: '1111'})).anahtar;
  const b = (await cagir('giris', {p_oyuncu: 2, p_pin: '1111'})).anahtar;
  await cagir('puan_ver', {p_anahtar: a, p_alan: 3, p_puan: 6});
  let d = await cagir('puan_ver', {p_anahtar: b, p_alan: 3, p_puan: 8});
  assert.deepEqual(d.oylar, [{veren: 1, alan: 3, puan: 6}, {veren: 2, alan: 3, puan: 8}]);
  assert.deepEqual((await cagir('durum')).oylar, []);
  d = await cagir('puan_ver', {p_anahtar: a, p_alan: 3, p_puan: 9});
  assert.deepEqual(d.oylar, [{veren: 1, alan: 3, puan: 9}, {veren: 2, alan: 3, puan: 8}]);
  assert.deepEqual(d.puanlarim, {3: 9});
  await db.query('update public.oyuncular set aktif=false where id=2');
  assert.deepEqual((await cagir('durum', {p_anahtar: a})).oylar, [{veren: 1, alan: 3, puan: 9},{veren: 2, alan: 3, puan: 8}]);
  d = await cagir('puan_ver', {p_anahtar: a, p_alan: 3, p_puan: null});
  assert.deepEqual(d.oylar, [{veren: 2, alan: 3, puan: 8}]);
  assert.ok(d.oyuncular.every((o) => !Object.hasOwn(o, 'pin')));
});
