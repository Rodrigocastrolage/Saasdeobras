-- Ferramentas da empresa e equipamento alugado: onde está, com quem e quando devolver.
create table equipamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  obra_id uuid not null, -- onde está agora; a própria muda de obra, a alugada fica na obra que paga
  nome text not null,
  identificacao text not null default '',
  quantidade int not null default 1 check (quantidade between 1 and 100000),
  onde text not null default '',
  responsavel text not null default '',
  alugado boolean not null default false,
  locadora text not null default '',
  valor_centavos bigint check (valor_centavos > 0), -- de tudo, por período
  periodo text check (periodo in ('dia', 'semana', 'quinzena', 'mes')),
  inicio date,
  devolver_em date check (devolver_em >= inicio),
  devolvido_em date check (devolvido_em >= inicio),
  custo_centavos bigint check (custo_centavos >= 0), -- o que a locadora cobrou; vazio = falta acertar
  criado_em timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade,
  check (case when alugado then valor_centavos is not null and periodo is not null and inicio is not null and devolver_em is not null
              else valor_centavos is null and periodo is null and inicio is null and devolver_em is null and devolvido_em is null end),
  check (custo_centavos is null or devolvido_em is not null)
);
create index on equipamentos (obra_id);

create table equipamento_locais (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  equipamento_id uuid not null,
  obra_id uuid not null,
  onde text not null default '',
  responsavel text not null default '',
  autor_id uuid default app_usuario(),
  criado_em timestamptz not null default now(),
  foreign key (equipamento_id, empresa_id) references equipamentos (id, empresa_id) on delete cascade,
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on equipamento_locais (equipamento_id, criado_em desc);
create index on equipamento_locais (obra_id);

do $$ declare t text; begin
  foreach t in array array['equipamentos','equipamento_locais'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy empresa on %I to obra_app using (empresa_id = app_empresa()) with check (empresa_id = app_empresa())', t);
    execute format('grant select, insert, update, delete on %I to obra_app', t);
  end loop;
end $$;
