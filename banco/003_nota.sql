-- Compra lançada a partir de nota: `nota` identifica o documento (CNPJ/número) para avisar repetição;
-- `nota_itens` guarda como o fornecedor escreveu o item, para sugerir o mesmo material na próxima nota.
alter table movimentos
  add column nota text not null default '' check (length(nota) <= 160),
  add column nota_itens text[] not null default '{}';
create index on movimentos (obra_id, nota) where nota <> '';
