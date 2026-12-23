import type { Metadata } from 'next'
import { alterarMembro, cancelarConvite, convidar, linkDeSenha } from '@/acoes/conta'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { Cabecalho, Status } from '@/componentes/pecas'
import { sistema } from '@/lib/banco'
import { PAPEIS, type Papel } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Equipe' }

const ACOES: Record<string, string> = {
  login: 'Entrou', login_falhou: 'Errou a senha', cadastro: 'Criou a empresa', senha_trocada: 'Trocou a senha', senha_redefinida: 'Redefiniu a senha',
  convite: 'Convidou', convite_aceito: 'Aceitou o convite', convite_cancelado: 'Cancelou convite', link_de_senha: 'Gerou link de senha', acesso_alterado: 'Mudou acesso', copia: 'Baixou a cópia dos dados',
}
const opcoes = Object.entries(PAPEIS).map(([k, p]) => <option key={k} value={k}>{p.nome}</option>)

export default async function Equipe() {
  const u = await exigir('equipe')
  const { pessoas, convites, eventos } = await sistema(async (q) => ({
    pessoas: await q('select id, nome, email, papel, ativo from usuarios where empresa_id = $1 order by ativo desc, nome', [u.empresa_id]),
    convites: await q('select email, papel from convites where empresa_id = $1 and usuario_id is null and usado_em is null and expira_em > now() order by email', [u.empresa_id]),
    eventos: await q(`select a.id, a.acao, a.detalhe, p.nome, to_char(a.criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando
                        from auditoria a left join usuarios p on p.id = a.usuario_id where a.empresa_id = $1 order by a.id desc limit 20`, [u.empresa_id]),
  }))
  return (
    <>
      <Cabecalho titulo="Equipe" sub="Quem entra e o que cada um vê" />
      <div className="duas">
        <section className="folha"><h2>Pessoas</h2>
          <ul className="pessoas">{pessoas.map((p) => (
            <li key={p.id}>
              <div><h3>{p.nome}{p.id === u.id && ' (você)'}</h3><p className="suave pequeno">{p.email}, {PAPEIS[p.papel as Papel].nome.toLowerCase()}</p></div>
              {!p.ativo && <Status tom="ruim">Sem acesso</Status>}
              {p.id !== u.id && <Janela botao="Mudar acesso" titulo={`Acesso de ${p.nome}`} className="linkbotao">
                <Formulario acao={alterarMembro} botao="Salvar" tipo="discreto">
                  <input type="hidden" name="usuario_id" value={p.id} />
                  <div className="campos">
                    <label>Perfil<select name="papel" defaultValue={p.papel}>{opcoes}</select></label>
                    <label>Acesso<select name="ativo" defaultValue={p.ativo ? 'sim' : 'nao'}><option value="sim">Pode entrar</option><option value="nao">Bloqueado</option></select></label>
                  </div>
                </Formulario>
                {p.ativo && <Formulario acao={linkDeSenha} botao="Gerar link para trocar a senha" tipo="discreto"><input type="hidden" name="usuario_id" value={p.id} /></Formulario>}
              </Janela>}
            </li>))}</ul>
          {convites.length > 0 && <><h2>Convites em aberto</h2><ul className="pessoas">{convites.map((c) => (
            <li key={c.email} ><div>{c.email}, {PAPEIS[c.papel as Papel].nome.toLowerCase()}</div><BotaoConfirmar acao={cancelarConvite} campos={{ email: c.email }} texto="Cancelar" pergunta={`Cancelar o convite de ${c.email}?`} /></li>))}</ul></>}
        </section>
        <section className="folha"><h2>Convidar</h2>
          <Formulario acao={convidar} botao="Gerar convite">
            <label>E-mail<input name="email" type="email" required autoComplete="off" /></label>
            <label>Perfil<select name="papel" defaultValue="campo">{opcoes}</select></label>
          </Formulario>
          <dl className="descricoes">{Object.values(PAPEIS).map((p) => <div key={p.nome}><dt>{p.nome}</dt><dd>{p.descricao}</dd></div>)}</dl>
        </section>
      </div>
      <section className="folha tabela"><h2>Registro de acessos</h2>
        <div className="rolagem"><table><tbody>{eventos.map((e) => <tr key={e.id}><td className="mono fixo">{e.quando}</td><td>{e.nome}</td><td>{ACOES[e.acao] ?? e.acao}{e.detalhe && <span className="suave">: {e.detalhe}</span>}</td></tr>)}</tbody></table></div>
      </section>
    </>
  )
}
