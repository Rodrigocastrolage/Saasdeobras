-- Vale: adiantamento a quem trabalha por diária. Sai do caixa no dia (lancamento_id) e é descontado no pagamento (acerto_id).
alter table trabalhadores add column telefone text not null default '';

create table vales (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null,
  trabalhador_id uuid not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  data date not null,
  lancamento_id uuid not null unique,
  acerto_id uuid, -- pagamento que descontou; vazio = em aberto
  acertado_em date, -- dia do acerto: quando o vale quita tudo, não há lançamento novo com essa data
  criado_em timestamptz not null default now(),
  foreign key (trabalhador_id, obra_id, empresa_id) references trabalhadores (id, obra_id, empresa_id) on delete cascade,
  foreign key (lancamento_id, obra_id, empresa_id) references lancamentos (id, obra_id, empresa_id) on delete cascade,
  foreign key (acerto_id, obra_id, empresa_id) references lancamentos (id, obra_id, empresa_id) on delete set null (acerto_id)
);
create index on vales (obra_id) where acerto_id is null;
create index on vales (trabalhador_id, data);
create index on vales (acerto_id);
alter table vales enable row level security;
create policy empresa on vales to obra_app using (empresa_id = app_empresa()) with check (empresa_id = app_empresa());
grant select, insert, update, delete on vales to obra_app;
