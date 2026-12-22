import type { Metadata } from 'next'
import { mudarTema, sair, trocarSenha } from '@/acoes/conta'
import { cookies } from 'next/headers'
import { Formulario } from '@/componentes/formulario'
import { Cabecalho } from '@/componentes/pecas'
import { PAPEIS } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Conta' }

export default async function Conta() {
  const u = await exigir()
  const escuro = (await cookies()).get('tema')?.value === 'escuro'
  return (
    <>
      <Cabecalho titulo="Conta" />
      <div className="duas">
        <section className="folha"><h2>Trocar senha</h2>
          <Formulario acao={trocarSenha} botao="Trocar senha" limpar>
            <input type="hidden" autoComplete="username" value={u.email} readOnly />
            <label>Senha atual<input name="atual" type="password" autoComplete="current-password" required /></label>
            <label>Senha nova<input name="nova" type="password" autoComplete="new-password" required minLength={10} /><small>Pelo menos 10 caracteres. Os outros aparelhos serão desconectados.</small></label>
          </Formulario>
        </section>
        <section className="folha"><h2>{u.nome}</h2><p className="suave">{u.email}<br />{u.empresa}<br />{PAPEIS[u.papel].nome}: {PAPEIS[u.papel].descricao}</p>
          <form action={mudarTema}><input type="hidden" name="tema" value={escuro ? 'claro' : 'escuro'} /><button className="botao discreto">{escuro ? 'Usar tema claro' : 'Usar tema escuro'}</button></form>
          <form action={sair}><button className="botao discreto">Sair</button></form></section>
      </div>
    </>
  )
}
