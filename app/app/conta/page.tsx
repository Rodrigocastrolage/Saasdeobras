import type { Metadata } from 'next'
import { sair, trocarSenha } from '@/acoes/conta'
import { Formulario } from '@/componentes/formulario'
import { PAPEIS } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Conta' }

export default async function Conta() {
  const u = await exigir()
  return (
    <>
      <h1>Conta</h1>
      <div className="duas">
        <section className="folha"><h2>Trocar senha</h2>
          <Formulario acao={trocarSenha} botao="Trocar senha" limpar>
            <input type="hidden" autoComplete="username" value={u.email} readOnly />
            <label>Senha atual<input name="atual" type="password" autoComplete="current-password" required /></label>
            <label>Senha nova<input name="nova" type="password" autoComplete="new-password" required minLength={10} /><small>Pelo menos 10 caracteres. Os outros aparelhos serão desconectados.</small></label>
          </Formulario>
        </section>
        <section className="folha"><h2>{u.nome}</h2><p className="suave">{u.email}<br />{u.empresa}<br />{PAPEIS[u.papel].nome}: {PAPEIS[u.papel].descricao}</p>
          <form action={sair}><button className="botao discreto">Sair</button></form></section>
      </div>
    </>
  )
}
