-- Halısaha sitesi veritabanı.
-- Supabase > SQL Editor içine tamamını yapıştırıp bir kez çalıştırın.
-- Yeniden çalıştırmak zararsızdır: oyuncular ve puanlar silinmez.
--
-- Tablolara dışarıdan doğrudan erişim yoktur; site yalnızca aşağıdaki
-- fonksiyonları çağırır. Ortalamalar ilk oydan itibaren görünür;
-- giriş yapan oyuncular kimin kime kaç puan verdiğini de görebilir.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Eski ayrıntılı mevkiler dört halısaha mevkisine eşlenir.
create or replace function public.mevki_sadelestir(p_kod text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kod in ('K','KL') then 'KL'
    when p_kod in ('D','DF','SLB','SĞB','STP','LBR') then 'DF'
    when p_kod in ('O','OS','SLA','SĞA','SLK','SĞK','DOS','OOS','OA','GÖ') then 'OS'
    when p_kod in ('F','FV','SLF','SĞF','GF','SF') then 'FV'
    else nullif(p_kod, '') end
$$;
revoke execute on function public.mevki_sadelestir(text) from public, anon, authenticated;


-- Tablolar ------------------------------------------------------------------

create table if not exists public.oyuncular (
  id          int generated always as identity primary key,
  ad          text not null unique check (length(ad) between 2 and 24),
  mevki       text check (mevki in ('KL','DF','OS','FV')),
  yan         text[] not null default '{}' check (yan <@ array['KL','DF','OS','FV']),
  pin         text,
  yonetici    boolean not null default false,
  aktif       boolean not null default true,
  hatali      int not null default 0,
  kilit       timestamptz
);

-- Mevcut tercihler sadeleştirilir; oyuncu kimlikleri, PIN'leri ve puanları korunur.
alter table public.oyuncular drop constraint if exists oyuncular_mevki_check;
alter table public.oyuncular drop constraint if exists oyuncular_yan_check;
update public.oyuncular o set
  mevki = public.mevki_sadelestir(o.mevki),
  yan = array(select q.kod from (
        select public.mevki_sadelestir(x.m) as kod, min(x.sira) as sira
          from unnest(o.yan) with ordinality as x(m, sira)
         group by public.mevki_sadelestir(x.m)
      ) q where q.kod is not null and q.kod is distinct from public.mevki_sadelestir(o.mevki)
      order by q.sira);
alter table public.oyuncular add constraint oyuncular_mevki_check check (mevki in ('KL','DF','OS','FV'));
alter table public.oyuncular add constraint oyuncular_yan_check check (yan <@ array['KL','DF','OS','FV'] and array_position(yan, null) is null);

create table if not exists public.oturumlar (
  anahtar     uuid primary key default gen_random_uuid(),
  oyuncu      int not null references public.oyuncular on delete cascade,
  acilis      timestamptz not null default now()
);

create table if not exists public.puanlar (
  veren       int not null references public.oyuncular on delete cascade,
  alan        int not null references public.oyuncular on delete cascade,
  puan        numeric(3,1) not null check (puan between 1 and 10 and mod(puan * 2, 1) = 0),
  primary key (veren, alan),
  check (veren <> alan)
);
alter table public.puanlar drop constraint if exists puanlar_puan_check;
alter table public.puanlar alter column puan type numeric(3,1) using puan::numeric(3,1);
alter table public.puanlar add constraint puanlar_puan_check check (puan between 1 and 10 and mod(puan * 2, 1) = 0);

create table if not exists public.katilim (
  mac         date not null,
  oyuncu      int not null references public.oyuncular on delete cascade,
  sira        bigint generated always as identity,
  primary key (mac, oyuncu)
);

create table if not exists public.sabit_takimlar (
  mac         date primary key,
  takimlar    jsonb not null
);

alter table public.oyuncular      enable row level security;
alter table public.oturumlar      enable row level security;
alter table public.puanlar        enable row level security;
alter table public.katilim        enable row level security;
alter table public.sabit_takimlar enable row level security;

revoke all on public.oyuncular, public.oturumlar, public.puanlar,
              public.katilim, public.sabit_takimlar from public, anon, authenticated;

-- İç yardımcılar ------------------------------------------------------------

-- Maç cumayı cumartesiye bağlayan gece 00.00-01.00. Dönen tarih cumartesidir;
-- saat 01.00'i geçince bir sonraki haftaya atlar.
create or replace function public.mac_tarihi(p_an timestamptz)
returns date language sql immutable set search_path = '' as $$
  select g + (case extract(isodow from g)::int when 6 then 7 when 7 then 6
              else 6 - extract(isodow from g)::int end)
  from (select ((p_an at time zone 'Europe/Istanbul') - interval '1 hour')::date as g) x
$$;

create or replace function public.oturum_oyuncusu(p_anahtar uuid)
returns public.oyuncular language sql stable security definer set search_path = '' as $$
  select o from public.oturumlar t join public.oyuncular o on o.id = t.oyuncu
  where t.anahtar = p_anahtar and o.aktif and o.pin is not null
    and t.acilis > now() - interval '7 days'
$$;

-- Yöneticiyi belirler. Yalnızca SQL Editor'den çalışır:
--   select yonetici_yap('mert', 'SECTIGIN_PIN');
create or replace function public.yonetici_yap(p_ad text, p_pin text)
returns text language plpgsql set search_path = '' as $$
begin
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then raise exception 'PIN 4 rakam olmalı'; end if;
  update public.oyuncular
     set yonetici = true, hatali = 0, kilit = null,
         pin = extensions.crypt(p_pin, extensions.gen_salt('bf'))
   where ad = p_ad;
  if not found then raise exception '% adında oyuncu yok', p_ad; end if;
  delete from public.oturumlar
   where oyuncu = (select id from public.oyuncular where ad = p_ad);
  return p_ad || ' yönetici oldu';
end $$;

-- Sitenin çağırdığı fonksiyonlar ---------------------------------------------

create or replace function public.durum(p_anahtar uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m   date := public.mac_tarihi(now());
begin
  return jsonb_build_object(
    'mac', m,
    'ben', case when ben.id is not null
                then jsonb_build_object('id', ben.id, 'yonetici', ben.yonetici) end,
    'oyuncular', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'ad', o.ad, 'mevki', o.mevki, 'yan', o.yan,
        'kayitli', o.pin is not null,
        'oy', coalesce(p.oy, 0),
        'ort', p.ort) order by o.id), '[]')
      from public.oyuncular o
      left join (select alan, count(*) oy, round(avg(puan), 2) ort
                   from public.puanlar q join public.oyuncular v on v.id = q.veren and v.aktif
                  group by alan) p on p.alan = o.id
      where o.aktif),
    'gelenler', (
      select coalesce(jsonb_agg(k.oyuncu order by k.sira), '[]')
      from public.katilim k join public.oyuncular o on o.id = k.oyuncu and o.aktif
      where k.mac = m),
    'puanlarim', (
      select coalesce(jsonb_object_agg(alan, puan), '{}')
      from public.puanlar where veren = ben.id),
    'oylar', case when ben.id is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object('veren', q.veren, 'alan', q.alan, 'puan', q.puan)
                                order by q.veren, q.alan), '[]')
      from public.puanlar q
      join public.oyuncular v on v.id = q.veren and v.aktif
      join public.oyuncular a on a.id = q.alan and a.aktif
    ) end
  );
