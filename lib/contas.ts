// Contas a pagar e a receber: contas puras, sem banco.
import { data as fmtData, dias, dinheiro, dinheiroCurto, plural, somarDias } from '@/lib/formato'
import type { Dica } from '@/lib/previsao'

export type Conta = { id: string; tipo: 'pagar' | 'receber'; descricao: string; pessoa: string; valor_centavos: number; vencimento: string; ja_lancado: boolean }
export const INTERVALOS = { mensal: 'Todo mês', quinzenal: 'A cada 15 dias', semanal: 'Toda semana' } as const

/** Mensal guarda o dia combinado: 31/01, 28/02, 31/03. */
export function vencimentos(primeiro: string, parcelas: number, intervalo: keyof typeof INTERVALOS) {
  const [a, m, d] = primeiro.split('-').map(Number)
  return Array.from({ length: parcelas }, (_, i) => {
    if (intervalo !== 'mensal') return somarDias(primeiro, i * (intervalo === 'semanal' ? 7 : 15))
    const ultimo = new Date(Date.UTC(a, m + i, 0)).getUTCDate()
    return new Date(Date.UTC(a, m - 1 + i, Math.min(d, ultimo))).toISOString().slice(0, 10)
  })
}

/**
 * Caixa dia a dia. Conta vencida a pagar sai hoje. Recebimento atrasado não entra: contar com ele esconderia a falta.
 * Boleto de compra já lançada não sai de novo, porque a compra já foi descontada do caixa.
 */
export function preverCaixa(saldo: number, contas: Conta[], hoje: string, prazo = 30) {
  const ate = somarDias(hoje, prazo)
  const valem = contas.filter((c) => c.vencimento <= ate && (c.tipo === 'pagar' ? !c.ja_lancado : c.vencimento >= hoje))
    .map((c) => ({ data: c.vencimento < hoje ? hoje : c.vencimento, valor: c.tipo === 'pagar' ? -c.valor_centavos : c.valor_centavos }))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor)) // no mesmo dia, primeiro o que entra
  let caixa = saldo, falta: { data: string; valor: number } | null = null
  for (const [i, v] of valem.entries()) {
    caixa += v.valor
    if (!falta && caixa < 0 && valem[i + 1]?.data !== v.data) falta = { data: v.data, valor: -caixa }
  }
  return { final: caixa, falta }
}

const soma = (l: Conta[]) => l.reduce((s, c) => s + c.valor_centavos, 0)
/** `saldo` null = ninguém lançou entrada de dinheiro, então não dá para dizer se vai faltar. */
export function avisosDeContas(contas: Conta[], hoje: string, saldo: number | null): Dica[] {
  const d: Dica[] = []
  const nomes = (l: Conta[]) => `${l.slice(0, 3).map((c) => c.descricao).join(', ')}${l.length > 3 ? ` e mais ${l.length - 3}` : ''}`
  const pagar = contas.filter((c) => c.tipo === 'pagar'), semana = somarDias(hoje, 3)
  const vencidas = pagar.filter((c) => c.vencimento < hoje), vencendo = pagar.filter((c) => c.vencimento >= hoje && c.vencimento <= semana)
  const atrasados = contas.filter((c) => c.tipo === 'receber' && c.vencimento < hoje)
  if (vencidas.length)
    d.push({ chave: `vencidas:${vencidas.map((c) => c.id).sort().at(-1)}:${vencidas.length}`, nivel: 'urgente', titulo: `${plural(vencidas.length, 'conta vencida', 'contas vencidas')}`, detalhe: `${nomes(vencidas)}. Total de ${dinheiro(soma(vencidas))}.` })
  if (vencendo.length) {
    const primeira = vencendo.reduce((a, b) => (b.vencimento < a.vencimento ? b : a)).vencimento
    d.push({ chave: `vencendo:${primeira}`, nivel: 'atencao', titulo: `${plural(vencendo.length, 'conta vence', 'contas vencem')} até ${fmtData(semana).slice(0, 5)}`, detalhe: `${nomes(vencendo)}. Total de ${dinheiro(soma(vencendo))}, a primeira ${primeira === hoje ? 'hoje' : `em ${fmtData(primeira)}`}.` })
  }
  if (atrasados.length)
    d.push({ chave: `atrasados:${atrasados.length}`, nivel: 'atencao', titulo: `${plural(atrasados.length, 'recebimento atrasado', 'recebimentos atrasados')}`, detalhe: `${nomes(atrasados)}. Total de ${dinheiro(soma(atrasados))}.` })
  const falta = saldo !== null && saldo >= 0 ? preverCaixa(saldo, contas, hoje).falta : null
  if (falta)
    d.push({ chave: `caixa:${falta.data}`, nivel: dias(hoje, falta.data) <= 7 ? 'urgente' : 'atencao', titulo: `Vai faltar dinheiro em ${fmtData(falta.data)}`, detalhe: `Com o caixa de hoje e as contas lançadas, faltam ${dinheiroCurto(falta.valor)} nesse dia. Antecipe um recebimento ou negocie o vencimento.` })
  return d
}
