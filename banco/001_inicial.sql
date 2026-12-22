-- Isolamento entre empresas em duas camadas:
--  1. toda tabela de negócio tem empresa_id e RLS; o app consulta com o papel obra_app,
--     que só enxerga linhas da empresa gravada em app.empresa_id;
--  2. chaves estrangeiras compostas impedem ligar registro de uma empresa a obra de outra.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'obra_app') then
    create role obra_app nologin;
  end if;
end $$;
grant obra_app to current_user;
grant usage on schema public to obra_app;

create function app_empresa() returns uuid language sql stable
  as $$ select nullif(current_setting('app.empresa_id', true), '')::uuid $$;
create function app_usuario() returns uuid language sql stable
  as $$ select nullif(current_setting('app.usuario_id', true), '')::uuid $$;

-- ---------- Contas (só o servidor acessa; obra_app não lê senha nem sessão) ----------
create table empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  criado_em timestamptz not null default now()
);

create table usuarios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas on delete cascade,
  nome text not null,
  email text not null unique check (email = lower(email)),
  senha_hash text not null,
  papel text not null check (papel in ('admin', 'engenheiro', 'campo')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (id, empresa_id)
);

create table sessoes (
  token_hash text primary key,
  usuario_id uuid not null references usuarios on delete cascade,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null
);
create index on sessoes (usuario_id);

create table convites (
  token_hash text primary key,
  empresa_id uuid not null references empresas on delete cascade,
  email text not null check (email = lower(email)),
  papel text not null check (papel in ('admin', 'engenheiro', 'campo')),
  -- preenchido = link de redefinição de senha desse usuário
  usuario_id uuid references usuarios on delete cascade,
  criado_por uuid references usuarios on delete cascade,
  expira_em timestamptz not null,
  usado_em timestamptz
);

create table limites (
  chave text primary key,
  inicio timestamptz not null default now(),
  contagem int not null default 0
);

create table auditoria (
  id bigint generated always as identity primary key,
  empresa_id uuid references empresas on delete cascade,
  usuario_id uuid,
  acao text not null,
  detalhe text,
  criado_em timestamptz not null default now()
);
create index on auditoria (empresa_id, id desc);

-- ---------- Obras ----------
create table obras (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa() references empresas on delete cascade,
  nome text not null,
  endereco text not null default '',
  tipo text not null default 'residencial',
  area_m2 numeric(12,2) check (area_m2 > 0),
  inicio date not null,
  fim_previsto date not null,
  orcamento_centavos bigint not null check (orcamento_centavos >= 0),
  situacao text not null default 'andamento' check (situacao in ('andamento', 'pausada', 'concluida')),
  criado_em timestamptz not null default now(),
  unique (id, empresa_id),
  check (fim_previsto > inicio)
);

create table etapas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  nome text not null,
  ordem int not null default 0,
  peso numeric(8,2) not null check (peso > 0),
  inicio_previsto date not null,
  fim_previsto date not null,
  progresso numeric(5,2) not null default 0 check (progresso between 0 and 100),
  unique (id, obra_id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade,
  check (fim_previsto >= inicio_previsto)
);
create index on etapas (obra_id, ordem);

create table progresso_diario (
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  data date not null,
  progresso numeric(5,2) not null,
  -- o cronograma mudou (etapa, peso, correção): o ritmo só pode ser medido deste dia em diante
  base boolean not null default false,
  primary key (obra_id, data),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);

