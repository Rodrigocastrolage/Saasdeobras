import type { Metadata } from 'next'
import { mudarTema, sair, trocarSenha } from '@/acoes/conta'
import { cookies } from 'next/headers'
import { LigarAvisos, Sair } from '@/componentes/avisos'
import { Copia } from '@/componentes/copia'
import { Formulario } from '@/componentes/formulario'
import { Cabecalho } from '@/componentes/pecas'
import { LinksTextos } from '@/componentes/textos'
import { chavePublica } from '@/lib/push'
import { hoje } from '@/lib/formato'
import { PAPEIS, pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Conta' }

export default async function Conta() {
  const u = await exigir(), chave = chavePublica()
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
          <Sair acao={sair} className="botao discreto" /></section>
        {pode(u, 'equipe') && <section id="copia" className="folha"><h2>Cópia dos dados</h2>
          <p className="suave">Uma planilha do Excel com tudo o que foi lançado em todas as obras: dinheiro, compras, contas, equipe, ferramentas e diário. As fotos não vão junto. Vale baixar uma por mês.</p>
          <Copia nome={`obra-certa-${hoje()}.xlsx`} email={u.email} /></section>}
        {chave && <section id="avisos" className="folha"><h2>Avisos no celular</h2><LigarAvisos usuario={u.id} chave={chave} /></section>}
      </div>
      <p className="suave pequeno"><LinksTextos /></p>
    </>
  )
}
