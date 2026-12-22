import { criarLancamento, excluirLancamento } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Barras } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dinheiro, hoje } from '@/lib/formato'
import { CATEGORIAS } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

export default async function Dinheiro({ params }: PropsObra) {
  await exigir('financeiro')
  const { u, obra } = await obraDaPagina((await params).id)
  const dia = hoje()
  const { somas, compras, lista } = await comEmpresa(u, async (q) => ({
    somas: await q('select tipo, categoria, sum(valor_centavos)::bigint as total from lancamentos where obra_id = $1 group by 1, 2', [obra.id]),
    compras: (await q('select coalesce(sum(total_centavos), 0)::bigint as total from movimentos where obra_id = $1', [obra.id]))[0].total as number,
    lista: await q(`select l.*, p.nome as autor from lancamentos l left join usuarios p on p.id = l.autor_id where obra_id = $1 order by data desc, l.criado_em desc limit 100`, [obra.id]),
  }))
  const nome = (c: string) => CATEGORIAS[c as keyof typeof CATEGORIAS] ?? c
  const entrou = somas.filter((s) => s.tipo === 'aporte').reduce((t, s) => t + s.total, 0)
  const gastos = somas.filter((s) => s.tipo === 'gasto').map((s) => ({ nome: nome(s.categoria) as string, valor: s.total as number }))
  if (compras) gastos.push({ nome: 'Material (compras lançadas)', valor: compras })
  gastos.sort((a, b) => b.valor - a.valor)
  const saiu = gastos.reduce((t, g) => t + g.valor, 0)

  return (
    <>
      <section className="folha resumo">
        <div><h2>Entrou</h2><p className="medio">{dinheiro(entrou)}</p></div>
        <div><h2>Saiu</h2><p className="medio">{dinheiro(saiu)}</p></div>
        <div><h2>No caixa</h2><p className="medio">{dinheiro(entrou - saiu)}</p></div>
      </section>
      <div className="duas">
        <section className="folha"><h2>Para onde foi o dinheiro</h2>{gastos.length ? <Barras itens={gastos} /> : <p className="suave">Nenhum gasto lançado.</p>}</section>
        <section className="folha"><h2>Lançar</h2>
          <Formulario acao={criarLancamento} botao="Lançar" limpar>
            <input type="hidden" name="obra_id" value={obra.id} />
            <div className="campos">
              <label>Tipo<select name="tipo"><option value="gasto">Gasto</option><option value="aporte">Entrada de dinheiro</option></select></label>
              <label>Categoria do gasto<select name="categoria">{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="toda">Descrição<input name="descricao" required maxLength={200} placeholder="Folha da equipe, março" /></label>
              <label>Valor (R$)<input name="valor" inputMode="decimal" required /></label>
              <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
            </div>
            <p className="suave pequeno">Compra de material da lista entra pela aba Materiais e já soma aqui.</p>
          </Formulario>
        </section>
      </div>
      <section className="folha"><h2>Lançamentos</h2>
        {lista.length ? <div className="rolagem"><table>
          <thead><tr><th>Data</th><th>Descrição</th><th className="dir">Valor</th><th /></tr></thead>
          <tbody>{lista.map((l) => (
            <tr key={l.id}><td>{data(l.data)}</td>
              <td>{l.descricao}<div className="suave pequeno">{[l.tipo === 'aporte' ? 'Entrada' : nome(l.categoria), l.autor].filter(Boolean).join(', ')}</div></td>
              <td className="dir">{l.tipo === 'aporte' ? '+ ' : '− '}{dinheiro(l.valor_centavos)}</td>
              <td className="dir"><BotaoConfirmar acao={excluirLancamento} campos={{ lancamento_id: l.id }} texto="Excluir" pergunta={`Excluir "${l.descricao}"?`} /></td></tr>))}
          </tbody></table></div> : <p className="suave">Lance a primeira entrada ou gasto acima.</p>}
      </section>
    </>
  )
}