end $$;

create or replace function public.giris(p_oyuncu int, p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.oyuncular;
  a uuid;
begin
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('hata', 'PIN 4 rakam olmalı.');
  end if;
  select * into o from public.oyuncular where id = p_oyuncu and aktif for update;
  if not found then return jsonb_build_object('hata', 'Bu oyuncu listede yok.'); end if;
  if o.kilit > now() then
    return jsonb_build_object('hata', 'Çok fazla yanlış PIN girildi. 10 dakika sonra yeniden dene.');
  end if;

  if o.pin is null then
    return jsonb_build_object('hata', 'Bu hesabın PIN’i henüz belirlenmedi. Yöneticiye haber ver.');
  end if;
  if o.pin <> extensions.crypt(p_pin, o.pin) then
    update public.oyuncular
       set hatali = case when hatali >= 4 then 0 else hatali + 1 end,
           kilit  = case when hatali >= 4 then now() + interval '10 minutes' end
     where id = o.id;
    return jsonb_build_object('hata', 'PIN yanlış. Unuttuysan yönetici sıfırlayabilir.');
  end if;

  update public.oyuncular set hatali = 0, kilit = null where id = o.id;
  delete from public.oturumlar where acilis <= now() - interval '7 days';
  insert into public.oturumlar (oyuncu) values (o.id) returning anahtar into a;
  return jsonb_build_object('anahtar', a);
end $$;

create or replace function public.cikis(p_anahtar uuid)
returns jsonb language sql security definer set search_path = '' as $$
  delete from public.oturumlar where anahtar = p_anahtar;
  select '{}'::jsonb;
$$;

-- p_puan boş gelirse verilen puan geri alınır.
drop function if exists public.puan_ver(uuid, int, int);
create or replace function public.puan_ver(p_anahtar uuid, p_alan int, p_puan numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null then return jsonb_build_object('hata', 'Yeniden giriş yap.', 'giris', true); end if;
  if p_alan = ben.id then return jsonb_build_object('hata', 'Kendine puan veremezsin.'); end if;
  if not exists (select 1 from public.oyuncular where id = p_alan and aktif) then
    return jsonb_build_object('hata', 'Bu oyuncu listede yok.');
  end if;
  if p_puan is null then
    delete from public.puanlar where veren = ben.id and alan = p_alan;
  elsif p_puan between 1 and 10 and mod(p_puan * 2, 1) = 0 then
    insert into public.puanlar values (ben.id, p_alan, p_puan)
    on conflict (veren, alan) do update set puan = excluded.puan;
  else
    return jsonb_build_object('hata', 'Puan 1 ile 10 arasında, 0,5 adımlarla olmalı.');
  end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.mevki_kaydet(p_anahtar uuid, p_oyuncu int, p_mevki text, p_yan text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m text;
  y text[];
  izinli constant text[] := array['KL','DF','OS','FV'];
begin
  if ben.id is null then return jsonb_build_object('hata', 'Yeniden giriş yap.', 'giris', true); end if;
  if ben.id <> p_oyuncu and not ben.yonetici then
    return jsonb_build_object('hata', 'Yalnızca kendi mevkini değiştirebilirsin.');
  end if;
  m := public.mevki_sadelestir(p_mevki);
  select coalesce(array_agg(distinct v) filter (where v is not null and v is distinct from m), '{}') into y
  from (select public.mevki_sadelestir(x) as v
        from unnest(coalesce(p_yan, '{}')) x) secim;
  if (m is not null and not (m = any(izinli))) or not (y <@ izinli) then
    return jsonb_build_object('hata', 'Geçersiz mevki seçimi.');
  end if;
  update public.oyuncular set mevki = m, yan = y where id = p_oyuncu and aktif;
  if not found then return jsonb_build_object('hata', 'Bu oyuncu listede yok.'); end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.katil(p_anahtar uuid, p_oyuncu int, p_geliyor boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m   date := public.mac_tarihi(now());
begin
  if ben.id is null then return jsonb_build_object('hata', 'Yeniden giriş yap.', 'giris', true); end if;
  if ben.id <> p_oyuncu and not ben.yonetici then
    return jsonb_build_object('hata', 'Yalnızca kendi durumunu değiştirebilirsin.');
  end if;
  if p_geliyor then
    insert into public.katilim (mac, oyuncu)
    select m, id from public.oyuncular where id = p_oyuncu and aktif
    on conflict do nothing;
  else
    delete from public.katilim where mac = m and oyuncu = p_oyuncu;
  end if;
  -- Kadro değişince sabitlenmiş takımlar geçerliliğini yitirir.
  if found then delete from public.sabit_takimlar where mac = m; end if;
  return public.durum(p_anahtar);
end $$;

-- Yönetici: p_oyuncu boşsa yeni oyuncu ekler, doluysa adını / listede oluşunu değiştirir.
create or replace function public.oyuncu_kaydet(p_anahtar uuid, p_oyuncu int, p_ad text, p_aktif boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  y   text := btrim(coalesce(p_ad, ''));
begin
  if ben.id is null or not ben.yonetici then
    return jsonb_build_object('hata', 'Bunu yalnızca yönetici yapabilir.');
  end if;
  if length(y) not between 2 and 24 then
    return jsonb_build_object('hata', 'Ad 2 ile 24 harf arasında olmalı.');
  end if;
  if exists (select 1 from public.oyuncular where ad = y and aktif and id is distinct from p_oyuncu) then
    return jsonb_build_object('hata', 'Bu adda bir oyuncu zaten var.');
  end if;
  if p_oyuncu = ben.id and not p_aktif then
    return jsonb_build_object('hata', 'Kendini listeden çıkaramazsın.');
  end if;
  if p_oyuncu is null then
    -- Daha önce çıkarılmış biri aynı adla eklenirse puanlarıyla geri döner.
    insert into public.oyuncular (ad) values (y)
    on conflict (ad) do update set aktif = true;
  else
    if exists (select 1 from public.oyuncular where ad = y and id <> p_oyuncu) then
      return jsonb_build_object('hata', 'Bu ad listeden çıkarılmış bir oyuncuya ait.');
    end if;
    update public.oyuncular set ad = y, aktif = p_aktif where id = p_oyuncu;
    if not p_aktif then
      delete from public.oturumlar where oyuncu = p_oyuncu;
      delete from public.katilim where oyuncu = p_oyuncu and mac = public.mac_tarihi(now());
      if found then delete from public.sabit_takimlar where mac = public.mac_tarihi(now()); end if;
    end if;
  end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.pin_sifirla(p_anahtar uuid, p_oyuncu int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then
    return jsonb_build_object('hata', 'Bunu yalnızca yönetici yapabilir.');
  end if;
  -- Yönetici hesabı SQL Editor dışında kilitlenemez.
  if exists (select 1 from public.oyuncular where id = p_oyuncu and yonetici) then
    return jsonb_build_object('hata', 'Yönetici PIN''i siteden sıfırlanamaz.');
  end if;
  update public.oyuncular set pin = null, hatali = 0, kilit = null where id = p_oyuncu;
  delete from public.oturumlar where oyuncu = p_oyuncu;
  return public.durum(p_anahtar);
end $$;

-- Yönetici bir oyuncunun PIN'ini belirler; boş PIN ile ilk girişte hesap alınamaz.
create or replace function public.pin_kaydet(p_anahtar uuid, p_oyuncu int, p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then
    return jsonb_build_object('hata', 'Bunu yalnızca yönetici yapabilir.');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('hata', 'PIN 4 rakam olmalı.');
  end if;
  update public.oyuncular
     set pin = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), hatali = 0, kilit = null
   where id = p_oyuncu and aktif;
  if not found then return jsonb_build_object('hata', 'Bu oyuncu listede yok.'); end if;
  delete from public.oturumlar where oyuncu = p_oyuncu and anahtar is distinct from p_anahtar;
  return public.durum(p_anahtar);
end $$;

-- p_takimlar: {"a":[id,...],"b":[id,...]}; boş gelirse sabitleme kalkar.
create or replace function public.takim_sabitle(p_anahtar uuid, p_takimlar jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m   date := public.mac_tarihi(now());
  ids int[];
  kadro int[];
begin
  if ben.id is null or not ben.yonetici then
    return jsonb_build_object('hata', 'Bunu yalnızca yönetici yapabilir.');
  end if;
  if p_takimlar is null then
    delete from public.sabit_takimlar where mac = m;
  else
    if jsonb_typeof(p_takimlar) is distinct from 'object'
       or jsonb_typeof(p_takimlar->'a') is distinct from 'array'
       or jsonb_typeof(p_takimlar->'b') is distinct from 'array' then
      return jsonb_build_object('hata', 'İki takımın oyuncu listesi gerekli.');
    end if;
    if jsonb_array_length(p_takimlar->'a') = 0 or jsonb_array_length(p_takimlar->'b') = 0
       or abs(jsonb_array_length(p_takimlar->'a') - jsonb_array_length(p_takimlar->'b')) > 1 then
      return jsonb_build_object('hata', 'Takımların kişi sayıları dengeli olmalı.');
    end if;
    if exists (select 1 from jsonb_array_elements((p_takimlar->'a') || (p_takimlar->'b')) x
               where jsonb_typeof(x) is distinct from 'number') then
      return jsonb_build_object('hata', 'Takımlarda geçersiz oyuncu var.');
    end if;
    begin
      select array_agg(x::int order by x::int) into ids
      from jsonb_array_elements_text((p_takimlar->'a') || (p_takimlar->'b')) x;
    exception when invalid_text_representation or numeric_value_out_of_range then
      return jsonb_build_object('hata', 'Takımlarda geçersiz oyuncu var.');
    end;
    select array_agg(oyuncu order by oyuncu) into kadro from (
      select k.oyuncu from public.katilim k join public.oyuncular o on o.id = k.oyuncu and o.aktif
      where k.mac = m order by k.sira limit 14
    ) ilk;
    if ids is distinct from kadro then
      return jsonb_build_object('hata', 'Kadro değişti. Sayfayı yenileyip takımları yeniden sabitle.');
    end if;
    insert into public.sabit_takimlar values (m, p_takimlar)
    on conflict (mac) do update set takimlar = excluded.takimlar;
  end if;
  return public.durum(p_anahtar);
end $$;

-- Yetkiler ------------------------------------------------------------------

revoke execute on function
  public.mac_tarihi(timestamptz), public.oturum_oyuncusu(uuid), public.yonetici_yap(text, text), public.mevki_sadelestir(text)
  from public, anon, authenticated;

-- Yeni fonksiyonların varsayılan PUBLIC yetkilerini de açıkça kaldır.
revoke execute on function
  public.durum(uuid), public.giris(int, text), public.cikis(uuid),
  public.puan_ver(uuid, int, numeric), public.mevki_kaydet(uuid, int, text, text[]),
  public.katil(uuid, int, boolean), public.oyuncu_kaydet(uuid, int, text, boolean),
  public.pin_sifirla(uuid, int), public.pin_kaydet(uuid, int, text), public.takim_sabitle(uuid, jsonb)
  from public, anon, authenticated;

grant usage on schema public to anon;
grant execute on function
  public.durum(uuid), public.giris(int, text), public.cikis(uuid),
  public.puan_ver(uuid, int, numeric), public.mevki_kaydet(uuid, int, text, text[]),
  public.katil(uuid, int, boolean), public.oyuncu_kaydet(uuid, int, text, boolean),
  public.pin_sifirla(uuid, int), public.pin_kaydet(uuid, int, text)
  to anon;

-- İlk kadro -----------------------------------------------------------------

do $$
begin
  if not exists (select 1 from public.oyuncular) then
    insert into public.oyuncular (ad)
    select ad from unnest(array[
      'mahir','cevahir','volkan','ali','ilker','mert','berat','gökhan',
      'batuhan','berker','hasan','oğuz','ufuk','erdogan'
    ]) with ordinality as l(ad, n) order by n;

    insert into public.katilim (mac, oyuncu)
    select public.mac_tarihi(now()), id from public.oyuncular order by id;
  end if;
end $$;

-- Haftalık lig: başlangıç puanları korunur, maçlar ayrı değerlendirilir. --------
alter table public.oyuncular add column if not exists liste_sirasi int;
update public.oyuncular set liste_sirasi = id where liste_sirasi is null;
alter table public.oyuncular alter column liste_sirasi set default 100000;
alter table public.oyuncular alter column liste_sirasi set not null;

create table if not exists public.maclar (
  hafta int primary key check (hafta > 0),
  tarih date not null unique,
  asama text not null default 'hazirlik' check (asama in ('hazirlik','puanlama','tamamlandi'))
);
alter table public.maclar add column if not exists denge_modu text not null default 'genel' check (denge_modu in ('genel','onceki'));
create table if not exists public.hafta_puanlari (
  hafta int not null references public.maclar,
  veren int not null references public.oyuncular,
  alan int not null references public.oyuncular,
  puan numeric(3,1) not null check (puan between 1 and 10 and mod(puan * 2, 1) = 0),
  primary key (hafta, veren, alan), check (veren <> alan)
);
alter table public.hafta_puanlari drop constraint if exists hafta_puanlari_puan_check;
alter table public.hafta_puanlari alter column puan type numeric(3,1) using puan::numeric(3,1);
alter table public.hafta_puanlari add constraint hafta_puanlari_puan_check check (puan between 1 and 10 and mod(puan * 2, 1) = 0);
create index if not exists hafta_puanlari_alan on public.hafta_puanlari (alan, hafta);
create table if not exists public.hafta_odulleri (
  hafta int not null references public.maclar,
  veren int not null references public.oyuncular,
  tur text not null check (tur in ('mvp','cirkef')),
  alan int not null references public.oyuncular,
  primary key (hafta, veren, tur), check (veren <> alan)
);
create index if not exists hafta_odulleri_alan on public.hafta_odulleri (alan, tur);
alter table public.maclar enable row level security;
alter table public.hafta_puanlari enable row level security;
alter table public.hafta_odulleri enable row level security;
revoke all on public.maclar, public.hafta_puanlari, public.hafta_odulleri from public, anon, authenticated;

-- İlk geçişte mevcut kimlikleri ve puanları değiştirmeden geniş kadro kurulur.
do $$
declare isim text; n int := 0;
begin
  if not exists (select 1 from public.maclar) then
    update public.oyuncular set ad = 'erdoğan' where ad = 'erdogan'
      and not exists (select 1 from public.oyuncular where ad = 'erdoğan');
    foreach isim in array array['mahir','cevahir','volkan','ali','ilker','mert','berat','gökhan','batuhan','berker','hasan','oğuz','ufuk','yuşa','erdoğan','ömer','sergen','erkan','cem','yasin'] loop
      n := n + 1;
      insert into public.oyuncular(ad,liste_sirasi) select isim,n
        where not exists(select 1 from public.oyuncular where ad=isim);
      update public.oyuncular set liste_sirasi=n where ad=isim;
    end loop;
    insert into public.maclar(hafta,tarih) values (1,public.mac_tarihi(now()));
  end if;
end $$;

-- Her dönem bir kez ağırlık alır: başlangıç 8 + 1. hafta 7 => genel 7,5.
create or replace function public.lig_ortalamalari()
returns table(hafta int, oyuncu int, puan numeric, oy bigint)
language sql stable set search_path = '' as $$
  select 0, alan, round(avg(puan),2), count(*) from public.puanlar group by alan
  union all
  select p.hafta, p.alan, round(avg(p.puan),2), count(*) from public.hafta_puanlari p
    join public.maclar m on m.hafta=p.hafta and m.asama in ('puanlama','tamamlandi')
    group by p.hafta,p.alan
$$;
revoke execute on function public.lig_ortalamalari() from public,anon,authenticated;

create table if not exists public.ayarlar (
  ad text primary key,
  deger jsonb not null
);
alter table public.ayarlar enable row level security;
revoke all on public.ayarlar from public, anon, authenticated;

-- Oyuncu kartları: fotoğraflar durum yanıtından ayrı yüklenir.
create table if not exists public.oyuncu_fotograflari (
  oyuncu int primary key references public.oyuncular on delete cascade,
  veri text,
  surum bigint not null default 1,
  check (veri is null or (octet_length(veri) <= 220000 and veri ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'))
);
create table if not exists public.oyuncu_ozellikleri (
  hafta int not null check (hafta >= 0),
  veren int not null references public.oyuncular on delete cascade,
  alan int not null references public.oyuncular on delete cascade,
  hiz numeric not null check (hiz between 1 and 10 and mod(hiz*2,1)=0),
  sut numeric not null check (sut between 1 and 10 and mod(sut*2,1)=0),
  pas numeric not null check (pas between 1 and 10 and mod(pas*2,1)=0),
  dribbling numeric not null check (dribbling between 1 and 10 and mod(dribbling*2,1)=0),
  defans numeric not null check (defans between 1 and 10 and mod(defans*2,1)=0),
  fizik numeric not null check (fizik between 1 and 10 and mod(fizik*2,1)=0),
  primary key (hafta,veren,alan), check (veren <> alan)
);
create index if not exists oyuncu_ozellikleri_alan on public.oyuncu_ozellikleri(alan,hafta);
alter table public.oyuncu_fotograflari enable row level security;
alter table public.oyuncu_ozellikleri enable row level security;
revoke all on public.oyuncu_fotograflari, public.oyuncu_ozellikleri from public,anon,authenticated;

-- PIN oturumlu uygulamada tüm yazmalar mevcut oturum doğrulamasını kullanır.
create or replace function public.oyuncu_foto_kaydet(p_anahtar uuid,p_oyuncu int,p_veri text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  if p_oyuncu is distinct from ben.id and not ben.yonetici then return jsonb_build_object('hata','Yalnızca kendi fotoğrafını değiştirebilirsin.'); end if;
  if not exists(select 1 from public.oyuncular where id=p_oyuncu and aktif) then return jsonb_build_object('hata','Oyuncu bulunamadı.'); end if;
  if p_veri is not null and (octet_length(p_veri)>220000 or p_veri !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$') then
    return jsonb_build_object('hata','Geçerli bir JPG, PNG veya WebP fotoğraf seç.'); end if;
  insert into public.oyuncu_fotograflari(oyuncu,veri) values(p_oyuncu,p_veri)
    on conflict(oyuncu) do update set veri=excluded.veri,surum=public.oyuncu_fotograflari.surum+1;
  return jsonb_build_object('tamam',true);
end $$;
create or replace function public.oyuncu_foto_al(p_oyuncu int)
returns text language sql stable security definer set search_path = '' as $$
  select f.veri from public.oyuncu_fotograflari f join public.oyuncular o on o.id=f.oyuncu where f.oyuncu=p_oyuncu
$$;
revoke execute on function public.oyuncu_foto_kaydet(uuid,int,text),public.oyuncu_foto_al(int) from public,anon,authenticated;
grant execute on function public.oyuncu_foto_kaydet(uuid,int,text),public.oyuncu_foto_al(int) to anon;

create or replace function public.hafta_durumu(p_anahtar uuid default null, p_hafta int default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m public.maclar;
  h int;
  acik boolean := not exists(select 1 from public.maclar where asama <> 'hazirlik');
  v_gorunurluk text := coalesce((select deger #>> '{}' from public.ayarlar where ad = 'oy_gorunurluk'), 'herkes');
  v_gorenler jsonb := coalesce((select deger from public.ayarlar where ad = 'oy_gorenler'), '[]'::jsonb);
  oy_gorebilir boolean := ben.id is not null and (
    ben.yonetici or v_gorunurluk = 'herkes' or (v_gorunurluk = 'secili' and v_gorenler @> to_jsonb(ben.id))
  );
begin
  select * into m from public.maclar where hafta=coalesce(nullif(p_hafta,0),(select max(hafta) from public.maclar));
  if m.hafta is null then return jsonb_build_object('hata','Bu hafta bulunamadı.'); end if;
  h := case when p_hafta=0 then 0 else m.hafta end;
  return jsonb_build_object(
    'hafta',h,'mac',m.tarih,'asama',case when h=0 then 'baslangic' else m.asama end,
    'lig_haric',coalesce((select deger from public.ayarlar where ad='lig_haric'),'[]'::jsonb),
    'denge_modu',m.denge_modu,
    'sabit_takimlar',case when h=0 then null else (select takimlar from public.sabit_takimlar where mac=m.tarih) end,
    'baslangic_acik',acik,
    'mac_bitti',now() >= ((m.tarih::timestamp + interval '1 hour') at time zone 'Europe/Istanbul'),
    'ben',case when ben.id is not null then jsonb_build_object('id',ben.id,'yonetici',ben.yonetici) end,
    'haftalar',(select jsonb_agg(jsonb_build_object('hafta',hafta,'tarih',tarih,'asama',asama) order by hafta) from public.maclar),
    'oyuncular',(
      select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'ad',o.ad,'mevki',o.mevki,'yan',o.yan,
        'aktif',o.aktif,'kayitli',o.pin is not null,'yonetici',o.yonetici,'sira',o.liste_sirasi,
        'foto', (select surum from public.oyuncu_fotograflari where oyuncu=o.id and veri is not null),
        'oy',coalesce((select sum(q.oy) from public.lig_ortalamalari() q where q.oyuncu=o.id and (h=0 or q.hafta<h)),0),
        'ort',case when h>0 and m.denge_modu='onceki'
          then coalesce(
            (select round(avg(q.puan),2) from public.lig_ortalamalari() q where q.oyuncu=o.id and q.hafta=h-1),
            (select q.puan from public.lig_ortalamalari() q where q.oyuncu=o.id and q.hafta<h order by q.hafta desc limit 1))
          else (select round(avg(q.puan),2) from public.lig_ortalamalari() q where q.oyuncu=o.id and (h=0 or q.hafta<h)) end)
        order by o.liste_sirasi,o.id),'[]') from public.oyuncular o where o.aktif),
    'arsiv',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'ad',ad,'aktif',aktif,'mevki',mevki,'yan',yan,'foto',(select surum from public.oyuncu_fotograflari where oyuncu=id and veri is not null)) order by liste_sirasi,id),'[]') from public.oyuncular where not aktif),
    'gelenler',(select coalesce(jsonb_agg(oyuncu order by sira),'[]') from public.katilim where mac=m.tarih),
    'puanlarim',case when h=0 then (select coalesce(jsonb_object_agg(alan,puan),'{}') from public.puanlar where veren=ben.id)
      else (select coalesce(jsonb_object_agg(alan,puan),'{}') from public.hafta_puanlari where veren=ben.id and hafta=h) end,
    'ozelliklerim',(select coalesce(jsonb_object_agg(alan,jsonb_build_object('hiz',hiz,'sut',sut,'pas',pas,'dribbling',dribbling,'defans',defans,'fizik',fizik)),'{}') from public.oyuncu_ozellikleri where veren=ben.id and hafta=h),
    'kartlar',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
      select alan as oyuncu,round(avg(hiz),2) hiz,round(avg(sut),2) sut,round(avg(pas),2) pas,
        round(avg(dribbling),2) dribbling,round(avg(defans),2) defans,round(avg(fizik),2) fizik,count(*) donem
      from (select alan,hafta,avg(hiz) hiz,avg(sut) sut,avg(pas) pas,avg(dribbling) dribbling,avg(defans) defans,avg(fizik) fizik
        from public.oyuncu_ozellikleri group by alan,hafta) donemler group by alan) q),
    'kartlar_haftalik',(select coalesce(jsonb_agg(to_jsonb(q) order by hafta,oyuncu),'[]') from (
      select alan as oyuncu,hafta,round(avg(hiz),2) hiz,round(avg(sut),2) sut,round(avg(pas),2) pas,
        round(avg(dribbling),2) dribbling,round(avg(defans),2) defans,round(avg(fizik),2) fizik
      from public.oyuncu_ozellikleri group by alan,hafta) q),
    'oylar',case when not oy_gorebilir then '[]'::jsonb when h=0 then
      (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'puan',puan) order by veren,alan),'[]') from public.puanlar)
      else (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'puan',puan) order by veren,alan),'[]') from public.hafta_puanlari where hafta=h) end,
    'ozellik_oylari',case when not oy_gorebilir then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'hiz',hiz,'sut',sut,'pas',pas,'dribbling',dribbling,'defans',defans,'fizik',fizik) order by veren,alan),'[]') from public.oyuncu_ozellikleri where hafta=h) end,
    'oy_gorebilir',oy_gorebilir,
    'oy_gorunurluk',case when ben.yonetici then v_gorunurluk end,
    'oy_gorenler',case when ben.yonetici then v_gorenler end,
    'ortalamalar',(select coalesce(jsonb_agg(to_jsonb(q) order by hafta,oyuncu),'[]') from public.lig_ortalamalari() q),
    'oduller',(select coalesce(jsonb_agg(jsonb_build_object('hafta',hafta,'tur',tur,'alan',alan,'oy',oy) order by hafta,tur,oy desc,alan),'[]')
      from (select hafta,tur,alan,count(*) oy from public.hafta_odulleri group by hafta,tur,alan) q),
    'secimlerim',(select coalesce(jsonb_object_agg(tur,alan),'{}') from public.hafta_odulleri where veren=ben.id and hafta=h)
  );
