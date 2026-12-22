import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { entrar } from '@/acoes/conta'
import { Formulario } from '@/componentes/formulario'
import { usuarioAtual } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Entrar' }

export default async function Entrar() {
  if (await usuarioAtual()) redirect('/app')
  return (
    <div className="placa">
      <header><h1>Entrar</h1></header>
      <div className="corpo formulario">
        <Formulario acao={entrar} botao="Entrar">
          <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
          <label>Senha<input name="senha" type="password" autoComplete="current-password" required /></label>
        </Formulario>
        <p className="pequeno">Primeira vez aqui? <Link href="/cadastro">Criar conta</Link></p>
        <p className="pequeno suave">Esqueceu a senha? Peça ao administrador da sua empresa um link para criar outra.</p>
      </div>
    </div>
  )
}
