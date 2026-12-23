import type { Consulta } from '@/lib/banco'

/** Para quem não é da área: o que cada um faz. Também é a lista de sugestões do campo Função. */
export const FUNCOES: [string, string][] = [
  ['Mestre de obras', 'Comanda a obra no dia a dia: divide o serviço, confere e cobra a equipe.'],
  ['Encarregado', 'Cuida de uma equipe ou de um serviço, abaixo do mestre.'],
  ['Pedreiro', 'Levanta parede, faz reboco, contrapiso e concreto.'],
  ['Servente', 'Ajuda o pedreiro: faz massa, carrega material e limpa. Também chamado de ajudante.'],
  ['Carpinteiro', 'Monta as formas de madeira do concreto, o escoramento e o telhado.'],
  ['Armador', 'Corta, dobra e amarra o ferro de viga, pilar e laje.'],
  ['Eletricista', 'Passa os fios e instala quadro, tomadas e luz.'],
  ['Encanador', 'Faz água, esgoto e, às vezes, gás.'],
  ['Azulejista', 'Assenta piso, azulejo e porcelanato.'],
  ['Gesseiro', 'Faz forro, sanca e parede de gesso.'],
  ['Pintor', 'Lixa, passa massa corrida e pinta. Entra no final.'],
]

/** Diárias em aberto e vales ainda não descontados, por pessoa. */
export type Aberto = { trabalhador_id: string; dias: number; diarias: number; vales: number; de: string | null }
export const abertosPorPessoa = (q: Consulta, obraId: string) =>
  q<Aberto>(`select t.id as trabalhador_id, coalesce(p.dias, 0) as dias, coalesce(p.total, 0)::bigint as diarias, coalesce(v.total, 0)::bigint as vales, p.de
               from trabalhadores t
               left join (select trabalhador_id, sum(dias) as dias, sum(round(dias * diaria_centavos)) as total, min(data) as de from presencas where obra_id = $1 and lancamento_id is null group by 1) p on p.trabalhador_id = t.id
               left join (select trabalhador_id, sum(valor_centavos) as total from vales where obra_id = $1 and acerto_id is null group by 1) v on v.trabalhador_id = t.id
              where t.obra_id = $1 and (p.dias is not null or v.total is not null)`, [obraId])
/** Vale maior que as diárias não vira dinheiro a receber: fica para o próximo pagamento. */
export const aPagar = (a?: Aberto) => (a ? Math.max(0, a.diarias - a.vales) : 0)

export type DadosRecibo = { tipo: 'pagamento' | 'vale'; nome: string; funcao: string; obra: string; endereco: string; data: string; bruto: number; vales: { data: string; valor: number }[]; dias: { data: string; dias: number }[]; liquido: number }
export async function dadosDoRecibo(q: Consulta, lancamentoId: string, tipo: 'pagamento' | 'vale'): Promise<DadosRecibo | null> {
  const [l] = await q('select l.id, coalesce((select v.acertado_em from vales v where v.lancamento_id = l.id and v.acerto_id = l.id), l.data) as data, o.nome as obra, o.endereco from lancamentos l join obras o on o.id = l.obra_id where l.id = $1', [lancamentoId])
  if (!l) return null
  const base = { obra: l.obra, endereco: l.endereco ?? '' }
  if (tipo === 'vale') {
    const [v] = await q('select v.data, v.valor_centavos, t.nome, t.funcao from vales v join trabalhadores t on t.id = v.trabalhador_id where v.lancamento_id = $1', [l.id])
    return v ? { ...base, tipo, nome: v.nome, funcao: v.funcao, data: v.data, bruto: v.valor_centavos, vales: [], dias: [], liquido: v.valor_centavos } : null
  }
  const dias = await q('select p.data, p.dias, round(p.dias * p.diaria_centavos)::bigint as valor, t.nome, t.funcao from presencas p join trabalhadores t on t.id = p.trabalhador_id where p.lancamento_id = $1 order by p.data', [l.id])
  if (!dias.length) return null
  const vales = await q('select data, valor_centavos as valor from vales where acerto_id = $1 order by data, criado_em', [l.id])
  const soma = (x: { valor?: number }[]) => x.reduce((s, i) => s + i.valor!, 0)
  return { ...base, tipo, nome: dias[0].nome, funcao: dias[0].funcao, data: l.data, dias: dias.map((d) => ({ data: d.data, dias: d.dias })), bruto: soma(dias), vales: vales as DadosRecibo['vales'], liquido: soma(dias) - soma(vales) }
}