end $$;

-- Eski istemciler başlangıç oylarını görür; yeni arayüz hafta_durumu kullanır.
create or replace function public.durum(p_anahtar uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.hafta_durumu(p_anahtar,0)
$$;

drop function if exists public.hafta_puan_ver(uuid,int,int,int);
create or replace function public.hafta_puan_ver(p_anahtar uuid,p_hafta int,p_alan int,p_puan numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  if p_alan=ben.id then return jsonb_build_object('hata','Kendine puan veremezsin.'); end if;
  if p_hafta is null or p_hafta<0 then return jsonb_build_object('hata','Geçersiz hafta.'); end if;
  if p_hafta=0 then
    -- Aynı kilit, başlangıcın kapanması ile geç kalan oy arasındaki yarışı önler.
    perform 1 from public.maclar order by hafta for update;
    if not ben.yonetici and exists(select 1 from public.maclar where asama<>'hazirlik') then
      return jsonb_build_object('hata','Başlangıç puanlaması kapandı. Haftalık maçları değerlendir.'); end if;
    if not exists(select 1 from public.oyuncular where id=p_alan and aktif) then
      return jsonb_build_object('hata','Bu oyuncu listede yok.'); end if;
  else
    select * into m from public.maclar where hafta=p_hafta for update;
    if m.asama is distinct from 'puanlama' then return jsonb_build_object('hata','Bu haftanın puanlaması açık değil.'); end if;
    if not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=ben.id) or
       not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=p_alan) then
      return jsonb_build_object('hata','Yalnızca bu maçta oynayanlar birbirini değerlendirebilir.'); end if;
  end if;
  if p_puan is not null and (p_puan not between 1 and 10 or mod(p_puan * 2, 1) <> 0) then
    return jsonb_build_object('hata','Puan 1 ile 10 arasında, 0,5 adımlarla olmalı.'); end if;
  if p_puan is null then
    delete from public.oyuncu_ozellikleri where hafta=p_hafta and veren=ben.id and alan=p_alan;
  end if;
  if p_hafta=0 then
    if p_puan is null then delete from public.puanlar where veren=ben.id and alan=p_alan;
    else insert into public.puanlar values(ben.id,p_alan,p_puan) on conflict(veren,alan) do update set puan=excluded.puan; end if;
  else
    if p_puan is null then delete from public.hafta_puanlari where hafta=p_hafta and veren=ben.id and alan=p_alan;
    else insert into public.hafta_puanlari values(p_hafta,ben.id,p_alan,p_puan) on conflict(hafta,veren,alan) do update set puan=excluded.puan; end if;
  end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;
