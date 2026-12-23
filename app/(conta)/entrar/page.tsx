import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { entrar } from '@/acoes/conta'
import { EsquecerObras } from '@/componentes/avisos'
import { Formulario } from '@/componentes/formulario'
import { LinksTextos } from '@/componentes/textos'
import { cadastroAberto } from '@/lib/cadastro'
import { usuarioAtual } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Entrar' }

export default async function Entrar() {
  if (await usuarioAtual()) redirect('/app')
  return (
    <>
      <EsquecerObras />
      <div><h1>Entrar</h1><p className="suave">Acesse a conta da sua empresa.</p></div>
        <Formulario acao={entrar} botao="Entrar">
          <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
          <label>Senha<input name="senha" type="password" autoComplete="current-password" required /></label>
        </Formulario>
      <details><summary>Esqueci a senha</summary><p className="suave">Peça a quem administra a conta da empresa um link para criar outra. Ele sai em Equipe, em “Mudar acesso”.</p></details>
      {cadastroAberto() && <div className="formulario"><p>Primeira vez aqui?</p><Link className="botao discreto" href="/cadastro">Criar conta</Link></div>}
      <p className="rodape">Cada empresa vê só os próprios dados. O acesso de campo não mostra valores.<br /><LinksTextos /></p>
    </>
  )
}
