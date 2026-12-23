import type { Consulta } from '@/lib/banco'

// Conferir a senha demora, e nesse meio-tempo ela pode ter sido trocada. Por isso as duas gravações abaixo
// só valem se a senha conferida (hashLido) ainda for a senha da conta.

/** Grava a sessão. Devolve false se a senha mudou ou a conta foi bloqueada depois da conferência. */
export const gravarSessao = async (q: Consulta, tokenHash: string, usuarioId: string, hashLido: string, dias: number) => {
  const [ok] = await q('select 1 from usuarios where id = $1 and senha_hash = $2 and ativo for update', [usuarioId, hashLido])
  if (ok) await q('insert into sessoes (token_hash, usuario_id, expira_em) values ($1, $2, now() + make_interval(days => $3))', [tokenHash, usuarioId, dias])
  return !!ok
}

/** Troca a senha e derruba todas as sessões e links de senha. Devolve false se outra troca chegou antes. */
export const gravarSenha = async (q: Consulta, usuarioId: string, hashLido: string, hashNovo: string) => {
  const [ok] = await q('update usuarios set senha_hash = $3 where id = $1 and senha_hash = $2 returning id', [usuarioId, hashLido, hashNovo])
  if (ok) {
    await q('delete from sessoes where usuario_id = $1', [usuarioId])
    await q('delete from inscricoes_push where usuario_id = $1', [usuarioId]) // aparelho perdido para de receber avisos
    await q('delete from convites where usuario_id = $1', [usuarioId]) // link de senha pendente também cai
  }
  return !!ok
}
