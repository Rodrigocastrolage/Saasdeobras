-- Chave que as tabelas novas usam para nunca apontar para registro de outra obra ou empresa.
alter table lancamentos add unique (id, obra_id, empresa_id);
alter table movimentos add unique (id, obra_id, empresa_id);

-- ---------- Contas a pagar e a receber ----------
-- Conta aberta não é gasto. Ao quitar nasce um lançamento em Dinheiro; `ja_lancado` = boleto de compra que já soma como material.
create table contas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  tipo text not null check (tipo in ('pagar', 'receber')),
  descricao text not null,
  pessoa text not null default '',
  categoria text not null default 'outros',
  valor_centavos bigint not null check (valor_centavos > 0),
  vencimento date not null,
  grupo uuid not null, -- parcelas criadas juntas
  parcela int not null default 1 check (parcela >= 1),
  parcelas int not null default 1 check (parcelas between 1 and 120),
  ja_lancado boolean not null default false,
  pago_em date,
  lancamento_id uuid,
  movimento_id uuid,
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade,
  foreign key (lancamento_id, obra_id, empresa_id) references lancamentos (id, obra_id, empresa_id) on delete set null (lancamento_id),
  foreign key (movimento_id, obra_id, empresa_id) references movimentos (id, obra_id, empresa_id) on delete cascade,
  check (not ja_lancado or tipo = 'pagar')
);
create index on contas (obra_id, vencimento) where pago_em is null;
create index on contas (obra_id, pago_em);
create index on contas (lancamento_id);
create index on contas (movimento_id);

-- ---------- Mão de obra ----------
create table trabalhadores (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  nome text not null,
  funcao text not null default '',
  diaria_centavos bigint not null check (diaria_centavos >= 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (id, obra_id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on trabalhadores (obra_id);

create table presencas (
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  trabalhador_id uuid not null,
  data date not null,
  dias numeric(2,1) not null check (dias in (0.5, 1)),
  diaria_centavos bigint not null check (diaria_centavos >= 0), -- a do dia: aumento não muda o que já foi trabalhado
  lancamento_id uuid, -- preenchido = paga
  autor_id uuid default app_usuario(),
  primary key (trabalhador_id, data),
  foreign key (trabalhador_id, obra_id, empresa_id) references trabalhadores (id, obra_id, empresa_id) on delete cascade,
  foreign key (lancamento_id, obra_id, empresa_id) references lancamentos (id, obra_id, empresa_id) on delete set null (lancamento_id)
);
create index on presencas (obra_id, data);
create index on presencas (lancamento_id);

create table empreitas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  nome text not null,
  servico text not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  criado_em timestamptz not null default now(),
  unique (id, obra_id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on empreitas (obra_id);
alter table lancamentos add column empreita_id uuid,
  add foreign key (empreita_id, obra_id, empresa_id) references empreitas (id, obra_id, empresa_id) on delete set null (empreita_id);
create index on lancamentos (empreita_id) where empreita_id is not null;

-- ---------- Cotações ----------
create table cotacoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  titulo text not null,
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  unique (id, obra_id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on cotacoes (obra_id, criado_em desc);

create table cotacao_itens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  cotacao_id uuid not null,
  material_id uuid not null,
  quantidade numeric(14,3) not null check (quantidade > 0),
  movimento_id uuid, -- preenchido = comprado
  unique (cotacao_id, material_id),
  unique (id, cotacao_id, empresa_id),
  foreign key (cotacao_id, obra_id, empresa_id) references cotacoes (id, obra_id, empresa_id) on delete cascade,
  foreign key (material_id, obra_id, empresa_id) references materiais (id, obra_id, empresa_id) on delete cascade,
  foreign key (movimento_id, obra_id, empresa_id) references movimentos (id, obra_id, empresa_id) on delete set null (movimento_id)
);
create index on cotacao_itens (material_id);
create index on cotacao_itens (movimento_id);

create table propostas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  cotacao_id uuid not null,
  fornecedor text not null,
  frete_centavos bigint not null default 0 check (frete_centavos >= 0),
  condicao text not null default '',
  criado_em timestamptz not null default now(),
  unique (id, cotacao_id, empresa_id),
  foreign key (cotacao_id, obra_id, empresa_id) references cotacoes (id, obra_id, empresa_id) on delete cascade
);
create index on propostas (cotacao_id);

create table proposta_precos (
  empresa_id uuid not null default app_empresa(),
  cotacao_id uuid not null,
  proposta_id uuid not null,
  item_id uuid not null,
  total_centavos bigint not null check (total_centavos > 0), -- da quantidade inteira do item
  primary key (proposta_id, item_id),
  foreign key (proposta_id, cotacao_id, empresa_id) references propostas (id, cotacao_id, empresa_id) on delete cascade,
  foreign key (item_id, cotacao_id, empresa_id) references cotacao_itens (id, cotacao_id, empresa_id) on delete cascade
);
create index on proposta_precos (item_id);

do $$ declare t text; begin
  foreach t in array array['contas','trabalhadores','presencas','empreitas','cotacoes','cotacao_itens','propostas','proposta_precos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy empresa on %I to obra_app using (empresa_id = app_empresa()) with check (empresa_id = app_empresa())', t);
    execute format('grant select, insert, update, delete on %I to obra_app', t);
  end loop;
end $$;
