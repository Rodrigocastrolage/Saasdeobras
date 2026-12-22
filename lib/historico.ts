import type { Consulta } from '@/lib/banco'
import { dataISO } from '@/lib/acao'
import { dinheiro, numero, plural, quantidade } from '@/lib/formato'
import { CATEGORIAS, CLIMAS } from '@/lib/obra'
import { explicarVariacao, type Obra } from '@/lib/previsao'

export const FILTROS = { diario: 'Diário', material: 'Material', dinheiro: 'Dinheiro', avanco: 'Avanço' } as const
export type Assunto = keyof typeof FILTROS
export type Evento = {
  id: string; data: string; assunto: Assunto; titulo: string; detalhes: string[]
  valor?: string; tom?: 'bom' | 'atencao' | 'ruim'; aviso?: string; fotos?: string[]
}

const DIAS = 30, POR_DIA = 50

/** Endereço é digitável: o que não for filtro ou data conhecida é ignorado. */
export const lerFiltro = (p: Record<string, string | string[] | undefined>, valores: boolean) => ({
  ver: typeof p.ver === 'string' && Object.hasOwn(FILTROS, p.ver) && (valores || p.ver !== 'dinheiro') ? (p.ver as Assunto) : null,
  antes: dataISO.safeParse(p.antes).data ?? null,
})

/**
 * Tudo o que aconteceu na obra, do mais novo ao mais antigo, em páginas de 30 dias com registro.
 * Sem `valores` (perfil de campo) compras e lançamentos nem saem do banco.
 */
