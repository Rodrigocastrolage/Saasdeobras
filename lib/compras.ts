import type { Consulta } from '@/lib/banco'
import { ErroUsuario } from '@/lib/acao'
import { numero } from '@/lib/formato'
import { explicarVariacao, type Compra } from '@/lib/previsao'

// Passos comuns às ações. Ficam fora de acoes/ porque tudo que um arquivo 'use server' exporta vira endereço público.
export const existe = async (r: Promise<unknown[]>) => {
  if (!(await r).length) throw new ErroUsuario('Registro não encontrado. Atualize a página.')
}

/** Teto por obra: sem ele, um cadastro em massa deixaria as telas lentas para todos. */
export async function conferirTeto(q: Consulta, tabela: 'contas' | 'trabalhadores' | 'empreitas' | 'cotacoes' | 'etapas', obraId: string, teto: number, novos = 1) {
  const [{ n }] = await q(`select count(*) as n from ${tabela} where obra_id = $1`, [obraId])
  if (n + novos > teto) throw new ErroUsuario(`Esta obra chegou ao limite de ${numero(teto)} registros aqui. Exclua o que não usa mais.`)
}

export async function obraDoMaterial(q: Consulta, materialId: string) {
  // "for update" serializa baixas simultâneas: o estoque não fica negativo.
  const [m] = await q<{ obra_id: string; nome: string; unidade: string }>('select obra_id, nome, unidade from materiais where id = $1 for update', [materialId])
  if (!m) throw new ErroUsuario('Material não encontrado.')
  const [s] = await q(`select coalesce(sum(case when tipo = 'compra' then quantidade else -quantidade end), 0) as estoque from movimentos where material_id = $1`, [materialId])
  return { ...m, estoque: s.estoque as number }
}

export type DadosCompra = { quantidade: number; total: number; fornecedor: string; data: string; nota?: string; nota_itens?: string[] }
/** Grava a compra e devolve o id dela e a mudança de preço em relação à compra paga anterior do mesmo material. */
export async function registrarCompra(q: Consulta, materialId: string, m: { obra_id: string; unidade: string }, d: DadosCompra) {
  const [anterior] = await q<Compra>(
    `select data, quantidade, total_centavos, fornecedor from movimentos
      where material_id = $1 and tipo = 'compra' and total_centavos > 0 and data <= $2 order by data desc, criado_em desc, id limit 1`, [materialId, d.data])
  const [novo] = await q<{ id: string }>(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, fornecedor, data, nota, nota_itens) values ($1,$2,'compra',$3,$4,$5,$6,$7,$8) returning id`,
    [m.obra_id, materialId, d.quantidade, d.total, d.fornecedor, d.data, d.nota ?? '', d.nota_itens ?? []])
  return { id: novo.id, preco: explicarVariacao(m.unidade, { ...d, total_centavos: d.total }, anterior) }
}

/** Boleto de compra já lançada: aparece em Contas, mas não soma como gasto outra vez. */
export async function criarBoleto(q: Consulta, d: { obra_id: string; descricao: string; fornecedor: string; total: number; vencimento: string; movimento_id?: string }) {
  if (d.total <= 0) return
  await q(`insert into contas (obra_id, tipo, descricao, pessoa, categoria, valor_centavos, vencimento, grupo, ja_lancado, movimento_id) values ($1,'pagar',$2,$3,'material',$4,$5,gen_random_uuid(),true,$6)`,
    [d.obra_id, d.descricao, d.fornecedor, d.total, d.vencimento, d.movimento_id ?? null])
}
