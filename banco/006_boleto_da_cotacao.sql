-- Compra de vários itens com um boleto só: cada compra aponta para ele. Excluir uma delas desconta do boleto.
alter table contas add unique (id, obra_id, empresa_id);
alter table movimentos add column boleto_id uuid;
alter table movimentos add foreign key (boleto_id, obra_id, empresa_id) references contas (id, obra_id, empresa_id) on delete set null (boleto_id);
create index on movimentos (boleto_id);
