import Link from 'next/link'
import { criarEmpreita, criarTrabalhador, criarVale, editarTrabalhador, excluirEmpreita, excluirTrabalhador, marcarPresenca, pagarDiarias, pagarEmpreita } from '@/acoes/gestao'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { ListaFuncoes, QuemFazOQue } from '@/componentes/funcoes'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Indicador, Status } from '@/componentes/pecas'
import { dataISO } from '@/lib/acao'
import { comEmpresa, type Linha } from '@/lib/banco'
import { abertosPorPessoa, aPagar } from '@/lib/equipe-obra'
import { data, dinheiro, dinheiroCurto, hoje, numero, plural, somarDias } from '@/lib/formato'
import { pode } from '@/lib/permissoes'

const br = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const diaDaSemana = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay()

const Campos = ({ t }: { t?: Linha }) => (
  <div className="campos">
    <label className="toda">Nome<input name="nome" required maxLength={120} defaultValue={t?.nome} /></label>
    <label>Função<input name="funcao" maxLength={60} defaultValue={t?.funcao} placeholder="Pedreiro" list="funcoes" /></label>
    <label>Diária (R$)<input name="diaria" inputMode="decimal" required defaultValue={t && br(t.diaria_centavos)} /></label>
    <label className="toda">Telefone (opcional)<input name="telefone" type="tel" maxLength={20} defaultValue={t?.telefone} /></label>
  </div>
)

