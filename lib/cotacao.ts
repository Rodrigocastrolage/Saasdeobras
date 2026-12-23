// Comparação de propostas: conta pura, sem banco.
import { quantidade } from '@/lib/formato'

export type ItemCotado = { id: string; nome: string; unidade: string; quantidade: number }
export type Proposta = { id: string; fornecedor: string; frete_centavos: number; precos: Record<string, number> } // item → total em centavos
export const MAX_PROPOSTAS = 8

/**
 * Melhor compra para levar todos os itens, com frete: numa loja só e dividindo entre lojas.
 * Testa todas as combinações (no máximo 255), porque o item barato numa loja pode não pagar o frete dela.
 */
export function compararPropostas(itens: Pick<ItemCotado, 'id'>[], propostas: Proposta[]) {
  const linhas = propostas.map((p) => {
    const cotados = itens.filter((i) => p.precos[i.id])
    return { id: p.id, faltam: itens.length - cotados.length, total: p.frete_centavos + cotados.reduce((s, i) => s + p.precos[i.id], 0) }
  })
  const menor = Object.fromEntries(itens.map((i) => [i.id, Math.min(...propostas.map((p) => p.precos[i.id] || Infinity))]))
  const completas = linhas.filter((l) => itens.length && !l.faltam)
  const unica = completas.length ? completas.reduce((a, b) => (b.total < a.total ? b : a)) : null

  let dividida: { total: number; lojas: { id: string; itens: string[] }[] } | null = null
  const usar = propostas.slice(0, MAX_PROPOSTAS)
  for (let c = 1; itens.length && c < 1 << usar.length; c++) {
    const lojas = usar.filter((_, i) => c & (1 << i))
    if (lojas.length < 2) continue
    let total = lojas.reduce((s, p) => s + p.frete_centavos, 0)
    const deCada = new Map(lojas.map((p) => [p.id, [] as string[]]))
    for (const i of itens) {
      const melhor = lojas.filter((p) => p.precos[i.id]).reduce<Proposta | null>((a, b) => (a && a.precos[i.id] <= b.precos[i.id] ? a : b), null)
      if (!melhor) { total = Infinity; break }
      total += melhor.precos[i.id]; deCada.get(melhor.id)!.push(i.id)
    }
    if (total < (dividida?.total ?? Infinity) && [...deCada.values()].every((l) => l.length)) dividida = { total, lojas: [...deCada].map(([id, itens]) => ({ id, itens })) }
  }
  if (dividida && unica && dividida.total >= unica.total) dividida = null // dá mais trabalho e não economiza
  const comparaveis = completas.map((l) => l.total)
  const melhor = dividida?.total ?? unica?.total
  return { linhas, menor, unica, dividida, economia: melhor !== undefined && comparaveis.length > 1 ? Math.max(...comparaveis) - melhor : 0 }
}

/** Texto para mandar às lojas. Não leva preço pago nem nome de concorrente. */
export const pedidoDeCotacao = (itens: ItemCotado[], endereco: string) =>
  `Olá! Pode me passar o preço destes materiais?\n\n${itens.map((i) => `- ${i.nome}: ${quantidade(i.quantidade, i.unidade)}`).join('\n')}\n\n${endereco ? `Entrega em: ${endereco}\n` : ''}Preciso do valor de cada item, do frete, do prazo de entrega e da forma de pagamento. Obrigado!`
