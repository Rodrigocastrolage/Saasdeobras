import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { sistema, type Consulta } from '@/lib/banco'
import { gravarSessao } from '@/lib/credencial'
import { hashToken, novoToken } from '@/lib/senha'
import { pode, type Permissao, type Usuario } from '@/lib/permissoes'

const DIAS = 14
// __Host- obriga HTTPS, path=/ e proíbe subdomínio de sobrescrever o cookie.
const COOKIE = process.env.NODE_ENV === 'production' ? '__Host-sessao' : 'sessao'

/** Devolve false (sem abrir) se a senha conferida já não vale mais. */
export async function abrirSessao(usuarioId: string, hashLido: string) {
  const token = novoToken()
  // Limpeza em transação própria: junto com a gravação, travaria contra uma troca de senha simultânea.
  await sistema((q) => q('delete from sessoes where expira_em < now()'))
  const abriu = await sistema((q) => gravarSessao(q, hashToken(token), usuarioId, hashLido, DIAS))
  if (!abriu) return false
  ;(await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DIAS * 86400,
  })
  return true
}

export async function fecharSessao() {
  const c = await cookies()
  const token = c.get(COOKIE)?.value
  if (token) await sistema((q) => q('delete from sessoes where token_hash = $1', [hashToken(token)]))
  c.set(COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
}

/** Usuário da sessão, conferido no banco a cada requisição (desativar alguém vale na hora). */
export const usuarioAtual = cache(async (): Promise<Usuario | null> => {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  const [u] = await sistema((q) =>
    q<Usuario>(
      `select u.id, u.empresa_id, e.nome as empresa, u.nome, u.email, u.papel
         from sessoes s join usuarios u on u.id = s.usuario_id join empresas e on e.id = u.empresa_id
        where s.token_hash = $1 and s.expira_em > now() and u.ativo`,
      [hashToken(token)],
    ))
  return u ?? null
})

/** Para páginas: sem sessão vai ao login; sem permissão volta ao painel. */
export async function exigir(p?: Permissao): Promise<Usuario> {
  const u = await usuarioAtual()
  if (!u) redirect('/entrar')
  if (p && !pode(u, p)) redirect('/app')
  return u
}

export const auditar = (q: Consulta, u: { id?: string; empresa_id?: string } | null, acao: string, detalhe?: string) =>
  q('insert into auditoria (empresa_id, usuario_id, acao, detalhe) values ($1, $2, $3, $4)',
    [u?.empresa_id ?? null, u?.id ?? null, acao, detalhe ?? null])
