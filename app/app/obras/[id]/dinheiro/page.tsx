import { criarLancamento, excluirLancamento, excluirMovimento } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Barras, Cabecalho, Indicador, Meses, type Mes } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dinheiro, dinheiroCurto, hoje } from '@/lib/formato'
import { analisarObra, CATEGORIAS } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

/** Os últimos `n` meses, do mais antigo ao atual, como "AAAA-MM". */
const ultimosMeses = (dia: string, n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - n + i, 1)).toISOString().slice(0, 7))

export default async function Dinheiro({ params }: PropsObra) {
  await exigir('financeiro')
  const { u, obra } = await obraDaPagina((await params).id)
  const dia = hoje()
  const { analise, somas, compras, porMes, lista } = await comEmpresa(u, async (q) => ({
    analise: (await analisarObra(q, obra)).analise,
    somas: await q('select tipo, categoria, sum(valor_centavos)::bigint as total from lancamentos where obra_id = $1 group by 1, 2', [obra.id]),
    compras: (await q('select coalesce(sum(total_centavos), 0)::bigint as total from movimentos where obra_id = $1', [obra.id]))[0].total as number,
    porMes: await q<Mes>(
      `select to_char(data, 'YYYY-MM') as mes, coalesce(sum(valor) filter (where entrada), 0)::bigint as entrou, coalesce(sum(valor) filter (where not entrada), 0)::bigint as saiu
         from (select data, valor_centavos as valor, tipo = 'aporte' as entrada from lancamentos where obra_id = $1
               union all select data, total_centavos, false from movimentos where obra_id = $1 and tipo = 'compra') x group by 1`, [obra.id]),
    lista: await q(
      `select x.*, p.nome as autor from (
         select id, tipo, categoria, descricao, valor_centavos as valor, data, criado_em, autor_id from lancamentos where obra_id = $1
         union all
         select v.id, 'compra', v.fornecedor, m.nome, v.total_centavos, v.data, v.criado_em, v.autor_id from movimentos v join materiais m on m.id = v.material_id where v.obra_id = $1 and v.tipo = 'compra'
       ) x left join usuarios p on p.id = x.autor_id order by x.data desc, x.criado_em desc limit 100`, [obra.id]),
  }))
  const nome = (c: string) => CATEGORIAS[c as keyof typeof CATEGORIAS] ?? c
  const origem = (l: { [k: string]: any }) => (l.tipo === 'aporte' ? 'Entrada' : l.tipo === 'compra' ? l.categoria || 'Compra de material' : nome(l.categoria))
  const entrou = somas.filter((s) => s.tipo === 'aporte').reduce((t, s) => t + s.total, 0)
  const gastos = somas.filter((s) => s.tipo === 'gasto').map((s) => ({ nome: nome(s.categoria) as string, valor: s.total as number }))
  if (compras) gastos.push({ nome: 'Material (compras lançadas)', valor: compras })
  gastos.sort((a, b) => b.valor - a.valor)
  const saiu = gastos.reduce((t, g) => t + g.valor, 0)
  const meses = ultimosMeses(dia, 6).map((mes) => porMes.find((m) => m.mes === mes) ?? { mes, entrou: 0, saiu: 0 })

  return (
    <>
      <Cabecalho titulo="Dinheiro" sub={obra.nome}>
        <Janela botao="Novo lançamento">
          <Formulario acao={criarLancamento} botao="Lançar" limpar>
            <input type="hidden" name="obra_id" value={obra.id} />
            <div className="campos">
              <label>Tipo<select name="tipo"><option value="gasto">Gasto</option><option value="aporte">Entrada de dinheiro</option></select></label>
              <label>Categoria do gasto<select name="categoria">{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="toda">Descrição<input name="descricao" required maxLength={200} placeholder="Folha da equipe, março" /></label>
              <label>Valor (R$)<input name="valor" inputMode="decimal" required /></label>
              <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
            </div>
            <p className="suave pequeno">Compra de material da lista entra por Materiais e já soma aqui.</p>
          </Formulario>
        </Janela>
      </Cabecalho>

      <div className="indicadores menor">
        <Indicador rotulo="Entrou" valor={dinheiroCurto(entrou)} tom={entrou ? 'bom' : undefined} />
        <Indicador rotulo="Saiu" valor={dinheiroCurto(saiu)} />
        <Indicador rotulo="Caixa" valor={dinheiroCurto(entrou - saiu)} tom={entrou < saiu ? 'ruim' : undefined} />
        <Indicador rotulo="Custo final projetado" valor={dinheiroCurto(analise.custo_final_centavos)} tom={obra.orcamento_centavos && analise.desvio_centavos > 0 ? 'atencao' : undefined} />
      </div>

      <div className="duas">
        <section className="folha"><h2>Entradas e saídas por mês</h2><Meses meses={meses} /></section>
        <section className="folha"><h2>Para onde foi o dinheiro</h2>{gastos.length ? <Barras itens={gastos} /> : <p className="suave">Nenhum gasto lançado.</p>}</section>
      </div>

      <section className="folha"><h2>Últimos lançamentos</h2>
        {lista.length ? <ul className="extrato">{lista.map((l) => (
          <li key={l.id}>
            <div><h3>{l.descricao}</h3><p className="suave pequeno">{[data(l.data), origem(l), l.autor].filter(Boolean).join(' · ')}</p></div>
            <div className="dir"><span className={`mono ${l.tipo === 'aporte' ? 't-bom' : ''}`}>{l.tipo === 'aporte' ? '+ ' : '− '}{dinheiro(l.valor)}</span>
              <div>{l.tipo === 'compra' ? <BotaoConfirmar acao={excluirMovimento} campos={{ movimento_id: l.id }} texto="Excluir" pergunta={`Excluir a compra de ${l.descricao}? O estoque também muda.`} />
                : <BotaoConfirmar acao={excluirLancamento} campos={{ lancamento_id: l.id }} texto="Excluir" pergunta={`Excluir "${l.descricao}"?`} />}</div></div>
          </li>))}</ul> : <p className="suave">Nada lançado ainda. Comece em “Novo lançamento”.</p>}
      </section>
    </>
  )
}
