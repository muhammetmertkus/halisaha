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
  puan        smallint not null check (puan between 1 and 10),
  primary key (veren, alan),
  check (veren <> alan)
);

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
create or replace function public.puan_ver(p_anahtar uuid, p_alan int, p_puan int)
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
  elsif p_puan between 1 and 10 then
    insert into public.puanlar values (ben.id, p_alan, p_puan)
    on conflict (veren, alan) do update set puan = excluded.puan;
  else
    return jsonb_build_object('hata', 'Puan 1 ile 10 arasında olmalı.');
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
  if exists (select 1 from public.oyuncular where id = p_oyuncu and yonetici) then
    return jsonb_build_object('hata', 'Yönetici PIN''i siteden değiştirilemez.');
  end if;
  update public.oyuncular
     set pin = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), hatali = 0, kilit = null
   where id = p_oyuncu and aktif;
  if not found then return jsonb_build_object('hata', 'Bu oyuncu listede yok.'); end if;
  delete from public.oturumlar where oyuncu = p_oyuncu;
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
  public.puan_ver(uuid, int, int), public.mevki_kaydet(uuid, int, text, text[]),
  public.katil(uuid, int, boolean), public.oyuncu_kaydet(uuid, int, text, boolean),
  public.pin_sifirla(uuid, int), public.pin_kaydet(uuid, int, text), public.takim_sabitle(uuid, jsonb)
  from public, anon, authenticated;

grant usage on schema public to anon;
grant execute on function
  public.durum(uuid), public.giris(int, text), public.cikis(uuid),
  public.puan_ver(uuid, int, int), public.mevki_kaydet(uuid, int, text, text[]),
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
