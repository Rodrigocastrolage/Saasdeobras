/**
 * Condição SQL de link utilizável (convite ou troca de senha), para a tabela com apelido `c`.
 * Link gerado por quem perdeu o cargo de administrador morre junto com o cargo.
 */
export const CONVITE_VALIDO = `c.token_hash = $1 and c.usado_em is null and c.expira_em > now() and (c.criado_por is null
  or exists (select 1 from usuarios d where d.id = c.criado_por and d.empresa_id = c.empresa_id and d.papel = 'admin' and d.ativo))`