export default async function MaoDeObra({ params, searchParams }: PropsObra & { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { u, obra } = await obraDaPagina((await params).id)
  const valores = pode(u, 'financeiro'), hj = hoje()
  const pedido = dataISO.safeParse((await searchParams)?.dia).data
  const dia = pedido && pedido <= hj ? pedido : hj
  const segunda = somarDias(dia, -((diaDaSemana(dia) + 6) % 7)), semana = Array.from({ length: 7 }, (_, i) => somarDias(segunda, i))
  // Quem é de campo recebe só nome, função e presença: diária e total nem saem do banco.
  const { pessoas, presencas, abertos, empreitas } = await comEmpresa(u, async (q) => ({
    pessoas: await q(`select id, nome, funcao, ativo${valores ? ', diaria_centavos, telefone' : ''} from trabalhadores where obra_id = $1 order by ativo desc, nome`, [obra.id]),
    presencas: await q('select trabalhador_id, data, dias, lancamento_id is not null as paga from presencas where obra_id = $1 and data between $2 and $3', [obra.id, segunda, semana[6]]),
    abertos: valores ? await abertosPorPessoa(q, obra.id) : [],
    empreitas: valores ? await q(`select e.*, coalesce((select sum(valor_centavos) from lancamentos l where l.empreita_id = e.id), 0)::bigint as pago from empreitas e where obra_id = $1 order by criado_em desc`, [obra.id]) : [],
  }))
  const marcadas = new Map(presencas.map((p) => [`${p.trabalhador_id} ${p.data}`, p]))
  const de = (id: string, d: string) => marcadas.get(`${id} ${d}`)
  const lista = pessoas.filter((p) => p.ativo || semana.some((d) => de(p.id, d))) // quem saiu continua na semana em que trabalhou
  const aberto = (id: string) => abertos.find((a) => a.trabalhador_id === id)
  const total = abertos.reduce((s, a) => s + aPagar(a), 0), falta = empreitas.reduce((s, e) => s + Math.max(0, e.valor_centavos - e.pago), 0)
  const link = (d: string) => `/app/obras/${obra.id}/mao-de-obra?dia=${d}`
  const pagar = (id: string, nome: string, valor: number, vales: number, rotulo: string, classe?: string) => (
    <Janela botao={rotulo} titulo={`Pagar ${nome}`} className={classe}>
      <p>A pagar: <strong>{dinheiro(valor)}</strong>{vales > 0 && `, já sem ${dinheiro(vales)} de vale`}</p>
      <Formulario acao={pagarDiarias} botao="Pagar e lançar">
        <input type="hidden" name="obra_id" value={obra.id} /><input type="hidden" name="trabalhador_id" value={id} />
        <div className="campos">
          <label>Dias trabalhados até<input name="ate" type="date" required defaultValue={hj} max={hj} /></label>
          <label>Data do pagamento<input name="data" type="date" required defaultValue={hj} max={hj} /></label>
        </div>
        <p className="suave pequeno">Entra em Dinheiro como mão de obra. Não lance a mesma folha lá outra vez.</p>
      </Formulario>
    </Janela>)

  return (
    <>
      <Cabecalho titulo="Mão de obra" sub={obra.nome}>
        {valores && <Janela botao="Nova empreita" tipo="discreto">
          <Formulario acao={criarEmpreita} botao="Lançar" limpar>
            <input type="hidden" name="obra_id" value={obra.id} />
            <label>Empreiteiro ou empresa<input name="nome" required maxLength={120} /></label>
            <label>Serviço<input name="servico" required maxLength={200} placeholder="Reboco externo, 320 m²" /></label>
            <label>Valor combinado (R$)<input name="valor" inputMode="decimal" required /></label>
          </Formulario>
        </Janela>}
        {valores && <Janela botao="Adicionar pessoa">
          <Formulario acao={criarTrabalhador} botao="Adicionar" limpar><input type="hidden" name="obra_id" value={obra.id} /><Campos />
            <p className="suave pequeno">Guarde só o necessário: nome e função bastam.</p></Formulario>
        </Janela>}
      </Cabecalho>

      {valores && pessoas.length + empreitas.length > 0 && <div className="indicadores menor">
        <Indicador rotulo="Diárias em aberto" valor={dinheiroCurto(total)} tom={total ? 'atencao' : undefined}>{total > 0 && pagar('todos', 'a equipe toda', total, abertos.reduce((s, a) => s + Math.min(a.vales, a.diarias), 0), 'Pagar todos', 'linkbotao')}</Indicador>
        <Indicador rotulo="Falta pagar de empreita" valor={dinheiroCurto(falta)} />
      </div>}

      {lista.length ? <>
        <section className="folha">
          <div className="linha"><h2>Presença de {data(dia)}</h2>
            <span className="acoes"><Link className="linkbotao alto" href={link(somarDias(dia, -1))}>Dia anterior</Link>{dia < hj && <Link className="linkbotao alto" href={link(somarDias(dia, 1))}>Dia seguinte</Link>}</span></div>
          <Formulario key={dia} acao={marcarPresenca} botao="Salvar presença">
            <input type="hidden" name="obra_id" value={obra.id} /><input type="hidden" name="data" value={dia} />
            <ul className="presencas">{lista.map((p) => {
              const atual = de(p.id, dia)
              return (
                <li key={p.id}><div><strong>{p.nome}</strong><p className="suave pequeno">{[p.funcao, atual?.paga && 'dia já pago'].filter(Boolean).join(' · ')}</p></div>
                  {atual?.paga ? <Status tom="bom">{atual.dias === 1 ? 'Dia inteiro' : 'Meio dia'}</Status> : <fieldset className="escolha"><legend className="oculto">Presença de {p.nome}</legend>
                    {[['1', 'Dia'], ['0.5', 'Meio'], ['', 'Faltou']].map(([v, t]) => <label key={t}><input type="radio" name={`t_${p.id}`} value={v} defaultChecked={(atual ? String(atual.dias) : '') === v} /><span>{t}</span></label>)}
                  </fieldset>}</li>)
            })}</ul>
          </Formulario>
        </section>
        <section className="folha tabela" aria-label="Semana">
          <h2>Semana de {data(segunda).slice(0, 5)} a {data(semana[6]).slice(0, 5)}</h2>
          <div className="rolagem"><table>
            <thead><tr><th>Pessoa</th>{semana.map((d) => <th key={d} className="centro-t">{SEMANA[diaDaSemana(d)]} {d.slice(8)}</th>)}<th className="dir">Dias</th>{valores && <><th className="dir">Em aberto</th><th /></>}</tr></thead>
            <tbody>{lista.map((p) => (
              <tr key={p.id}><td><strong>{p.nome}</strong><div className="suave pequeno">{p.ativo ? p.funcao : 'saiu da obra'}{valores && `${p.funcao && ', '}${dinheiro(p.diaria_centavos)} por dia`}</div></td>
                {semana.map((d) => { const x = de(p.id, d); return <td key={d} className="mono centro-t">{x ? <span className={x.paga ? 't-bom' : ''}>{x.dias === 1 ? '1' : '½'}</span> : <span className="suave">·</span>}</td> })}
                <td className="dir mono">{numero(semana.reduce((s, d) => s + (de(p.id, d)?.dias ?? 0), 0))}</td>
                {valores && <><td className="dir mono">{aberto(p.id) ? <>{dinheiro(aPagar(aberto(p.id)))}<div className="suave pequeno">{aberto(p.id)!.de && `${plural(aberto(p.id)!.dias, 'dia', 'dias')}, desde ${data(aberto(p.id)!.de!)}`}</div>{aberto(p.id)!.vales > 0 && <div className="suave pequeno">vale de {dinheiro(aberto(p.id)!.vales)}</div>}</> : '0'}</td>
                  <td className="dir fixo">{aberto(p.id) && aberto(p.id)!.diarias > 0 && aberto(p.id)!.diarias >= aberto(p.id)!.vales && pagar(p.id, p.nome, aPagar(aberto(p.id)), aberto(p.id)!.vales, 'Pagar', 'linkbotao')}</td></>}
              </tr>))}</tbody>
          </table></div>
        </section>
      </> : <section className="folha"><h2>Ninguém na lista</h2><p className="suave">{valores ? 'Adicione quem trabalha nesta obra e a diária de cada um. Depois é só marcar a presença do dia.' : 'O engenheiro ainda não montou a lista da equipe.'}</p></section>}

      {valores && empreitas.length > 0 && <section className="folha"><h2>Empreitas</h2>
        <ul className="extrato">{empreitas.map((e) => (
          <li key={e.id}><div><h3>{e.nome}</h3><p className="suave pequeno">{e.servico}</p><p className="pequeno num">Pago {dinheiro(e.pago)} de {dinheiro(e.valor_centavos)} ({numero(Math.round((e.pago / e.valor_centavos) * 100))}%)</p></div>
            <div className="dir">{e.pago > e.valor_centavos ? <Status tom="ruim">Passou {dinheiroCurto(e.pago - e.valor_centavos)}</Status> : e.pago === e.valor_centavos ? <Status tom="bom">Quitada</Status> : <span className="mono">falta {dinheiro(e.valor_centavos - e.pago)}</span>}
              <div className="acoes fim">
                <Janela botao="Pagar" titulo={`Pagar ${e.nome}`} className="linkbotao">
                  <Formulario acao={pagarEmpreita} botao="Pagar e lançar" limpar><input type="hidden" name="empreita_id" value={e.id} />
                    <div className="campos"><label>Valor (R$)<input name="valor" inputMode="decimal" required /></label><label>Data<input name="data" type="date" required defaultValue={hj} max={hj} /></label></div>
                    <p className="suave pequeno">Pague pelo que já foi feito, não adiantado. Entra em Dinheiro como mão de obra.</p></Formulario>
                </Janela>
                <BotaoConfirmar acao={excluirEmpreita} campos={{ empreita_id: e.id }} texto="Excluir" pergunta={`Excluir a empreita de ${e.nome}? Os pagamentos feitos continuam em Dinheiro.`} /></div></div></li>))}</ul>
      </section>}

      {valores && pessoas.length > 0 && <section className="folha"><h2>Pessoas da obra</h2>
        <ul className="extrato">{pessoas.map((p) => (
          <li key={p.id}><div><h3>{p.nome}</h3><p className="suave pequeno">{[p.funcao, `${dinheiro(p.diaria_centavos)} por dia`, !p.ativo && 'saiu da obra'].filter(Boolean).join(' · ')}</p></div>
            <div className="dir acoes fim">
            <Link className="linkbotao alto" href={`/app/obras/${obra.id}/mao-de-obra/${p.id}`}>Ficha</Link>
            {p.ativo && <Janela botao="Vale" titulo={`Vale para ${p.nome}`} className="linkbotao">
              <Formulario acao={criarVale} botao="Lançar vale" limpar><input type="hidden" name="trabalhador_id" value={p.id} />
                <div className="campos"><label>Valor (R$)<input name="valor" inputMode="decimal" required /></label><label>Data<input name="data" type="date" required defaultValue={hj} max={hj} /></label></div>
                <p className="suave pequeno">Vale é adiantamento: entra em Dinheiro agora e é descontado sozinho no próximo pagamento de diárias.</p></Formulario>
            </Janela>}
            <Janela botao="Editar" titulo={`Editar ${p.nome}`} className="linkbotao">
              <Formulario acao={editarTrabalhador} botao="Salvar"><input type="hidden" name="trabalhador_id" value={p.id} /><Campos t={p} />
                <label className="caixa"><input type="checkbox" name="ativo" defaultChecked={p.ativo} />Trabalha nesta obra (ao desmarcar, o telefone é apagado)</label>
                <label className="caixa"><input type="checkbox" name="corrigir" />Usar esta diária também nos dias ainda não pagos</label></Formulario>
              <div><BotaoConfirmar acao={excluirTrabalhador} campos={{ trabalhador_id: p.id }} texto="Excluir pessoa" pergunta={`Excluir ${p.nome}?`} /></div>
            </Janela></div></li>))}</ul>
      </section>}
      {valores && <><ListaFuncoes /><div><QuemFazOQue /></div></>}
    </>
  )
}
