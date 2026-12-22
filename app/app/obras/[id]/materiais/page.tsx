import { criarMaterial, editarMaterial, excluirMaterial, excluirMovimento, lancarCompra, lancarUso } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { comEmpresa } from '@/lib/banco'
import { aComprar, data, dinheiro, dinheiroCurto, hoje, numero, plural, quantidade } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import type { AnaliseMaterial, Etapa } from '@/lib/previsao'

const br = (n: number) => String(n).replace('.', ',')

const Campos = ({ m, etapas }: { m?: AnaliseMaterial; etapas: Etapa[] }) => (
  <div className="campos">
    <label>Material<input name="nome" required maxLength={120} defaultValue={m?.nome} placeholder="Cimento 50 kg" /></label>
    <label>Unidade<input name="unidade" required maxLength={20} list="unidades" defaultValue={m?.unidade} placeholder="saco" /></label>
    <label>Quantidade prevista<input name="qtd_prevista" inputMode="decimal" required defaultValue={m && br(m.qtd_prevista)} /></label>
    <label>Preço previsto (R$)<input name="preco_previsto" inputMode="decimal" required defaultValue={m && br(m.preco_previsto_centavos / 100)} /></label>
    <label>Etapa em que é usado
      <select name="etapa_id" defaultValue={m?.etapa_id ?? ''}><option value="">Obra toda</option>{etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>
    </label>
  </div>
)

export default async function Materiais({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const valores = pode(u, 'financeiro'), edita = pode(u, 'obras'), dia = hoje()
  const { analise, etapas, movimentos } = await comEmpresa(u, async (q) => ({
    ...(await analisarObra(q, obra)),
    movimentos: await q(
      `select v.id, v.tipo, v.quantidade, v.total_centavos, v.fornecedor, v.data, m.nome, m.unidade, p.nome as autor
         from movimentos v join materiais m on m.id = v.material_id left join usuarios p on p.id = v.autor_id
        where v.obra_id = $1 ${valores ? '' : `and v.tipo <> 'compra'`} order by v.data desc, v.criado_em desc limit 40`, [obra.id]),
  }))
  const lista = analise.materiais
  const opcoes = lista.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.etapa && `, ${m.etapa}`} ({quantidade(m.estoque, m.unidade)} em estoque)</option>)

  return (
    <>
      <datalist id="unidades">{['saco', 'un', 'm²', 'm³', 'm', 'kg', 'barra', 'rolo', 'lata', 'litro', 'milheiro'].map((x) => <option key={x} value={x} />)}</datalist>
      {lista.length > 0 && (
        <div className="pares">
          <section className="folha"><h2>Lançar uso ou perda</h2>
            <Formulario acao={lancarUso} botao="Lançar" limpar>
              <label>Material<select name="material_id">{opcoes}</select></label>
              <div className="campos">
                <label>O que houve<select name="tipo"><option value="consumo">Usado na obra</option><option value="perda">Quebrou ou estragou</option></select></label>
                <label>Quantidade<input name="quantidade" inputMode="decimal" required /></label>
                <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
              </div>
            </Formulario>
          </section>
          {valores && <section className="folha"><h2>Lançar compra</h2>
            <Formulario acao={lancarCompra} botao="Lançar compra" limpar>
              <label>Material<select name="material_id">{opcoes}</select></label>
              <div className="campos">
                <label>Quantidade<input name="quantidade" inputMode="decimal" required /></label>
                <label>Valor total pago (R$)<input name="total" inputMode="decimal" required /></label>
                <label>Fornecedor<input name="fornecedor" maxLength={120} /></label>
                <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
              </div>
            </Formulario>
          </section>}
        </div>
      )}

      <section className="folha">
        <h2>Lista de materiais</h2>
        {lista.length ? (
          <div className="rolagem"><table>
            <thead><tr><th>Material</th><th className="dir">Previsto</th><th className="dir">Usado</th><th className="dir">Estoque</th><th className="dir">Falta comprar</th>{valores && <th className="dir">Custo do que falta</th>}</tr></thead>
            <tbody>{lista.map((m) => (
              <tr key={m.id}>
                <td>
                  <strong>{m.nome}</strong>
                  <div className="suave pequeno">{m.etapa ?? 'Obra toda'}{m.dias_de_estoque !== null && `, estoque para ${plural(m.dias_de_estoque, 'dia', 'dias')}`}</div>
                  {m.fator !== null && m.fator > 1.1 && <span className="selo medio">{numero(Math.round((m.fator - 1) * 100))}% além do previsto</span>}
                  {m.uso_nao_lancado && <span className="selo medio">Lance o uso</span>}
                  {edita && <details><summary className="pequeno">Editar</summary>
                    <Formulario acao={editarMaterial} botao="Salvar" tipo="discreto"><input type="hidden" name="material_id" value={m.id} /><Campos m={m} etapas={etapas} /></Formulario>
                    <BotaoConfirmar acao={excluirMaterial} campos={{ material_id: m.id }} texto="Excluir material" pergunta={`Excluir ${m.nome} da lista?`} />
                  </details>}
                </td>
                <td className="dir">{quantidade(m.qtd_prevista, m.unidade)}</td>
                <td className="dir">{numero(m.consumido)}{m.perdido > 0 && <div className="suave pequeno">+ {numero(m.perdido)} de perda</div>}</td>
                <td className="dir">{numero(m.estoque)}</td>
                <td className="dir"><strong>{aComprar(m.falta_comprar, m.unidade)}</strong></td>
                {valores && <td className="dir">{dinheiroCurto(m.custo_falta_centavos)}<div className="suave pequeno">{dinheiro(m.preco)} por {m.unidade}</div></td>}
              </tr>))}
            </tbody>
          </table></div>
        ) : <p className="suave">A lista está vazia. {edita ? 'Adicione o primeiro material abaixo ou use a calculadora para levantar as quantidades.' : 'O engenheiro ainda não montou a lista.'}</p>}
        {edita && <details open={!lista.length}><summary>Adicionar material</summary>
          <Formulario acao={criarMaterial} botao="Adicionar" limpar><input type="hidden" name="obra_id" value={obra.id} /><Campos etapas={etapas} /></Formulario>
        </details>}
      </section>

      {movimentos.length > 0 && <section className="folha">
        <h2>Últimos lançamentos</h2>
        <div className="rolagem"><table>
          <thead><tr><th>Data</th><th>Material</th><th>Lançamento</th><th className="dir">Quantidade</th>{valores && <><th className="dir">Valor</th><th /></>}</tr></thead>
          <tbody>{movimentos.map((v) => (
            <tr key={v.id}>
              <td>{data(v.data)}</td><td>{v.nome}</td>
              <td>{{ compra: 'Compra', consumo: 'Uso', perda: 'Perda' }[v.tipo as 'compra']}<div className="suave pequeno">{[v.fornecedor, v.autor].filter(Boolean).join(', ')}</div></td>
              <td className="dir">{quantidade(v.quantidade, v.unidade)}</td>
              {valores && <><td className="dir">{v.total_centavos !== null && dinheiro(v.total_centavos)}</td>
                <td className="dir"><BotaoConfirmar acao={excluirMovimento} campos={{ movimento_id: v.id }} texto="Excluir" pergunta="Excluir este lançamento?" /></td></>}
            </tr>))}
          </tbody>
        </table></div>
      </section>}
    </>
  )
}
