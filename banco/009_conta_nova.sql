-- Conta criada por qualquer pessoa pelo site nasce com limites (lib/conta-nova.ts), para um estranho não encher o banco nem gastar a IA.
-- Liberar uma empresa: update empresas set conta_nova = false where id = '...'. As que já existem não mudam.
alter table empresas add column conta_nova boolean not null default false;

-- O perfil da aplicação não lê `empresas` nem as fotos dos outros: estas funções respondem só o número que ele precisa.
create function app_conta_nova() returns boolean language sql stable security definer set search_path = pg_catalog, public, pg_temp
  as $$ select coalesce((select conta_nova from empresas where id = app_empresa()), true) $$;

-- Bytes de fotos desta empresa e de todas as contas novas juntas. A trava faz os envios delas esperarem a vez: juntos, passariam do teto.
create function app_fotos_contas_novas(out minhas bigint, out todas bigint) language plpgsql security definer set search_path = pg_catalog, public, pg_temp
  as $$ begin
    perform pg_advisory_xact_lock(7300901);
    select coalesce(sum(octet_length(f.dados)) filter (where f.empresa_id = app_empresa()), 0), coalesce(sum(octet_length(f.dados)), 0)
      into minhas, todas from fotos f join empresas e on e.id = f.empresa_id where e.conta_nova;
  end $$;

revoke all on function app_conta_nova(), app_fotos_contas_novas() from public;
grant execute on function app_conta_nova(), app_fotos_contas_novas() to obra_app;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function app_conta_nova(), app_fotos_contas_novas() from %I', r); end if;
  end loop;
end $$;
