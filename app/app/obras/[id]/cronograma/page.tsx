import { criarEtapa, editarEtapa, excluirEtapa } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Prazo, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dias, hoje, mesAno, numero, somarDias } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { progressoPlanejado, type Etapa } from '@/lib/previsao'

const br = (n: number) => String(n).replace('.', ',')
const Campos = ({ e, inicio, fim }: { e?: Etapa; inicio: string; fim: string }) => <>
  <label>Etapa<input name="nome" required maxLength={120} defaultValue={e?.nome} /></label>
  <label>Peso na obra<input name="peso" inputMode="decimal" required defaultValue={e ? br(e.peso) : '10'} /></label>
  <label>Início<input name="inicio_previsto" type="date" required defaultValue={e?.inicio_previsto ?? inicio} /></label>
  <label>Fim<input name="fim_previsto" type="date" required defaultValue={e?.fim_previsto ?? fim} /></label>
</>

export default async function Cronograma({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const { etapas, analise: a } = await comEmpresa(u, (q) => analisarObra(q, obra))
  const edita = pode(u, 'obras'), dia = hoje()
  const peso = etapas.reduce((s, e) => s + e.peso, 0)

  // Escala: do primeiro início ao último fim, incluindo a entrega projetada.
  const de = [obra.inicio, ...etapas.map((e) => e.inicio_previsto)].sort()[0]
  const ate = [obra.fim_previsto, a.fim_estimado ?? '', ...etapas.map((e) => e.fim_previsto)].sort().at(-1)!
  const largura = Math.max(1, dias(de, ate) + 1)
  const x = (d: string) => (dias(de, d) / largura) * 100
  const passo = Math.max(1, Math.ceil(largura / 30.4 / 6))
  const meses: string[] = []
  for (let d = de; d <= ate; d = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + passo, 1)).toISOString().slice(0, 10)) if (x(d) < 92 && (!meses.length || x(d) - x(meses.at(-1)!) >= 14)) meses.push(d)

  return (
    <>
      <Cabecalho titulo="Cronograma" sub={obra.nome}>
        <Prazo atraso={a.atraso_dias} pilula />
        {edita && <Janela botao="Adicionar etapa">
          <Formulario acao={criarEtapa} botao="Adicionar" limpar><input type="hidden" name="obra_id" value={obra.id} /><div className="campos"><Campos inicio={obra.inicio} fim={obra.fim_previsto} /></div></Formulario>
        </Janela>}
      </Cabecalho>
      {etapas.length ? <section className="folha gantt" aria-label="Etapas da obra">
        <div className="escala" aria-hidden="true"><span /><div>{meses.map((m) => <b key={m} style={{ left: `${x(m)}%` }}>{mesAno(m)}</b>)}</div><span /></div>
        <ol>
          {etapas.map((e) => {
            const plano = progressoPlanejado(obra, [e], dia)
            return (
              <li key={e.id}>
                <div><h3>{e.nome}</h3>
                  <p className="suave pequeno num">{data(e.inicio_previsto)} a {data(e.fim_previsto)}</p>
                  <p className="suave pequeno num">{numero(Math.round((e.peso / peso) * 100))}% da obra</p>
                  {e.progresso < plano - 10 && <Status tom="ruim">Deveria estar em {Math.round(plano)}%</Status>}
                </div>
                <div className="trilho" aria-hidden="true"><div className={e.progresso >= 100 ? 'feita' : ''} style={{ left: `${x(e.inicio_previsto)}%`, width: `${x(somarDias(e.fim_previsto, 1)) - x(e.inicio_previsto)}%` }}><span style={{ width: `${e.progresso}%` }} /></div></div>
                <div className="dir"><strong className="mono">{numero(e.progresso)}%</strong>
                  {edita && <div><Janela botao="Atualizar" titulo={e.nome} className="linkbotao">
                    <Formulario acao={editarEtapa} botao="Salvar">
                      <input type="hidden" name="etapa_id" value={e.id} />
                      <div className="campos"><label className="toda">Quanto está pronto (%)<input name="progresso" inputMode="decimal" required defaultValue={br(e.progresso)} /></label><Campos e={e} inicio="" fim="" /></div>
                      <p className="suave pequeno">O peso é a fatia que a etapa representa do trabalho total.</p>
                    </Formulario>
                    <div><BotaoConfirmar acao={excluirEtapa} campos={{ etapa_id: e.id }} texto="Excluir etapa" pergunta={`Excluir a etapa ${e.nome}?`} /></div>
                  </Janela></div>}
                </div>
              </li>)
          })}
          <li>
            <div><h3>Entrega</h3><p className="suave pequeno num">combinada {data(obra.fim_previsto)}</p>{a.fim_estimado && <p className="suave pequeno num">projetada {data(a.fim_estimado)}</p>}</div>
            <div className="trilho entrega" aria-hidden="true"><i style={{ left: `${x(obra.fim_previsto)}%`, background: 'var(--tracejado)' }} />{a.fim_estimado && <i style={{ left: `${x(a.fim_estimado)}%`, background: `var(--${(a.atraso_dias ?? 0) > 7 ? 'ruim' : 'bom'})` }} />}</div>
            <strong className="mono dir">{numero(Math.round(a.progresso))}%</strong>
          </li>
        </ol>
        <p className="legenda"><span><i className="bloco previsto" />Previsto</span><span><i className="bloco" />Em andamento</span><span><i className="bloco entrou" />Concluída</span>{a.fim_estimado && <span><i className="fio" style={{ background: `var(--${(a.atraso_dias ?? 0) > 7 ? 'ruim' : 'bom'})` }} />Entrega projetada</span>}</p>
        {edita && <p className="suave pequeno" style={{ paddingTop: '.75rem' }}>Atualize o avanço toda semana: é dele que sai a previsão de entrega.</p>}
      </section> : <section className="folha"><h2>Sem etapas ainda</h2><p className="suave">{edita ? 'Adicione a primeira para o sistema prever a entrega.' : 'O engenheiro ainda não montou o cronograma.'}</p></section>}
    </>
  )
}
