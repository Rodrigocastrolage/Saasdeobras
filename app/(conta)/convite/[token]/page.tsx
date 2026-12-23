import type { Metadata } from 'next'
import { aceitarConvite } from '@/acoes/conta'
import { Formulario } from '@/componentes/formulario'
import { Aceite } from '@/componentes/textos'
import { sistema } from '@/lib/banco'
import { CONVITE_VALIDO } from '@/lib/convites'
import { hashToken } from '@/lib/senha'

export const metadata: Metadata = { title: 'Convite', robots: { index: false }, referrer: 'no-referrer' }

export default async function Convite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const [c] = await sistema((q) => q(
    `select c.email, c.usuario_id, e.nome as empresa from convites c join empresas e on e.id = c.empresa_id
      where ${CONVITE_VALIDO}`, [hashToken(token)]))
  return (
    <>
      <h1>{!c ? 'Link vencido' : c.usuario_id ? 'Criar senha nova' : `Entrar na equipe ${c.empresa}`}</h1>
        {c ? (
          <Formulario acao={aceitarConvite} botao={c.usuario_id ? 'Salvar senha' : 'Entrar na equipe'}>
            <input type="hidden" name="token" value={token} />
            <label>E-mail<input value={c.email} readOnly autoComplete="username" /></label>
            {!c.usuario_id && <label>Seu nome<input name="nome" autoComplete="name" required maxLength={120} /></label>}
            <label>Senha<input name="senha" type="password" autoComplete="new-password" required minLength={10} /><small>Pelo menos 10 caracteres.</small></label>
            {!c.usuario_id && <Aceite botao="Entrar na equipe" />}
          </Formulario>
        ) : <p>Este link venceu ou já foi usado. Peça um novo ao administrador da empresa.</p>}
    </>
  )
}
