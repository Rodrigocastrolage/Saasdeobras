import { criarEtapa, editarEtapa, excluirEtapa } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { comEmpresa } from '@/lib/banco'
import { data, hoje, numero } from '@/lib/formato'
import { listarEtapas } from '@/lib/obra'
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
  const etapas = await comEmpresa(u, (q) => listarEtapas(q, obra.id))
  const edita = pode(u, 'obras'), dia = hoje()
  const total = etapas.reduce((s, e) => s + e.peso, 0)
  return (
    <section className="folha">
      <h2>Etapas</h2>
      <p className="suave">{edita ? 'Atualize o avanço toda semana: é dele que sai a previsão de entrega. ' : ''}O peso é a fatia que a etapa representa do trabalho total, e o traço marca onde ela deveria estar hoje.</p>
      {etapas.length ? <ul className="etapas">{etapas.map((e) => {
        const plano = progressoPlanejado(obra, [e], dia)
        const atrasada = e.progresso < plano - 10
        return (
          <li key={e.id}>
            <div className="etapa">
              <div><h3>{e.nome}</h3><p className="suave pequeno num">{data(e.inicio_previsto)} a {data(e.fim_previsto)}, {numero(Math.round((e.peso / total) * 100))}% da obra</p></div>
              <div className="barra"><span style={{ width: `${e.progresso}%` }} />{plano > 0 && plano < 100 && <i style={{ left: `${plano}%` }} />}</div>
              <strong className="num dir">{numero(e.progresso)}%</strong>
            </div>
            {atrasada && <div><span className="selo ruim">Deveria estar em {Math.round(plano)}%</span></div>}
            {edita && <details><summary className="pequeno">Atualizar</summary>
              <Formulario acao={editarEtapa} botao="Salvar">
                <input type="hidden" name="etapa_id" value={e.id} />
                <div className="campos"><label>Quanto está pronto (%)<input name="progresso" inputMode="decimal" required defaultValue={br(e.progresso)} /></label><Campos e={e} inicio="" fim="" /></div>
              </Formulario>
              <BotaoConfirmar acao={excluirEtapa} campos={{ etapa_id: e.id }} texto="Excluir etapa" pergunta={`Excluir a etapa ${e.nome}?`} />
            </details>}
          </li>)
      })}</ul> : <p className="suave">Sem etapas, não dá para prever a entrega. Adicione a primeira.</p>}
      {edita && <details open={!etapas.length}><summary>Adicionar etapa</summary>
        <Formulario acao={criarEtapa} botao="Adicionar etapa" limpar><input type="hidden" name="obra_id" value={obra.id} /><div className="campos"><Campos inicio={obra.inicio} fim={obra.fim_previsto} /></div></Formulario>
      </details>}
    </section>
  )
}