create table materiais (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  etapa_id uuid,
  nome text not null,
  unidade text not null,
  qtd_prevista numeric(14,3) not null default 0 check (qtd_prevista >= 0),
  preco_previsto_centavos bigint not null default 0 check (preco_previsto_centavos >= 0),
  criado_em timestamptz not null default now(),
  unique (id, obra_id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade,
  foreign key (etapa_id, obra_id, empresa_id) references etapas (id, obra_id, empresa_id) on delete set null (etapa_id)
);
create index on materiais (obra_id);

create table movimentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  material_id uuid not null,
  tipo text not null check (tipo in ('compra', 'consumo', 'perda')),
  quantidade numeric(14,3) not null check (quantidade > 0),
  total_centavos bigint check (total_centavos >= 0),
  fornecedor text not null default '',
  data date not null,
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  foreign key (material_id, obra_id, empresa_id) references materiais (id, obra_id, empresa_id) on delete cascade,
  check ((tipo = 'compra') = (total_centavos is not null))
);
create index on movimentos (obra_id, data desc);
create index on movimentos (material_id);

create table lancamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  tipo text not null check (tipo in ('aporte', 'gasto')),
  categoria text not null,
  descricao text not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  data date not null,
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on lancamentos (obra_id, data desc);

create table diarios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  data date not null,
  clima_manha text not null check (clima_manha in ('sol', 'nublado', 'chuva')),
  clima_tarde text not null check (clima_tarde in ('sol', 'nublado', 'chuva')),
  praticavel boolean not null default true,
  equipe int not null default 0 check (equipe between 0 and 5000),
  atividades text not null,
  ocorrencias text not null default '',
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  unique (obra_id, data),
  unique (id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);

create table fotos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  diario_id uuid not null,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  dados bytea not null check (octet_length(dados) <= 3145728),
  criado_em timestamptz not null default now(),
  foreign key (diario_id, empresa_id) references diarios (id, empresa_id) on delete cascade
);
create index on fotos (diario_id);

-- ---------- Assistente ----------
create table conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  usuario_id uuid not null default app_usuario(),
  obra_id uuid,
  titulo text not null,
  financeiro boolean not null, -- pode conter valores: some para quem perde o acesso ao dinheiro
  criado_em timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (usuario_id, empresa_id) references usuarios (id, empresa_id) on delete cascade,
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete set null (obra_id)
);
create table mensagens (
  id bigint generated always as identity primary key,
  empresa_id uuid not null default app_empresa(),
  conversa_id uuid not null,
  papel text not null check (papel in ('user', 'assistant')),
  conteudo text not null,
  criado_em timestamptz not null default now(),
  foreign key (conversa_id, empresa_id) references conversas (id, empresa_id) on delete cascade
);
create index on mensagens (conversa_id, id);
create table uso_ia (
  empresa_id uuid not null references empresas on delete cascade,
  dia date not null,
  perguntas int not null default 0,
  tokens_entrada bigint not null default 0,
  tokens_saida bigint not null default 0,
  primary key (empresa_id, dia)
);

-- ---------- Regras de acesso ----------
do $$ declare t text; begin
  foreach t in array array['obras','etapas','progresso_diario','materiais','movimentos','lancamentos','diarios','fotos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy empresa on %I to obra_app using (empresa_id = app_empresa()) with check (empresa_id = app_empresa())', t);
    execute format('grant select, insert, update, delete on %I to obra_app', t);
  end loop;
  -- Sem política = ninguém além do dono do banco lê (vale também para a API pública do Supabase).
  foreach t in array array['empresas','usuarios','sessoes','convites','limites','auditoria','uso_ia','conversas','mensagens'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Conversa com a IA é particular de cada pessoa.
create policy minha on conversas to obra_app
  using (empresa_id = app_empresa() and usuario_id = app_usuario())
  with check (empresa_id = app_empresa() and usuario_id = app_usuario());
create policy minha on mensagens to obra_app
  using (empresa_id = app_empresa() and exists (select 1 from conversas c where c.id = conversa_id))
  with check (empresa_id = app_empresa() and exists (select 1 from conversas c where c.id = conversa_id));
grant select, insert, delete on conversas, mensagens to obra_app;
grant update (financeiro) on conversas to obra_app;

-- Equipe: dados básicos dos colegas, nunca senha_hash.
create policy colegas on usuarios for select to obra_app using (empresa_id = app_empresa());
grant select (id, empresa_id, nome, email, papel, ativo) on usuarios to obra_app;
