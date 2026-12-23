import type { Consulta } from '@/lib/banco'
import { abertosPorPessoa, aPagar } from '@/lib/equipe-obra'

export type Mes = { mes: string; entrou: number; saiu: number }
/** Entradas e saídas dos últimos `n` meses, do mais antigo ao atual ("AAAA-MM"). Compra de material conta como saída. */
export async function dinheiroPorMes(q: Consulta, obraId: string, dia: string, n = 6): Promise<Mes[]> {
  const l = await q<Mes>(
    `select to_char(data, 'YYYY-MM') as mes, coalesce(sum(valor) filter (where entrada), 0)::bigint as entrou, coalesce(sum(valor) filter (where not entrada), 0)::bigint as saiu
       from (select data, valor_centavos as valor, tipo = 'aporte' as entrada from lancamentos where obra_id = $1
             union all select data, total_centavos, false from movimentos where obra_id = $1 and tipo = 'compra') x group by 1`, [obraId])
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - n + i, 1)).toISOString().slice(0, 7))
    .map((mes) => l.find((m) => m.mes === mes) ?? { mes, entrou: 0, saiu: 0 })
}

export type UltimoDiario = { data: string; equipe: number; atividades: string; praticavel: boolean; clima_manha: string; autor: string | null }
/** O que a obra mostrou por último: as fotos e o diário mais recentes. Não tem valor em dinheiro. */
export async function ultimosRegistros(q: Consulta, obraId: string) {
  const fotos = await q<{ id: string; data: string }>('select f.id, d.data from fotos f join diarios d on d.id = f.diario_id where d.obra_id = $1 order by d.data desc, f.criado_em desc, f.id limit 6', [obraId])
  const [diario] = await q<UltimoDiario>('select d.data, d.equipe, d.atividades, d.praticavel, d.clima_manha, p.nome as autor from diarios d left join usuarios p on p.id = d.autor_id where d.obra_id = $1 order by d.data desc limit 1', [obraId])
  return { fotos, diario: diario as UltimoDiario | undefined }
}

/** O que falta pagar de diária, já sem os vales de cada pessoa. */
export const diariasEmAberto = async (q: Consulta, obraId: string) => (await abertosPorPessoa(q, obraId)).reduce((s, a) => s + aPagar(a), 0)
