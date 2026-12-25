-- v0.18: mevcut hesaplar, PINler, puanlar ve fotoğraflar korunur.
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
