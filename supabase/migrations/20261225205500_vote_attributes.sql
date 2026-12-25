-- v0.21.1: Oylar ekranında kim kime kart özelliklerinde (HIZ, ŞUT, PAS, DRİ, DEF, FİZ) kaç puan verdi bilgisi.
-- Bu dosya mevcut Supabase veritabanında SQL düzenleyicisinden bir kez çalıştırılır; veriler korunur.
do $$
declare
  v_def text;
  v_hedef text := $hedef$'oy_gorebilir',oy_gorebilir$hedef$;
  v_ek text := $ek$'ozellik_oylari',case when not oy_gorebilir then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object('veren',veren,'alan',alan,'hiz',hiz,'sut',sut,'pas',pas,'dribbling',dribbling,'defans',defans,'fizik',fizik) order by veren,alan),'[]') from public.oyuncu_ozellikleri where hafta=h) end,
    'oy_gorebilir',oy_gorebilir$ek$;
begin
  select pg_get_functiondef('public.hafta_durumu(uuid,int)'::regprocedure) into v_def;
  if v_def is null then
    raise exception 'hafta_durumu fonksiyonu bulunamadi';
  end if;
  if position('ozellik_oylari' in v_def) = 0 then
    if position(v_hedef in v_def) = 0 then
      raise exception 'hafta_durumu icinde beklenen bolum bulunamadi; guncel kurulum.sql fonksiyonunu kullan';
    end if;
    v_def := replace(v_def, v_hedef, v_ek);
    execute v_def;
  end if;
end $$;
