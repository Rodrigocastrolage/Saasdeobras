-- O Supabase dá aos papéis da API pública (anon, authenticated, service_role) acesso a toda tabela nova do schema public.
-- O sistema só fala com o banco pelo servidor. O RLS já esconde as linhas; aqui sai também a permissão.
-- Fora do Supabase esses papéis não existem e nada acontece.
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('revoke all on all functions in schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on sequences from %I', r);
      execute format('alter default privileges in schema public revoke all on functions from %I', r);
    end if;
  end loop;
end $$;