create or replace function public.puan_ver(p_anahtar uuid,p_alan int,p_puan numeric)
returns jsonb language sql security definer set search_path = '' as $$
  select public.hafta_puan_ver(p_anahtar,0,p_alan,p_puan)
$$;

create or replace function public.hafta_kadro_kaydet(p_anahtar uuid,p_hafta int,p_oyuncular int[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.asama is distinct from 'hazirlik' then return jsonb_build_object('hata','Maç kadrosu yalnızca hazırlıkta değiştirilebilir.'); end if;
  if p_oyuncular is null or cardinality(p_oyuncular)>14 or
     cardinality(p_oyuncular)<>(select count(distinct x) from unnest(p_oyuncular) x) or
     exists(select 1 from unnest(p_oyuncular) x where not exists(select 1 from public.oyuncular where id=x and aktif)) then
    return jsonb_build_object('hata','En fazla 14 farklı aktif oyuncu seç.'); end if;
  delete from public.katilim where mac=m.tarih;
  insert into public.katilim(mac,oyuncu) select m.tarih,x from unnest(p_oyuncular) with ordinality as t(x,n) order by n;
  delete from public.sabit_takimlar where mac=m.tarih;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.katil(p_anahtar uuid,p_oyuncu int,p_geliyor boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  if ben.id<>p_oyuncu and not ben.yonetici then return jsonb_build_object('hata','Yalnızca kendi durumunu değiştirebilirsin.'); end if;
  select * into m from public.maclar order by hafta desc limit 1 for update;
  if m.asama<>'hazirlik' then return jsonb_build_object('hata','Bu maçın kadrosu kapandı.'); end if;
  if p_geliyor then
    if not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=p_oyuncu)
       and (select count(*) from public.katilim where mac=m.tarih)>=14 then
      return jsonb_build_object('hata','Kadro dolu. En fazla 14 oyuncu seçilebilir.'); end if;
    insert into public.katilim(mac,oyuncu) select m.tarih,id from public.oyuncular where id=p_oyuncu and aktif on conflict do nothing;
  else delete from public.katilim where mac=m.tarih and oyuncu=p_oyuncu; end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.hafta_asama_kaydet(p_anahtar uuid,p_hafta int,p_asama text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.hafta is null or p_asama is null or p_asama not in ('hazirlik','puanlama','tamamlandi') then
    return jsonb_build_object('hata','Bu aşama değişikliği yapılamaz.'); end if;
  if p_asama='puanlama' and (select count(*) from public.katilim where mac=m.tarih) not between 2 and 14 then
    return jsonb_build_object('hata','Maça katılan 2–14 oyuncuyu seç.'); end if;
  update public.maclar set asama=p_asama where hafta=p_hafta;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.hafta_ekle(p_anahtar uuid,p_tarih date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  -- Tek seferde yalnızca bir yeni hafta açılabilir.
  lock table public.maclar in share row exclusive mode;
  select * into m from public.maclar order by hafta desc limit 1;
  if m.asama='hazirlik' then return jsonb_build_object('hata','Önce mevcut haftayı hazırlıktan çıkar veya tamamla.'); end if;
  if p_tarih is null or p_tarih<=m.tarih then return jsonb_build_object('hata','Yeni maç tarihi önceki maçtan sonra olmalı.'); end if;
  insert into public.maclar(hafta,tarih) values(m.hafta+1,p_tarih);
  return public.hafta_durumu(p_anahtar,m.hafta+1);
end $$;

create or replace function public.hafta_odul_ver(p_anahtar uuid,p_hafta int,p_tur text,p_alan int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.asama is distinct from 'puanlama' then return jsonb_build_object('hata','Bu haftanın puanlaması açık değil.'); end if;
  if p_tur is null or p_tur not in ('mvp','cirkef') then return jsonb_build_object('hata','Geçersiz oylama.'); end if;
  if not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=ben.id) or
     (p_alan is not null and not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=p_alan)) then
    return jsonb_build_object('hata','Yalnızca bu maçta oynayanlar seçilebilir.'); end if;
  if p_alan=ben.id then return jsonb_build_object('hata','Kendini seçemezsin.'); end if;
  if p_alan is null then delete from public.hafta_odulleri where hafta=p_hafta and veren=ben.id and tur=p_tur;
  else insert into public.hafta_odulleri values(p_hafta,ben.id,p_tur,p_alan)
    on conflict(hafta,veren,tur) do update set alan=excluded.alan; end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

-- Silme = geniş kadrodan çıkarma. Eski maçlar, isim bağı ve puanlar korunur.
create or replace function public.oyuncu_kaydet(p_anahtar uuid,p_oyuncu int,p_ad text,p_aktif boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); y text := btrim(coalesce(p_ad,''));
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if length(y) not between 2 and 24 or p_aktif is null then return jsonb_build_object('hata','Ad 2 ile 24 harf arasında olmalı.'); end if;
  if exists(select 1 from public.oyuncular where lower(ad)=lower(y) and id is distinct from p_oyuncu and (aktif or p_oyuncu is not null)) then
    return jsonb_build_object('hata','Bu adda bir oyuncu zaten var.'); end if;
  if p_oyuncu=ben.id and not p_aktif then return jsonb_build_object('hata','Kendini listeden çıkaramazsın.'); end if;
  if p_oyuncu is null then
    insert into public.oyuncular(ad,liste_sirasi) values(y,(select coalesce(max(liste_sirasi),0)+1 from public.oyuncular))
      on conflict(ad) do update set aktif=true;
  else
    -- Hazırlıktaki maç satırlarını da aynı sırayla kilitle.
    perform 1 from public.maclar where asama='hazirlik' order by hafta for update;
    update public.oyuncular set ad=y,aktif=p_aktif where id=p_oyuncu;
    if not found then return jsonb_build_object('hata','Bu oyuncu listede yok.'); end if;
    if not p_aktif then
      delete from public.oturumlar where oyuncu=p_oyuncu;
      delete from public.sabit_takimlar s using public.maclar m, public.katilim k
        where s.mac=m.tarih and k.mac=m.tarih and m.asama='hazirlik' and k.oyuncu=p_oyuncu;
      delete from public.katilim k using public.maclar m where k.mac=m.tarih and m.asama='hazirlik' and k.oyuncu=p_oyuncu;
    end if;
  end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.hafta_denge_kaydet(p_anahtar uuid,p_hafta int,p_mod text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_mod is null or p_mod not in ('genel','onceki') then return jsonb_build_object('hata','Geçersiz denge modu.'); end if;
  update public.maclar set denge_modu=p_mod where hafta=p_hafta;
  if not found then return jsonb_build_object('hata','Bu hafta bulunamadı.'); end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.hafta_takim_kaydet(p_anahtar uuid,p_hafta int,p_takimlar jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
  m public.maclar;
  ids int[];
  kadro int[];
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.hafta is null then return jsonb_build_object('hata','Bu hafta bulunamadı.'); end if;
  if p_takimlar is null then
    delete from public.sabit_takimlar where mac=m.tarih;
  else
    if jsonb_typeof(p_takimlar) is distinct from 'object'
       or jsonb_typeof(p_takimlar->'a') is distinct from 'array'
       or jsonb_typeof(p_takimlar->'b') is distinct from 'array' then
      return jsonb_build_object('hata','İki takımın oyuncu listesi gerekli.');
    end if;
    if jsonb_array_length(p_takimlar->'a')=0 or jsonb_array_length(p_takimlar->'b')=0
       or abs(jsonb_array_length(p_takimlar->'a') - jsonb_array_length(p_takimlar->'b'))>1 then
      return jsonb_build_object('hata','Takımların kişi sayıları dengeli olmalı.');
    end if;
    if exists (select 1 from jsonb_array_elements((p_takimlar->'a') || (p_takimlar->'b')) x
               where jsonb_typeof(x) is distinct from 'number') then
      return jsonb_build_object('hata','Takımlarda geçersiz oyuncu var.');
    end if;
    begin
      select array_agg(x::int order by x::int) into ids
      from jsonb_array_elements_text((p_takimlar->'a') || (p_takimlar->'b')) x;
    exception when invalid_text_representation or numeric_value_out_of_range then
      return jsonb_build_object('hata','Takımlarda geçersiz oyuncu var.');
    end;
    select array_agg(oyuncu order by oyuncu) into kadro from (
      select k.oyuncu from public.katilim k where k.mac=m.tarih order by k.sira limit 14
    ) ilk;
    if ids is distinct from kadro then
      return jsonb_build_object('hata','Kadro değişti. Sayfayı yenileyip takımları yeniden kaydet.');
    end if;
    insert into public.sabit_takimlar values (m.tarih, p_takimlar)
    on conflict (mac) do update set takimlar = excluded.takimlar;
  end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.hafta_oy_sil(p_anahtar uuid,p_hafta int,p_veren int,p_alan int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_hafta is null or p_hafta<0 then return jsonb_build_object('hata','Geçersiz hafta.'); end if;
  delete from public.oyuncu_ozellikleri where hafta=p_hafta and veren=p_veren and alan=p_alan;
  if p_hafta=0 then
    delete from public.puanlar where veren=p_veren and alan=p_alan;
  else
    delete from public.hafta_puanlari where hafta=p_hafta and veren=p_veren and alan=p_alan;
  end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.veritabani_sifirla(p_anahtar uuid,p_kapsam text,p_hafta int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_kapsam='donem' then
    if p_hafta is null or p_hafta<0 then return jsonb_build_object('hata','Geçersiz hafta.'); end if;
    delete from public.oyuncu_ozellikleri where hafta=p_hafta;
    if p_hafta=0 then
      delete from public.puanlar where true;
    else
      delete from public.hafta_puanlari where hafta=p_hafta;
      delete from public.hafta_odulleri where hafta=p_hafta;
    end if;
    return public.hafta_durumu(p_anahtar,p_hafta);
  elsif p_kapsam='tumu' then
    delete from public.oyuncu_ozellikleri where true;
    delete from public.hafta_odulleri where true;
    delete from public.hafta_puanlari where true;
    delete from public.puanlar where true;
    delete from public.sabit_takimlar where true;
    delete from public.katilim where true;
    delete from public.maclar where true;
    insert into public.maclar(hafta,tarih) values(1,public.mac_tarihi(now()));
    return public.hafta_durumu(p_anahtar,1);
  end if;
  return jsonb_build_object('hata','Geçersiz sıfırlama kapsamı.');
end $$;

create or replace function public.hafta_tarih_kaydet(p_anahtar uuid,p_hafta int,p_tarih date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_tarih is null then return jsonb_build_object('hata','Geçerli bir tarih seç.'); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.hafta is null then return jsonb_build_object('hata','Bu hafta bulunamadı.'); end if;
  if exists(select 1 from public.maclar where tarih=p_tarih and hafta<>p_hafta) then
    return jsonb_build_object('hata','Bu tarihte başka bir hafta zaten var.'); end if;
  if m.tarih<>p_tarih then
    update public.maclar set tarih=p_tarih where hafta=p_hafta;
    update public.katilim set mac=p_tarih where mac=m.tarih;
    update public.sabit_takimlar set mac=p_tarih where mac=m.tarih;
  end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;

create or replace function public.yonetici_kaydet(p_anahtar uuid,p_oyuncu int,p_yonetici boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_yonetici is null then return jsonb_build_object('hata','Geçersiz istek.'); end if;
  if not p_yonetici and (select count(*) from public.oyuncular where yonetici and aktif and id<>p_oyuncu)=0 then
    return jsonb_build_object('hata','En az bir aktif yönetici kalmalı.'); end if;
  update public.oyuncular set yonetici=p_yonetici where id=p_oyuncu and aktif;
  if not found then return jsonb_build_object('hata','Bu oyuncu listede yok.'); end if;
  return public.durum(p_anahtar);
end $$;

create or replace function public.oy_gorunurluk_kaydet(p_anahtar uuid,p_mod text,p_gorenler int[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar);
begin
  if ben.id is null or not ben.yonetici then return jsonb_build_object('hata','Bunu yalnızca yönetici yapabilir.'); end if;
  if p_mod is null or p_mod not in ('herkes','yonetici','secili') then
    return jsonb_build_object('hata','Geçersiz görünürlük ayarı.'); end if;
  insert into public.ayarlar values('oy_gorunurluk', to_jsonb(p_mod))
    on conflict(ad) do update set deger=excluded.deger;
  insert into public.ayarlar values('oy_gorenler', coalesce(to_jsonb(p_gorenler), '[]'::jsonb))
    on conflict(ad) do update set deger=excluded.deger;
  return public.hafta_durumu(p_anahtar,null);
end $$;

revoke execute on function public.hafta_durumu(uuid,int),public.hafta_puan_ver(uuid,int,int,numeric),
  public.hafta_kadro_kaydet(uuid,int,int[]),public.hafta_asama_kaydet(uuid,int,text),
  public.hafta_ekle(uuid,date),public.hafta_odul_ver(uuid,int,text,int),
  public.hafta_denge_kaydet(uuid,int,text),public.hafta_takim_kaydet(uuid,int,jsonb),
  public.hafta_oy_sil(uuid,int,int,int),public.veritabani_sifirla(uuid,text,int),
  public.hafta_tarih_kaydet(uuid,int,date),public.yonetici_kaydet(uuid,int,boolean),
  public.oy_gorunurluk_kaydet(uuid,text,int[]) from public,anon,authenticated;
grant execute on function public.hafta_durumu(uuid,int),public.hafta_puan_ver(uuid,int,int,numeric),
  public.hafta_kadro_kaydet(uuid,int,int[]),public.hafta_asama_kaydet(uuid,int,text),
  public.hafta_ekle(uuid,date),public.hafta_odul_ver(uuid,int,text,int),
  public.hafta_denge_kaydet(uuid,int,text),public.hafta_takim_kaydet(uuid,int,jsonb),
  public.hafta_oy_sil(uuid,int,int,int),public.veritabani_sifirla(uuid,text,int),
  public.hafta_tarih_kaydet(uuid,int,date),public.yonetici_kaydet(uuid,int,boolean),
  public.oy_gorunurluk_kaydet(uuid,text,int[]) to anon;

create or replace function public.hafta_kendi_katilim(p_anahtar uuid,p_hafta int,p_geliyor boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); m public.maclar;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  select * into m from public.maclar where hafta=p_hafta for update;
  if m.asama is distinct from 'hazirlik' then return jsonb_build_object('hata','Bu maçın kadrosu kapandı.'); end if;
  if p_geliyor then
    if not exists(select 1 from public.katilim where mac=m.tarih and oyuncu=ben.id) and
      (select count(*) from public.katilim where mac=m.tarih)>=14 then
      return jsonb_build_object('hata','Kadro dolu. En fazla 14 oyuncu seçilebilir.'); end if;
    insert into public.katilim(mac,oyuncu) values(m.tarih,ben.id) on conflict do nothing;
  else delete from public.katilim where mac=m.tarih and oyuncu=ben.id; end if;
  if found then delete from public.sabit_takimlar where mac=m.tarih; end if;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;
revoke execute on function public.hafta_kendi_katilim(uuid,int,boolean) from public,anon,authenticated;
grant execute on function public.hafta_kendi_katilim(uuid,int,boolean) to anon;

-- Altı özellik ve onlardan türetilen genel oy atomik olarak kaydedilir.
create or replace function public.oyuncu_ozellik_ver(p_anahtar uuid,p_hafta int,p_alan int,p_ozellikler jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); sonuc jsonb; v numeric[]; genel numeric;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  if jsonb_typeof(p_ozellikler) is distinct from 'object' or
     (select count(*) from jsonb_object_keys(p_ozellikler))<>6 or
     not p_ozellikler ?& array['hiz','sut','pas','dribbling','defans','fizik'] then
    return jsonb_build_object('hata','Altı özelliği de puanla.'); end if;
  if exists(select 1 from jsonb_each(p_ozellikler) e where jsonb_typeof(e.value)<>'number') then
    return jsonb_build_object('hata','Özellik puanları sayı olmalı.'); end if;
  v:=array[(p_ozellikler->>'hiz')::numeric,(p_ozellikler->>'sut')::numeric,(p_ozellikler->>'pas')::numeric,
    (p_ozellikler->>'dribbling')::numeric,(p_ozellikler->>'defans')::numeric,(p_ozellikler->>'fizik')::numeric];
  if exists(select 1 from unnest(v) x where x not between 1 and 10 or mod(x*2,1)<>0) then
    return jsonb_build_object('hata','Puanlar 1 ile 10 arasında, 0,5 adımlarla olmalı.'); end if;
  select round(avg(x)*2)/2 into genel from unnest(v) x;
  -- Bu fonksiyon maç, katılım, kendi kendine oy ve kapanış kurallarını da uygular.
  sonuc:=public.hafta_puan_ver(p_anahtar,p_hafta,p_alan,genel);
  if sonuc ? 'hata' then return sonuc; end if;
  insert into public.oyuncu_ozellikleri values(p_hafta,ben.id,p_alan,v[1],v[2],v[3],v[4],v[5],v[6])
    on conflict(hafta,veren,alan) do update set hiz=excluded.hiz,sut=excluded.sut,pas=excluded.pas,
      dribbling=excluded.dribbling,defans=excluded.defans,fizik=excluded.fizik;
  return public.hafta_durumu(p_anahtar,p_hafta);
end $$;
revoke execute on function public.oyuncu_ozellik_ver(uuid,int,int,jsonb) from public,anon,authenticated;
grant execute on function public.oyuncu_ozellik_ver(uuid,int,int,jsonb) to anon;

-- Lig yarışı hesap, maç katılımı ve geçmiş puanlardan bağımsız yönetilir.
create or replace function public.lig_yarisi_kaydet(p_anahtar uuid,p_oyuncu int,p_ligde boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ben public.oyuncular := public.oturum_oyuncusu(p_anahtar); haric jsonb;
begin
  if ben.id is null then return jsonb_build_object('hata','Yeniden giriş yap.','giris',true); end if;
  if not ben.yonetici then return jsonb_build_object('hata','Lig yarışını yalnızca yönetici düzenleyebilir.'); end if;
  if p_ligde is null or p_oyuncu is null or not exists(select 1 from public.oyuncular where id=p_oyuncu) then
    return jsonb_build_object('hata','Geçerli bir oyuncu ve lig durumu seç.'); end if;
  insert into public.ayarlar(ad,deger) values('lig_haric','[]'::jsonb) on conflict(ad) do nothing;
  select deger into haric from public.ayarlar where ad='lig_haric' for update;
  if p_ligde then
    select coalesce(jsonb_agg(x),'[]'::jsonb) into haric from jsonb_array_elements(haric) x where x<>to_jsonb(p_oyuncu);
  elsif not haric @> jsonb_build_array(p_oyuncu) then
    haric:=haric||jsonb_build_array(p_oyuncu);
  end if;
  update public.ayarlar set deger=haric where ad='lig_haric';
  return public.hafta_durumu(p_anahtar,null);
end $$;
revoke execute on function public.lig_yarisi_kaydet(uuid,int,boolean) from public,anon,authenticated;
grant execute on function public.lig_yarisi_kaydet(uuid,int,boolean) to anon;
