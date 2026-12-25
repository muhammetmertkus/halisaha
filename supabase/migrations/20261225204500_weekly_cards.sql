-- v0.21: Oyuncu kartlarının hafta bazında (maç maç) özelliklerini döndürmek için hafta_durumu güncellemesi.
-- Bu dosya mevcut Supabase veritabanında SQL düzenleyicisinden bir kez çalıştırılır; veriler korunur.
do $$
declare
  v_def text;
  v_hedef text := $hedef$'oylar',case when not oy_gorebilir$hedef$;
  v_ek text := $ek$'kartlar_haftalik',(select coalesce(jsonb_agg(to_jsonb(q) order by hafta,oyuncu),'[]') from (
      select alan as oyuncu,hafta,round(avg(hiz),2) hiz,round(avg(sut),2) sut,round(avg(pas),2) pas,
        round(avg(dribbling),2) dribbling,round(avg(defans),2) defans,round(avg(fizik),2) fizik
      from public.oyuncu_ozellikleri group by alan,hafta) q),
    'oylar',case when not oy_gorebilir$ek$;
begin
  select pg_get_functiondef('public.hafta_durumu(uuid,int)'::regprocedure) into v_def;
  if v_def is null then
    raise exception 'hafta_durumu fonksiyonu bulunamadi';
  end if;
  if position('kartlar_haftalik' in v_def) = 0 then
    if position(v_hedef in v_def) = 0 then
      raise exception 'hafta_durumu icinde beklenen bolum bulunamadi; guncel kurulum.sql fonksiyonunu kullan';
    end if;
    v_def := replace(v_def, v_hedef, v_ek);
    execute v_def;
  end if;
end $$;
