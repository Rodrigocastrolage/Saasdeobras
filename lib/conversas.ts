import type { Consulta } from '@/lib/banco'
import { pode, type Usuario } from '@/lib/permissoes'

// A resposta fica guardada com valores em dinheiro. Quem perde o acesso ao financeiro perde também essas conversas.
const VISIVEL = '(not financeiro or $1::boolean)'

export const listarConversas = (q: Consulta, u: Pick<Usuario, 'papel'>) =>
  q<{ id: string; titulo: string }>(`select id, titulo from conversas where ${VISIVEL} order by criado_em desc limit 15`, [pode(u, 'financeiro')])

export const buscarConversa = async (q: Consulta, u: Pick<Usuario, 'papel'>, id: string) =>
  (await q<{ id: string; obra_id: string | null }>(`select id, obra_id from conversas where ${VISIVEL} and id = $2`, [pode(u, 'financeiro'), id]))[0]

export const criarConversa = async (q: Consulta, u: Pick<Usuario, 'papel'>, obra: string | null, titulo: string) =>
  (await q<{ id: string }>('insert into conversas (financeiro, obra_id, titulo) values ($1, $2, $3) returning id', [pode(u, 'financeiro'), obra, titulo]))[0].id

/** Conversa aberta por quem era de campo passa a contar como financeira se a pessoa for promovida. */
export const marcarFinanceira = async (q: Consulta, u: Pick<Usuario, 'papel'>, id: string) => {
  if (pode(u, 'financeiro')) await q('update conversas set financeiro = true where id = $1 and not financeiro', [id])
}
