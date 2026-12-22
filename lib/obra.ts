import type { Consulta } from '@/lib/banco'
import { hoje, somarDias } from '@/lib/formato'
import { analisar, progressoGeral, type Compra, type Etapa, type Marco, type Material, type Obra } from '@/lib/previsao'

export const CATEGORIAS = {
  mao_de_obra: 'Mão de obra', material: 'Material avulso', equipamento: 'Equipamento e aluguel',
  servico: 'Serviço terceirizado', projeto: 'Projeto e taxas', administracao: 'Administração', outros: 'Outros',
} as const
export const CLIMAS = { sol: 'Sol', nublado: 'Nublado', chuva: 'Chuva' } as const
export const SITUACOES = { andamento: 'Em andamento', pausada: 'Pausada', concluida: 'Concluída' } as const

/** Sequência típica de uma obra residencial; o peso é a fatia do trabalho total. */
export const ETAPAS_PADRAO: [string, number][] = [
  ['Serviços preliminares', 4], ['Fundação', 12], ['Estrutura', 20], ['Alvenaria', 12], ['Cobertura', 9],
  ['Instalações elétricas e hidráulicas', 14], ['Reboco e contrapiso', 13], ['Pisos e revestimentos', 9], ['Pintura e acabamento', 7],
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ehUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s)

export const listarObras = (q: Consulta) =>
  q<Obra>(`select * from obras order by (situacao = 'concluida'), criado_em desc`)

export async function buscarObra(q: Consulta, id: string) {
  if (!ehUuid(id)) return null
  return (await q<Obra>('select * from obras where id = $1', [id]))[0] ?? null
}

export const listarEtapas = (q: Consulta, obraId: string) =>
  q<Etapa>('select * from etapas where obra_id = $1 order by ordem, inicio_previsto', [obraId])

export async function listarMateriais(q: Consulta, obraId: string, dia = hoje()): Promise<Material[]> {
  // Compra grátis (doação, sobra de outra obra) não serve de comparação de preço.
  const compras = await q<Compra & { material_id: string }>(
    `select material_id, data, quantidade, total_centavos, fornecedor from (
       select *, row_number() over (partition by material_id order by data desc, criado_em desc, id) as n
         from movimentos where obra_id = $1 and tipo = 'compra' and total_centavos > 0) c
      where n <= 2 order by material_id, n`, [obraId])
  const lista = await q<Omit<Material, 'compras'>>(
    `select m.id, m.nome, m.unidade, m.etapa_id, e.nome as etapa, m.qtd_prevista, m.preco_previsto_centavos,
            coalesce(s.comprado, 0) as comprado, coalesce(s.consumido, 0) as consumido, coalesce(s.perdido, 0) as perdido,
            coalesce(s.consumido_30d, 0) as consumido_30d, coalesce(s.dias_de_uso, 30) as dias_de_uso, coalesce(s.gasto, 0) as gasto_centavos, coalesce(s.compras_30d, 0) as compras_30d,
            u.preco as ultimo_preco, u.fornecedor as ultimo_fornecedor, b.preco as menor_preco, b.fornecedor as menor_fornecedor
       from materiais m
       left join etapas e on e.id = m.etapa_id
       left join lateral (
         select sum(quantidade) filter (where tipo = 'compra') as comprado,
                sum(quantidade) filter (where tipo = 'consumo') as consumido,
                sum(quantidade) filter (where tipo = 'perda') as perdido,
                sum(quantidade) filter (where tipo = 'consumo' and data > $2::date - 30) as consumido_30d,
                least(30, greatest(5, $2::date - min(data) filter (where tipo = 'consumo') + 1)) as dias_de_uso,
                sum(total_centavos) as gasto,
                count(*) filter (where tipo = 'compra' and data > $2::date - 30) as compras_30d
           from movimentos where material_id = m.id) s on true
       left join lateral (
         select round(total_centavos / quantidade, 2) as preco, fornecedor from movimentos
          where material_id = m.id and tipo = 'compra' order by data desc, criado_em desc limit 1) u on true
       left join lateral (
         select round(total_centavos / quantidade, 2) as preco, fornecedor from movimentos
          where material_id = m.id and tipo = 'compra' and total_centavos > 0 order by 1 limit 1) b on true
      where m.obra_id = $1 order by e.ordem nulls last, m.nome`,
    [obraId, dia],
  )
  const porMaterial = Map.groupBy(compras, (c) => c.material_id)
  return lista.map((m) => ({ ...m, compras: porMaterial.get(m.id) ?? [] }))
}

export const listarHistorico = (q: Consulta, obraId: string) =>
  q<Marco>('select data, progresso, base from progresso_diario where obra_id = $1 order by data', [obraId])

export async function analisarObra(q: Consulta, obra: Obra) {
  const dia = hoje()
  const etapas = await listarEtapas(q, obra.id)
  const materiais = await listarMateriais(q, obra.id, dia)
  const historico = await listarHistorico(q, obra.id)
  const [t] = await q(
    `select coalesce(sum(valor_centavos) filter (where tipo = 'aporte'), 0)::bigint as aportes,
            coalesce(sum(valor_centavos) filter (where tipo = 'gasto'), 0)::bigint as gastos,
            coalesce(sum(valor_centavos) filter (where tipo = 'gasto' and data > $2::date - 90
              and categoria in ('mao_de_obra', 'equipamento', 'administracao')), 0)::bigint as fixo
       from lancamentos where obra_id = $1`, [obra.id, dia])
  const [p] = await q(
    `select count(*) as n from diarios where obra_id = $1 and not praticavel and data > $2::date - 30`, [obra.id, dia])
  return {
    etapas, historico,
    aportes_centavos: t.aportes as number,
    analise: analisar({
      obra, etapas, materiais, historico, hoje: dia,
      aportes_centavos: t.aportes, gastos_centavos: t.gastos, fixo_90d_centavos: t.fixo, dias_parados_30d: p.n,
    }),
  }
}

/** Grava o avanço de hoje; é dele que sai o ritmo. `mudouPlano` = etapa criada, excluída ou com outro peso: a régua mudou. */
export async function registrarProgresso(q: Consulta, obraId: string, mudouPlano = false) {
  const p = +progressoGeral(await listarEtapas(q, obraId)).toFixed(2)
  const [ultimo] = await q<Marco>('select progresso from progresso_diario where obra_id = $1 order by data desc limit 1', [obraId])
  const base = mudouPlano || !ultimo || p < ultimo.progresso // avanço que diminui é correção, não produção
  await q(`insert into progresso_diario as x (obra_id, data, progresso, base) values ($1, $2, $3, $4)
           on conflict (obra_id, data) do update set progresso = excluded.progresso, base = x.base or excluded.base`, [obraId, hoje(), p, base])
}

export async function criarEtapasPadrao(q: Consulta, obraId: string, inicio: string, duracao: number) {
  const total = ETAPAS_PADRAO.reduce((s, [, p]) => s + p, 0)
  let acumulado = 0
  for (const [i, [nome, peso]] of ETAPAS_PADRAO.entries()) {
    const de = somarDias(inicio, (acumulado / total) * duracao)
    acumulado += peso
    const ate = somarDias(inicio, Math.max((acumulado / total) * duracao, 0))
    await q('insert into etapas (obra_id, nome, ordem, peso, inicio_previsto, fim_previsto) values ($1,$2,$3,$4,$5,$6)',
      [obraId, nome, i, peso, de, ate])
  }
}
