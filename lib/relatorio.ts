import type { Consulta } from '@/lib/banco'
import { hoje, somarDias } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import type { Marco, Obra } from '@/lib/previsao'

export const PERIODOS = { 7: 'Últimos 7 dias', 15: 'Últimos 15 dias', 30: 'Últimos 30 dias', 0: 'Desde o início' } as const
export type Opcoes = { dias: 0 | 7 | 15 | 30; mensagem: string; previsao: boolean; ocorrencias: boolean; valores: boolean; fotos: boolean }
export type DiaDoRelatorio = { id: string; data: string; clima_manha: string; clima_tarde: string; praticavel: boolean; equipe: number; atividades: string; ocorrencias: string }
export type Foto = { data: string; dados: Uint8Array }

const MAX_DIAS = 60, MAX_FOTOS = 12, MAX_BYTES = 8 * 1024 * 1024

/** Pontos percentuais ganhos desde o dia; null se o cronograma mudou no meio, porque aí a régua é outra. */
export function avancoNoPeriodo(historico: Marco[], progresso: number, de: string) {
  const antes = historico.findLast((h) => h.data < de)
  if (!antes || historico.some((h) => h.data >= de && h.base)) return null
  return Math.max(0, progresso - antes.progresso)
}

/** Junta o que o cliente vai ver. O que não foi marcado nem sai do banco. */
export async function dadosDoRelatorio(q: Consulta, obra: Obra, o: Opcoes) {
  const dia = hoje(), de = o.dias ? somarDias(dia, 1 - o.dias) : '2000-01-01'
  const { etapas, historico, aportes_centavos, analise: a } = await analisarObra(q, obra)
  const diarios = await q<DiaDoRelatorio>(
    `select id, data, clima_manha, clima_tarde, praticavel, equipe, atividades, case when $4 then ocorrencias else '' end as ocorrencias
       from diarios where obra_id = $1 and data between $2 and $3 order by data desc limit ${MAX_DIAS}`, [obra.id, de, dia, o.ocorrencias])
  const [t] = await q<{ total: number; parados: number }>(
    'select count(*) as total, count(*) filter (where not praticavel) as parados from diarios where obra_id = $1 and data between $2 and $3', [obra.id, de, dia])
  // Uma foto de cada dia antes de repetir o dia; para no teto de tamanho, para o arquivo passar no WhatsApp.
  const fotos = !o.fotos ? [] : await q<Foto>(
    `select data, dados from (
       select *, sum(octet_length(dados)) over (order by n, data desc, id) as soma from (
         select f.id, f.dados, d.data, row_number() over (partition by d.id order by f.criado_em, f.id) as n
           from fotos f join diarios d on d.id = f.diario_id
          where d.obra_id = $1 and d.data between $2 and $3 and f.mime = 'image/jpeg' order by n, d.data desc, f.id limit ${MAX_FOTOS}) x) y
      where soma <= ${MAX_BYTES} order by data, n`, [obra.id, de, dia])
  const pronta = obra.situacao === 'concluida' || a.progresso >= 100
  return {
    obra: { nome: obra.nome, endereco: obra.endereco, situacao: obra.situacao, fim_previsto: obra.fim_previsto },
    de: o.dias ? de : obra.inicio < dia ? obra.inicio : dia, ate: dia, mensagem: o.mensagem, diarios, dias: t, fotos, pronta,
    progresso: a.progresso, avanco: o.dias ? avancoNoPeriodo(historico, a.progresso, de) : null,
    previsao: o.previsao ? a.fim_estimado : null,
    etapas: etapas.map((e) => ({ nome: e.nome, progresso: e.progresso, inicio: e.inicio_previsto, fim: e.fim_previsto })),
    dinheiro: o.valores ? { orcamento: obra.orcamento_centavos, recebido: aportes_centavos, gasto: a.gasto_centavos } : null,
  }
}
export type DadosRelatorio = Awaited<ReturnType<typeof dadosDoRelatorio>>
