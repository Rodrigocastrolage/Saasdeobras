import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { cadastrar } from '@/acoes/conta'
import { Formulario } from '@/componentes/formulario'
import { Aceite } from '@/componentes/textos'
import { CADASTRO_FECHADO, cadastroAberto } from '@/lib/cadastro'
import { usuarioAtual } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Criar conta' }

export default async function Cadastro() {
  if (await usuarioAtual()) redirect('/app')
  if (!cadastroAberto()) return <><h1>Cadastro fechado</h1><p>{CADASTRO_FECHADO}</p><p>Já tem conta? <Link href="/entrar">Entrar</Link></p></>
  return (
    <>
      <h1>Criar conta</h1>
        <Formulario acao={cadastrar} botao="Criar conta">
          <label>Empresa ou seu nome profissional<input name="empresa" autoComplete="organization" required maxLength={120} /></label>
          <label>Seu nome<input name="nome" autoComplete="name" required maxLength={120} /></label>
          <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
          <label>Senha<input name="senha" type="password" autoComplete="new-password" required minLength={10} /><small>Pelo menos 10 caracteres. Uma frase curta funciona bem.</small></label>
          <Aceite botao="Criar conta" />
        </Formulario>
      <p>Já tem conta? <Link href="/entrar">Entrar</Link></p>
    </>
  )
}
