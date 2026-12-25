-- v0.16 → v0.17. Mevcut oyuncular, PINler, oturumlar ve puanlar korunur.
begin;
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
    'oylar',case when not oy_gorebilir then '[]'::jsonb when h=0 then
      (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'puan',puan) order by veren,alan),'[]') from public.puanlar)
      else (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'puan',puan) order by veren,alan),'[]') from public.hafta_puanlari where hafta=h) end,
    'oy_gorebilir',oy_gorebilir,
    'oy_gorunurluk',case when ben.yonetici then v_gorunurluk end,
    'oy_gorenler',case when ben.yonetici then v_gorenler end,
    'ortalamalar',(select coalesce(jsonb_agg(to_jsonb(q) order by hafta,oyuncu),'[]') from public.lig_ortalamalari() q),
    'oduller',(select coalesce(jsonb_agg(jsonb_build_object('hafta',hafta,'tur',tur,'alan',alan,'oy',oy) order by hafta,tur,oy desc,alan),'[]')
      from (select hafta,tur,alan,count(*) oy from public.hafta_odulleri group by hafta,tur,alan) q),
    'secimlerim',(select coalesce(jsonb_object_agg(tur,alan),'{}') from public.hafta_odulleri where veren=ben.id and hafta=h)
  );
end $$;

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
  delete from public.oyuncu_ozellikleri where hafta=p_hafta and veren=ben.id and alan=p_alan;
  if p_hafta=0 then
    if p_puan is null then delete from public.puanlar where veren=ben.id and alan=p_alan;
    else insert into public.puanlar values(ben.id,p_alan,p_puan) on conflict(veren,alan) do update set puan=excluded.puan; end if;
  else
    if p_puan is null then delete from public.hafta_puanlari where hafta=p_hafta and veren=ben.id and alan=p_alan;
    else insert into public.hafta_puanlari values(p_hafta,ben.id,p_alan,p_puan) on conflict(hafta,veren,alan) do update set puan=excluded.puan; end if;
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
commit;
