-- Aparelhos que recebem aviso. O endereço é secreto: quem o tem consegue mandar notificação.
create table inscricoes_push (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default app_empresa(),
  usuario_id uuid not null default app_usuario(),
  endereco text not null unique check (length(endereco) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  criado_em timestamptz not null default now(),
  foreign key (usuario_id, empresa_id) references usuarios (id, empresa_id) on delete cascade
);
create index on inscricoes_push (usuario_id);

-- O que cada pessoa já recebeu, para o mesmo assunto não voltar todo dia.
create table avisos_enviados (
  empresa_id uuid not null default app_empresa(),
  usuario_id uuid not null default app_usuario(),
  obra_id uuid not null,
  chave text not null,
  enviado_em timestamptz not null default now(),
  primary key (usuario_id, obra_id, chave),
  foreign key (usuario_id, empresa_id) references usuarios (id, empresa_id) on delete cascade,
  foreign key (obra_id, empresa_id) references obras (id, empresa_id) on delete cascade
);
create index on avisos_enviados (obra_id);

do $$ declare t text; begin
  foreach t in array array['inscricoes_push','avisos_enviados'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy minha on %I to obra_app using (empresa_id = app_empresa() and usuario_id = app_usuario()) with check (empresa_id = app_empresa() and usuario_id = app_usuario())', t);
    execute format('grant select, insert, update, delete on %I to obra_app', t);
  end loop;
end $$;

-- Quando a pessoa foi verificada pela última vez: a rodada diária não repete e continua de onde parou.
alter table usuarios add column avisos_em timestamptz;
