// Equipamento alugado: contas puras, sem banco (só a consulta no fim).
import type { Consulta } from '@/lib/banco'
import { data, dias, dinheiro, plural } from '@/lib/formato'
import type { Dica } from '@/lib/previsao'

export const PERIODOS = { dia: 'por dia', semana: 'por semana', quinzena: 'por quinzena', mes: 'por mês' } as const
export type Periodo = keyof typeof PERIODOS
const NOMES: Record<Periodo, [string, string]> = { dia: ['diária', 'diárias'], semana: ['semana', 'semanas'], quinzena: ['quinzena', 'quinzenas'], mes: ['mês', 'meses'] }

/** Períodos cobrados: período começado conta inteiro e o mínimo é um, como as locadoras costumam cobrar. Mês é o do calendário. */
export function periodos(periodo: Periodo, inicio: string, ate: string) {
  if (ate < inicio) return 0 // ainda não retirou
  if (periodo !== 'mes') return Math.max(1, Math.ceil(dias(inicio, ate) / { dia: 1, semana: 7, quinzena: 15 }[periodo]))
  const [a, m, d] = inicio.split('-').map(Number), [a2, m2, d2] = ate.split('-').map(Number)
  const vira = Math.min(d, new Date(Date.UTC(a2, m2, 0)).getUTCDate()) // retirado dia 31 vence no último dia do mês curto
  return Math.max(1, (a2 - a) * 12 + m2 - m + (d2 > vira ? 1 : 0))
}
export const custoAluguel = (valor: number, periodo: Periodo, inicio: string, ate: string) => valor * periodos(periodo, inicio, ate)
export const contaAluguel = (periodo: Periodo, inicio: string, ate: string) => plural(periodos(periodo, inicio, ate), ...NOMES[periodo])

export type Aluguel = { id: string; nome: string; locadora: string; devolver_em: string; devolvido_em: string | null; valor_centavos?: number; periodo?: Periodo }

/** Título sem valor: vai para a tela bloqueada do celular. O valor só existe na consulta de quem vê dinheiro. */
export function avisosDeAluguel(lista: Aluguel[], hoje: string): Dica[] {
  return lista.flatMap((e): Dica[] => {
    const loja = e.locadora ? ` para ${e.locadora}` : ''
    const custo = e.valor_centavos && e.periodo ? ` O aluguel custa ${dinheiro(e.valor_centavos)} ${PERIODOS[e.periodo]}.` : ''
    if (e.devolvido_em) return e.valor_centavos ? [{ chave: `acerto:${e.id}`, nivel: 'atencao', titulo: `Falta acertar o aluguel: ${e.nome}`, detalhe: `Devolvido em ${data(e.devolvido_em)}. Informe em Ferramentas quanto a locadora cobrou.` }] : []
    const falta = dias(hoje, e.devolver_em)
    // A chave leva a data: mudou o combinado, avisa de novo.
    if (falta < 0) return [{ chave: `aluguel-vencido:${e.id}:${e.devolver_em}`, nivel: 'urgente', titulo: `Devolução atrasada: ${e.nome}`, detalhe: `Era para devolver${loja} em ${data(e.devolver_em)}, há ${plural(-falta, 'dia', 'dias')}.${custo} Devolva ou combine outra data com a locadora.` }]
    if (falta > 2) return []
    return [{ chave: `aluguel:${e.id}:${e.devolver_em}`, nivel: 'atencao', titulo: `Devolver ${falta === 0 ? 'hoje' : falta === 1 ? 'amanhã' : `em ${falta} dias`}: ${e.nome}`, detalhe: `Combinado${loja} em ${data(e.devolver_em)}.${custo} Se ainda precisar, combine outra data antes.` }]
  })
}

/** Aluguéis que pedem atenção ou ainda correm. Sem `valores`, preço nem sai do banco. */
export const alugueisAbertos = (q: Consulta, obraId: string, valores: boolean) =>
  q<Aluguel>(`select id, nome, locadora, devolver_em, devolvido_em${valores ? ', valor_centavos, periodo' : ''} from equipamentos
               where obra_id = $1 and alugado and custo_centavos is null order by devolver_em, nome`, [obraId])
