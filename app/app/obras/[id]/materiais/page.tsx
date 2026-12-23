import Link from 'next/link'
import { criarMaterial, editarMaterial, excluirMaterial, excluirMovimento, lancarCompra, lancarUso } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Duracao, emAlerta, Indicador, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { aComprar, data, dinheiro, dinheiroCurto, hoje, numero, plural, quantidade } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { compararCompras, type AnaliseMaterial, type Etapa } from '@/lib/previsao'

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
  const { analise, etapas, movimentos, perdas } = await comEmpresa(u, async (q) => ({
    ...(await analisarObra(q, obra)),
    movimentos: await q(
      `select v.id, v.tipo, v.quantidade, v.total_centavos, v.fornecedor, v.data, m.nome, m.unidade, p.nome as autor
         from movimentos v join materiais m on m.id = v.material_id left join usuarios p on p.id = v.autor_id
        where v.obra_id = $1 ${valores ? '' : `and v.tipo <> 'compra'`} order by v.data desc, v.criado_em desc limit 40`, [obra.id]),
    perdas: await q(`select material_id, sum(quantidade) as total from movimentos where obra_id = $1 and tipo = 'perda' and data >= date_trunc('month', $2::date) group by 1`, [obra.id, dia]),
  }))
  const lista = analise.materiais
  const opcoes = lista.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.etapa && `, ${m.etapa}`} ({quantidade(m.estoque, m.unidade)} em estoque)</option>)

  const alerta = lista.filter(emAlerta).length, comprar = lista.filter((m) => m.falta_comprar > 0)
  const semPreco = comprar.filter((m) => !m.preco).length
  // Do maior aumento em reais para a maior queda.
  const precos = valores ? lista.flatMap((m) => { const v = compararCompras(...m.compras); return v ? [{ m, v }] : [] }).sort((x, y) => y.v.diferenca_centavos - x.v.diferenca_centavos) : []
  const perdido = perdas.reduce((s, p) => s + p.total * (lista.find((m) => m.id === p.material_id)?.preco ?? 0), 0)

  return (
    <>
      <datalist id="unidades">{['saco', 'un', 'm²', 'm³', 'm', 'kg', 'barra', 'rolo', 'lata', 'litro', 'milheiro'].map((x) => <option key={x} value={x} />)}</datalist>
      <Cabecalho titulo="Materiais" sub={obra.nome}>
        {edita && <Janela botao="Adicionar material" tipo="discreto">
          <Formulario acao={criarMaterial} botao="Adicionar" limpar><input type="hidden" name="obra_id" value={obra.id} /><Campos etapas={etapas} /></Formulario>
        </Janela>}
        {lista.length > 0 && <Janela botao="Lançar uso" titulo="Lançar uso ou perda" tipo={valores ? 'discreto' : ''}>
          <Formulario acao={lancarUso} botao="Lançar" limpar>
            <label>Material<select name="material_id">{opcoes}</select></label>
            <div className="campos">
              <label>O que houve<select name="tipo"><option value="consumo">Usado na obra</option><option value="perda">Quebrou ou estragou</option></select></label>
              <label>Quantidade<input name="quantidade" inputMode="decimal" required /></label>
              <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
            </div>
          </Formulario>
        </Janela>}
        {valores && <Link className="botao discreto" href={`/app/obras/${obra.id}/nota`}>Ler nota</Link>}
        {lista.length > 0 && valores && <Janela botao="Registrar compra">
          <Formulario acao={lancarCompra} botao="Lançar compra" limpar>
            <label>Material<select name="material_id">{opcoes}</select></label>
            <div className="campos">
              <label>Quantidade<input name="quantidade" inputMode="decimal" required /></label>
              <label>Valor total pago (R$)<input name="total" inputMode="decimal" required /></label>
              <label>Fornecedor<input name="fornecedor" maxLength={120} /></label>
              <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
              <label className="toda">Vencimento do boleto (só se for a prazo)<input name="vencimento" type="date" /></label>
            </div>
          </Formulario>
        </Janela>}
      </Cabecalho>

      {lista.length > 0 && <div className="indicadores menor">
        {valores ? <>
          <Indicador rotulo="Falta comprar" valor={dinheiroCurto(analise.custo_material_falta_centavos)} />
          <Indicador rotulo="Perda no mês" valor={dinheiroCurto(perdido)} tom={perdido > 0 ? 'atencao' : undefined} />
        </> : <>
          <Indicador rotulo="Itens a comprar" valor={comprar.length} />
          <Indicador rotulo="Itens com perda no mês" valor={perdas.length} tom={perdas.length ? 'atencao' : undefined} />
        </>}
        <Indicador rotulo="Itens em alerta" valor={`${alerta} de ${lista.length}`} tom={alerta ? 'ruim' : undefined} />
      </div>}
      {valores && semPreco > 0 && <p className="aviso erro">{plural(semPreco, 'item sem preço', 'itens sem preço')}: o total que falta comprar está incompleto. Informe o preço em Editar.</p>}

      {lista.length ? (
        <section className="folha tabela" aria-label="Lista de materiais">
          <div className="rolagem"><table className="cartoes">
            <thead><tr><th>Material</th><th className="dir">Previsto</th><th className="dir">Comprado</th><th className="dir">Usado</th><th className="dir">Perdido</th><th className="dir">Falta</th><th>Estoque dura</th></tr></thead>
            <tbody>{lista.map((m) => (
              <tr key={m.id}>
                <td>
                  <strong>{m.nome}</strong>
                  <div className="suave pequeno">{m.etapa ?? 'Obra toda'}{valores && `, ${dinheiro(m.preco)} por ${m.unidade}`}</div>
                  {m.fator !== null && m.fator > 1.1 && <Status tom="atencao">{numero(Math.round((m.fator - 1) * 100))}% além do previsto</Status>}
                  {m.uso_nao_lancado && <Status tom="atencao">Lance o uso</Status>}
                  {edita && <div><Janela botao="Editar" titulo={`Editar ${m.nome}`} className="linkbotao">
                    <Formulario acao={editarMaterial} botao="Salvar"><input type="hidden" name="material_id" value={m.id} /><Campos m={m} etapas={etapas} /></Formulario>
                    <div><BotaoConfirmar acao={excluirMaterial} campos={{ material_id: m.id }} texto="Excluir material" pergunta={`Excluir ${m.nome} da lista?`} /></div>
                  </Janela></div>}
                </td>
                <td data-rotulo="Previsto" className="dir mono">{quantidade(m.qtd_prevista, m.unidade)}</td>
                <td data-rotulo="Comprado" className="dir mono">{numero(m.comprado)}</td>
                <td data-rotulo="Usado" className="dir mono">{numero(m.consumido)}</td>
                <td data-rotulo="Perdido" className="dir mono">{m.perdido > 0 ? <span className="t-atencao">{numero(m.perdido)}</span> : '0'}</td>
                <td data-rotulo="Falta" className="dir mono">{m.falta_comprar > 0 ? aComprar(m.falta_comprar, m.unidade) : '0'}{valores && m.falta_comprar > 0 && <div className="suave pequeno">{dinheiroCurto(m.custo_falta_centavos)}</div>}</td>
                <td data-rotulo="Estoque dura" className="fixo"><Duracao m={m} /><div className="suave pequeno">tem {quantidade(m.estoque, m.unidade)}</div></td>
              </tr>))}
            </tbody>
          </table></div>
        </section>
      ) : <section className="folha"><h2>A lista está vazia</h2><p className="suave">{edita ? 'Adicione o primeiro material ou use a calculadora para levantar as quantidades.' : 'O engenheiro ainda não montou a lista.'}</p></section>}

      {precos.length > 0 && <section className="folha tabela">
        <h2>Comparativo de preços</h2>
        <p className="suave pequeno">Preço por unidade nas duas últimas compras de cada material. A diferença é o que a última compra custou a mais ou a menos por causa do preço.</p>
        <div className="rolagem"><table className="cartoes">
          <thead><tr><th>Material</th><th className="dir">Compra anterior</th><th className="dir">Última compra</th><th>Preço</th><th className="dir">Diferença</th></tr></thead>
          <tbody>{precos.map(({ m, v }) => (
            <tr key={m.id}>
              <td><strong>{m.nome}</strong><div className="suave pequeno">por {m.unidade}</div></td>
              {[m.compras[1], m.compras[0]].map((c, i) => <td key={i} data-rotulo={i ? 'Última compra' : 'Compra anterior'} className="dir mono">{dinheiro(i ? v.depois : v.antes)}<div className="suave pequeno">{[data(c.data), c.fornecedor].filter(Boolean).join(', ')}</div></td>)}
              <td data-rotulo="Preço" className="fixo">{Math.abs(v.pct) < 1 ? <span className="suave">Igual</span> : <Status tom={v.pct >= 5 ? 'atencao' : v.pct > 0 ? 'neutro' : 'bom'}>{v.pct > 0 ? 'Subiu' : 'Baixou'} {numero(Math.round(Math.abs(v.pct) * 10) / 10)}%</Status>}</td>
              <td data-rotulo="Diferença" className="dir mono">{v.diferenca_centavos > 0 && '+'}{dinheiro(v.diferenca_centavos)}</td>
            </tr>))}
          </tbody>
        </table></div>
      </section>}

      {movimentos.length > 0 && <section className="folha tabela">
        <h2>Últimos lançamentos</h2>
        <div className="rolagem"><table>
          <thead><tr><th>Data</th><th>Material</th><th>Lançamento</th><th className="dir">Quantidade</th>{valores && <><th className="dir">Valor</th><th /></>}</tr></thead>
          <tbody>{movimentos.map((v) => (
            <tr key={v.id}>
              <td className="mono fixo">{data(v.data)}</td><td>{v.nome}</td>
              <td>{{ compra: 'Compra', consumo: 'Uso', perda: 'Perda' }[v.tipo as 'compra']}<div className="suave pequeno">{[v.fornecedor, v.autor].filter(Boolean).join(', ')}</div></td>
              <td className="dir mono">{quantidade(v.quantidade, v.unidade)}</td>
              {valores && <><td className="dir mono">{v.total_centavos !== null && dinheiro(v.total_centavos)}</td>
                <td className="dir"><BotaoConfirmar acao={excluirMovimento} campos={{ movimento_id: v.id }} texto="Excluir" pergunta="Excluir este lançamento?" /></td></>}
            </tr>))}
          </tbody>
        </table></div>
      </section>}
    </>
  )
}
