// kurulum.sql'i gerçek Postgres üzerinde (PGlite) çalıştırır ve
// Supabase'in kullandığı rollerle fonksiyon çağırır. Yalnızca deneme içindir.
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export async function veritabaniAc(dataDir) {
  const db = new PGlite({ dataDir, extensions: { pgcrypto } });
  // Supabase'in varsayılanları: roller hazır, yeni nesneler anon'a açık.
  await db.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    end $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  const sql = await readFile(new URL('../kurulum.sql', import.meta.url), 'utf8');
  await db.exec(sql);

  // PostgREST gibi: anon rolüyle, adlandırılmış parametrelerle.
  let sira = Promise.resolve();
  const cagir = (ad, p = {}) => (sira = sira.catch(() => {}).then(async () => {
    if (!/^[a-z_]+$/.test(ad)) throw new Error('geçersiz ad');
    const k = Object.keys(p).filter((x) => /^[a-z_]+$/.test(x));
    await db.exec('set role anon');
    try {
      const { rows } = await db.query(
        `select public.${ad}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as s`,
        k.map((x) => p[x]));
      return rows[0].s;
    } finally { await db.exec('reset role'); }
  }));
  return { db, cagir, sql };
}
