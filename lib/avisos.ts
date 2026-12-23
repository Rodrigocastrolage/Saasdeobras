import { avisosDeAluguel, type Aluguel } from '@/lib/aluguel'
import type { Consulta } from '@/lib/banco'
import { avisosDeContas, type Conta } from '@/lib/contas'
import { aComprar, plural } from '@/lib/formato'
import { estoqueEmAlerta, etapasAtrasadas, type Analise, type Dica, type Etapa, type Obra } from '@/lib/previsao'

/** Teto de contas por obra: a previsão de caixa lê todas as abertas. */
export const MAX_CONTAS = 3000
export const contasAbertas = (q: Consulta, obraId: string) =>
  q<Conta>(`select id, tipo, descricao, pessoa, valor_centavos, vencimento, ja_lancado from contas where obra_id = $1 and pago_em is null order by vencimento, criado_em, parcela limit ${MAX_CONTAS}`, [obraId])

const ORDEM = { urgente: 0, atencao: 1, oportunidade: 2 }
/** O que pede atenção na obra. Quem não vê dinheiro recebe só estoque, prazo e devolução, montados sem valor. */
export function avisosDaObra(d: { obra: Obra; analise: Analise; etapas: Etapa[]; contas: Conta[]; alugueis: Aluguel[]; aportes_centavos: number }, valores: boolean, hoje: string): Dica[] {
  const { obra, analise: a } = d
  const alugueis = avisosDeAluguel(d.alugueis, hoje) // obra parada ou pronta também paga aluguel
  if (valores)
    return [...a.dicas.filter((x) => x.nivel !== 'oportunidade'), ...avisosDeContas(d.contas, hoje, d.aportes_centavos > 0 ? a.saldo_centavos : null), ...alugueis]
      .sort((x, y) => ORDEM[x.nivel] - ORDEM[y.nivel])
  if (obra.situacao !== 'andamento' || a.progresso >= 100) return alugueis
  const estoque: Dica[] = a.materiais.filter(estoqueEmAlerta).map((m) => ({
    chave: `estoque:${m.id}`, nivel: 'urgente', titulo: m.estoque > 0 ? `${m.nome} acaba em ${plural(m.dias_de_estoque!, 'dia', 'dias')}` : `${m.nome} acabou`,
    detalhe: `Falta comprar ${aComprar(m.falta_comprar, m.unidade)}. Avise o escritório.`,
  }))
  const etapas = etapasAtrasadas(d.etapas, hoje)
  return [...estoque, ...(etapas ? [etapas] : []), ...alugueis].sort((x, y) => ORDEM[x.nivel] - ORDEM[y.nivel])
}
