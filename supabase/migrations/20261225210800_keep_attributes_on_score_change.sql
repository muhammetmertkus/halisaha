-- v0.21.2: Genel puan değiştirildiğinde HIZ/ŞUT/PAS/DRİ/DEF/FİZ özelliklerinin silinmemesi.
-- Özellikler yalnızca genel puan tamamen kaldırıldığında (p_puan is null) silinir.
-- Bu dosya mevcut Supabase veritabanında SQL düzenleyicisinden bir kez çalıştırılır; veriler korunur.
do $$
declare
  v_def text;
  v_eski text := 'delete from public.oyuncu_ozellikleri where hafta=p_hafta and veren=ben.id and alan=p_alan;';
  v_yeni text := 'if p_puan is null then delete from public.oyuncu_ozellikleri where hafta=p_hafta and veren=ben.id and alan=p_alan; end if;';
begin
  select pg_get_functiondef('public.hafta_puan_ver(uuid,int,int,numeric)'::regprocedure) into v_def;
  if v_def is null then
    raise exception 'hafta_puan_ver fonksiyonu bulunamadi';
  end if;
  if position('if p_puan is null then delete from public.oyuncu_ozellikleri' in v_def) = 0
     and position('if p_puan is null then' in v_def) = 0 then
    if position(v_eski in v_def) = 0 then
      raise exception 'hafta_puan_ver icinde beklenen satir bulunamadi; guncel kurulum.sql fonksiyonunu kullan';
    end if;
    v_def := replace(v_def, v_eski, v_yeni);
    execute v_def;
  elsif position(v_eski in v_def) > 0 and position('if p_puan is null then delete from public.oyuncu_ozellikleri' in v_def) = 0 then
    v_def := replace(v_def, v_eski, v_yeni);
    execute v_def;
  end if;
end $$;