export async function listarHistoricoDaObra(q: Consulta, obra: Obra, { valores, ver, antes, hoje }: { valores: boolean; ver: Assunto | null; antes: string | null; hoje: string }) {
  const quer = (a: Assunto) => (!ver || ver === a) && (a !== 'dinheiro' || valores)
  const tipos = valores ? ['compra', 'consumo', 'perda'] : ['consumo', 'perda']
  const datas = (await q<{ data: string }>(
    `select data from (
       select data from diarios where obra_id = $1 and $3
       union select data from movimentos where obra_id = $1 and $4 and tipo = any($5)
       union select data from lancamentos where obra_id = $1 and $6
       union select data from (select data, base, progresso, lag(progresso) over (order by data) as antes from progresso_diario where obra_id = $1) p
              where $7 and (base or antes is distinct from progresso)
       union select inicio from obras where id = $1 and $7 and inicio <= $8::date
     ) x where $2::date is null or data < $2::date order by data desc limit ${DIAS + 1}`,
    [obra.id, antes, quer('diario'), quer('material'), tipos, quer('dinheiro'), quer('avanco'), hoje])).map((d) => d.data)
  const pagina = datas.slice(0, DIAS)
  if (!pagina.length) return { eventos: [], proxima: null }
  const faixa = [obra.id, pagina.at(-1), pagina[0]]
  const eventos: Evento[] = []
  // Dia com lançamento demais mostra os 50 mais novos e diz quantos ficaram de fora, para a página não pesar.
  const NO_DIA = 'row_number() over (partition by data order by criado_em desc, id) as n, count(*) over (partition by data) as no_dia'
  const resto = (l: { n: number; no_dia: number; data: string }, assunto: Assunto, onde: string) => {
    if (l.n === POR_DIA && l.no_dia > POR_DIA) eventos.push({ id: `${assunto}${l.data}`, data: l.data, assunto, titulo: `E mais ${numero(l.no_dia - POR_DIA)} neste dia`, detalhes: [onde] })
  }

  if (quer('avanco')) {
    const marcos = await q(
      `select * from (select data, progresso, base, lag(progresso) over (order by data) as antes from progresso_diario where obra_id = $1) p
        where data between $2 and $3 and (base or antes is distinct from progresso)`, faixa)
    for (const m of marcos) {
      const agora = `${numero(m.progresso)}%`
      eventos.push({
        id: `p${m.data}`, data: m.data, assunto: 'avanco', detalhes: [],
        ...(m.antes === null ? { titulo: m.progresso > 0 ? `Acompanhamento começou com ${agora} pronto` : 'Cronograma criado' }
          : m.base ? { titulo: 'Cronograma ajustado', detalhes: [`O avanço da obra ficou em ${agora}.`] }
          : { titulo: `Obra chegou a ${agora}`, detalhes: [`Antes estava em ${numero(m.antes)}%.`], tom: 'bom' as const }),
      })
    }
    if (pagina.includes(obra.inicio)) eventos.push({ id: 'inicio', data: obra.inicio, assunto: 'avanco', titulo: 'Início da obra', detalhes: [] })
  }

  if (quer('dinheiro')) {
    const lancamentos = await q(
      `select * from (select id, data, tipo, categoria, descricao, valor_centavos, ${NO_DIA} from lancamentos where obra_id = $1 and data between $2 and $3) l
        where n <= ${POR_DIA} order by data desc, n`, faixa)
    for (const l of lancamentos) {
      const entrada = l.tipo === 'aporte'
      eventos.push({
        id: l.id, data: l.data, assunto: 'dinheiro', titulo: l.descricao, valor: `${entrada ? '+' : '−'} ${dinheiro(l.valor_centavos)}`,
        detalhes: [entrada ? 'Entrada de dinheiro' : CATEGORIAS[l.categoria as keyof typeof CATEGORIAS] ?? l.categoria], tom: entrada ? 'bom' : undefined,
      })
      resto(l as never, 'dinheiro', 'Veja o total em Dinheiro.')
    }
  }

  if (quer('material') && valores) {
    // A compra anterior é procurada na obra toda, não só na página; compra grátis não serve de comparação.
    const compras = await q(
      `select c.*, m.nome, m.unidade from (
         select id, material_id, data, criado_em, quantidade, total_centavos, fornecedor,
                lag(data) over w as a_data, lag(quantidade) over w as a_quantidade, lag(total_centavos) over w as a_total, lag(fornecedor) over w as a_fornecedor, ${NO_DIA}
           from movimentos where obra_id = $1 and tipo = 'compra'
         window w as (partition by material_id, total_centavos > 0 order by data, criado_em, id desc)
       ) c join materiais m on m.id = c.material_id where c.data between $2 and $3 and c.n <= ${POR_DIA} order by c.data desc, c.n`, faixa)
    for (const c of compras) {
      const preco = c.a_data ? explicarVariacao(c.unidade, { data: c.data, quantidade: c.quantidade, total_centavos: c.total_centavos, fornecedor: c.fornecedor },
        { data: c.a_data, quantidade: c.a_quantidade, total_centavos: c.a_total, fornecedor: c.a_fornecedor }) : null
      eventos.push({
        id: c.id, data: c.data, assunto: 'material', titulo: `Compra de ${c.nome}`, valor: `− ${dinheiro(c.total_centavos)}`,
        detalhes: [[quantidade(c.quantidade, c.unidade), c.fornecedor].filter(Boolean).join(', ')],
        ...(preco && Math.abs(preco.pct) >= 5 && { tom: preco.pct > 0 ? 'atencao' as const : 'bom' as const, aviso: `Preço ${preco.resumo}` }),
      })
      resto(c as never, 'material', 'Veja o total comprado em Materiais.')
    }
  }
  if (quer('material')) {
    const usos = await q(
      `select v.data, v.tipo, v.material_id, m.nome, m.unidade, sum(v.quantidade) as total from movimentos v join materiais m on m.id = v.material_id
        where v.obra_id = $1 and v.tipo <> 'compra' and v.data between $2 and $3 group by 1, 2, 3, 4, 5 order by m.nome`, faixa)
    // Os usos do dia viram uma linha só; perda aparece separada, porque pede atenção.
    for (const dia of new Set(usos.map((v) => v.data as string))) {
      const do_dia = usos.filter((v) => v.data === dia), 
        listar = (l: typeof usos) => [...l.slice(0, POR_DIA).map((v) => `${v.nome}: ${quantidade(v.total, v.unidade)}`), ...(l.length > POR_DIA ? [`E mais ${numero(l.length - POR_DIA)} materiais`] : [])]
      const usado = do_dia.filter((v) => v.tipo === 'consumo'), perdido = do_dia.filter((v) => v.tipo === 'perda')
      if (usado.length) eventos.push({ id: `u${dia}`, data: dia, assunto: 'material', titulo: 'Material usado', detalhes: listar(usado) })
      if (perdido.length) eventos.push({ id: `x${dia}`, data: dia, assunto: 'material', titulo: 'Material perdido', detalhes: listar(perdido), tom: 'atencao', aviso: 'Quebrou ou estragou' })
    }
  }

  if (quer('diario')) {
    const clima = (c: string) => CLIMAS[c as keyof typeof CLIMAS]
    const diarios = await q(
      `select d.*, array(select f.id::text from fotos f where f.diario_id = d.id order by f.criado_em) as fotos
         from diarios d where d.obra_id = $1 and d.data between $2 and $3`, faixa)
    for (const d of diarios)
      eventos.push({
        id: d.id, data: d.data, assunto: 'diario', titulo: d.equipe ? `${plural(d.equipe, 'pessoa', 'pessoas')} na obra` : 'Diário do dia', fotos: d.fotos,
        detalhes: [d.atividades, d.ocorrencias && `Ocorrência: ${d.ocorrencias}`,
          `Clima: ${d.clima_manha === d.clima_tarde ? clima(d.clima_manha) : `${clima(d.clima_manha)}, depois ${clima(d.clima_tarde).toLowerCase()}`}`].filter(Boolean),
        ...(!d.praticavel && { tom: 'ruim' as const, aviso: 'Sem condição de trabalho' }),
      })
  }

  // A ordenação é estável: dentro do dia fica avanço, dinheiro, material e diário.
  eventos.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0))
  return { eventos, proxima: datas.length > DIAS ? pagina.at(-1)! : null }
}
