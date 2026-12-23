import { notFound } from 'next/navigation'
import { comprarDaCotacao, excluirCotacao, excluirProposta, salvarProposta } from '@/acoes/gestao'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina } from '@/componentes/pagina-obra'
import { PedirPreco } from '@/componentes/pedir-preco'
import { Cabecalho, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { compararPropostas, MAX_PROPOSTAS, pedidoDeCotacao, type ItemCotado, type Proposta } from '@/lib/cotacao'
import { data, dinheiro, hoje, plural, quantidade } from '@/lib/formato'
import { ehUuid } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

type Loja = Proposta & { condicao: string }
type Item = ItemCotado & { comprado_de: string | null }
const br = (n: number, casas = 2) => n.toFixed(casas).replace(/(,|\.)?0+$/, (z) => (z.length > 2 ? '' : z)).replace('.', ',')
/** Preço por unidade com as casas necessárias para voltar ao mesmo total. */
const unitario = (total: number, qtd: number) => {
  for (const casas of [2, 3, 4, 6]) if (Math.round(Number((total / 100 / qtd).toFixed(casas)) * qtd * 100) === total) return br(total / 100 / qtd, casas)
  return br(total / 100 / qtd, 9)
}

const Campos = ({ itens, p }: { itens: Item[]; p?: Loja }) => <>
  <div className="campos">
    <label className="toda">Loja<input name="fornecedor" required maxLength={120} defaultValue={p?.fornecedor} /></label>
    <label>Frete (R$)<input name="frete" inputMode="decimal" defaultValue={p?.frete_centavos ? br(p.frete_centavos / 100) : ''} placeholder="0" /></label>
    <label>Prazo e pagamento<input name="condicao" maxLength={200} defaultValue={p?.condicao} placeholder="5 dias, 28 dias no boleto" /></label>
  </div>
  <p className="suave pequeno">Preço por unidade. Deixe em branco o que a loja não tem.</p>
  <ul className="cotar">{itens.map((i) => (
    <li key={i.id}><label htmlFor={`p${p?.id ?? ''}${i.id}`}><strong>{i.nome}</strong><span className="suave pequeno">{quantidade(i.quantidade, i.unidade)}</span></label>
      <span className="medida"><input id={`p${p?.id ?? ''}${i.id}`} name={`p_${i.id}`} inputMode="decimal" placeholder={`R$ por ${i.unidade}`} defaultValue={p?.precos[i.id] ? unitario(p.precos[i.id], i.quantidade) : ''} /></span></li>))}</ul>
</>

export default async function Cotacao({ params }: { params: Promise<{ id: string; cotacao: string }> }) {
  await exigir('financeiro')
  const { id, cotacao } = await params
  const { u, obra } = await obraDaPagina(id)
  if (!ehUuid(cotacao)) notFound()
  const { c, itens, lojas } = await comEmpresa(u, async (q) => ({
    c: (await q('select id, titulo, criado_em::date as data from cotacoes where id = $1 and obra_id = $2', [cotacao, obra.id]))[0],
    itens: await q<Item>(`select i.id, m.nome, m.unidade, i.quantidade, v.fornecedor as comprado_de from cotacao_itens i join materiais m on m.id = i.material_id left join movimentos v on v.id = i.movimento_id
                           where i.cotacao_id = $1 and i.obra_id = $2 order by m.nome, i.id`, [cotacao, obra.id]),
    lojas: await q<Loja>(`select p.id, p.fornecedor, p.frete_centavos, p.condicao, coalesce((select jsonb_object_agg(v.item_id, v.total_centavos) from proposta_precos v where v.proposta_id = p.id), '{}') as precos
                            from propostas p where p.cotacao_id = $1 and p.obra_id = $2 order by p.criado_em, p.id`, [cotacao, obra.id]),
  }))
  if (!c) notFound()
  const abertos = itens.filter((i) => i.comprado_de === null)
  const r = compararPropostas(abertos, lojas), nome = (id: string) => lojas.find((p) => p.id === id)!.fornecedor
  const dia = hoje(), melhor = r.dividida?.total ?? r.unica?.total
  const hiddens = <input type="hidden" name="cotacao_id" value={c.id} />

  return (
    <>
      <Cabecalho titulo={c.titulo} sub={`Cotação de ${data(c.data)} · ${obra.nome}`}>
        <PedirPreco texto={pedidoDeCotacao(abertos.length ? abertos : itens, obra.endereco)} />
        {lojas.length < MAX_PROPOSTAS && <Janela botao="Adicionar loja" titulo="Preços da loja"><Formulario acao={salvarProposta} botao="Salvar preços" limpar>{hiddens}<Campos itens={itens} /></Formulario></Janela>}
      </Cabecalho>

      {!lojas.length ? <section className="folha"><h2>Como funciona</h2><p className="suave">Toque em “Pedir preço” e mande a lista para três lojas. Quando responderem, use “Adicionar loja” e digite os preços. O sistema mostra onde sai mais barato, já com o frete.</p></section>
        : abertos.length > 0 && <section className="folha"><h2>Melhor compra</h2>
          {r.dividida ? <><p>Dividindo entre {r.dividida.lojas.length} lojas sai <strong className="num">{dinheiro(r.dividida.total)}</strong> com frete{r.unica ? `, ${dinheiro(r.unica.total - r.dividida.total)} a menos que tudo em ${nome(r.unica.id)}` : ''}.</p>
            <ul className="lista">{r.dividida.lojas.map((l) => <li key={l.id}><strong>{nome(l.id)}</strong>: {l.itens.map((i) => itens.find((x) => x.id === i)!.nome).join(', ')}</li>)}</ul></>
            : r.unica ? <p>Tudo em <strong>{nome(r.unica.id)}</strong> sai <strong className="num">{dinheiro(r.unica.total)}</strong> com frete.</p>
            : <p className="suave">Ainda falta preço de algum material em todas as lojas, então não dá para fechar a conta completa.</p>}
          {r.economia > 0 && <Status tom="bom">Economia de {dinheiro(r.economia)} em relação à loja mais cara</Status>}
          {lojas.length < 3 && melhor !== undefined && <p className="suave pequeno">Com três lojas a comparação fica mais segura.</p>}
        </section>}

      <section className="folha tabela"><h2>Comparação</h2>
        <div className="rolagem"><table>
          <thead><tr><th>Material</th>{lojas.map((p) => <th key={p.id} className="dir">{p.fornecedor}</th>)}</tr></thead>
          <tbody>
            {itens.map((i) => <tr key={i.id}><td><strong>{i.nome}</strong><div className="suave pequeno">{quantidade(i.quantidade, i.unidade)}</div>{i.comprado_de !== null && <Status tom="bom">Comprado{i.comprado_de && ` em ${i.comprado_de}`}</Status>}</td>
              {lojas.map((p) => { const t = p.precos[i.id]; return <td key={p.id} className="dir mono">{t ? <><span className={lojas.length > 1 && t === r.menor[i.id] ? 't-bom' : ''}>{dinheiro(t)}</span><div className="suave pequeno">R$ {unitario(t, i.quantidade)} por {i.unidade}</div></> : <span className="suave">não tem</span>}</td> })}</tr>)}
            {lojas.length > 0 && <>
              <tr><td>Frete</td>{lojas.map((p) => <td key={p.id} className="dir mono">{dinheiro(p.frete_centavos)}</td>)}</tr>
              <tr><td><strong>Total com frete</strong>{abertos.length < itens.length && <div className="suave pequeno">do que ainda não foi comprado</div>}</td>{r.linhas.map((l) => <td key={l.id} className="dir mono"><strong>{dinheiro(l.total)}</strong>{l.faltam > 0 && <div className="t-atencao pequeno">sem {plural(l.faltam, 'item', 'itens')}</div>}</td>)}</tr>
              <tr><td>Prazo e pagamento</td>{lojas.map((p) => <td key={p.id} className="dir">{p.condicao || <span className="suave">não informado</span>}</td>)}</tr>
              <tr><td />{lojas.map((p) => {
                const compraveis = abertos.filter((i) => p.precos[i.id]), indicados = r.dividida ? r.dividida.lojas.find((l) => l.id === p.id)?.itens ?? [] : null
                return <td key={p.id} className="dir"><div className="acoes fim">
                  {compraveis.length > 0 && <Janela botao="Comprar" titulo={`Comprar em ${p.fornecedor}`}>
                    <Formulario acao={comprarDaCotacao} botao="Lançar compra">
                      <input type="hidden" name="proposta_id" value={p.id} />
                      <div className="formulario junto">{compraveis.map((i) => <label key={i.id} className="caixa"><input type="checkbox" name={`i_${i.id}`} defaultChecked={!indicados?.length || indicados.includes(i.id)} />{i.nome}, {quantidade(i.quantidade, i.unidade)}: {dinheiro(p.precos[i.id])}</label>)}</div>
                      <div className="campos">
                        <label>Frete (R$)<input name="frete" inputMode="decimal" required defaultValue={br(p.frete_centavos / 100)} /></label>
                        <label>Data da compra<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
                        <label>Vencimento do boleto (se for a prazo)<input name="vencimento" type="date" min={dia} /></label>
                      </div>
                      <p className="suave pequeno">Entra em Materiais e no estoque. O frete é dividido entre os itens. Se já foi pago em outra compra desta loja, deixe zero.</p>
                    </Formulario>
                  </Janela>}
                  <Janela botao="Editar" titulo={`Preços de ${p.fornecedor}`} className="linkbotao">
                    <Formulario acao={salvarProposta} botao="Salvar preços">{hiddens}<input type="hidden" name="proposta_id" value={p.id} /><Campos itens={itens} p={p} /></Formulario>
                    <div><BotaoConfirmar acao={excluirProposta} campos={{ proposta_id: p.id }} texto="Excluir loja" pergunta={`Tirar ${p.fornecedor} desta cotação?`} /></div>
                  </Janela></div></td>
              })}</tr></>}
          </tbody>
        </table></div>
      </section>
      <div><BotaoConfirmar acao={excluirCotacao} campos={{ cotacao_id: c.id }} texto="Excluir cotação" pergunta="Excluir esta cotação? As compras já lançadas continuam em Materiais." /></div>
    </>
  )
}
