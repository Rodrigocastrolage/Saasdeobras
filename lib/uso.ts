import { sistema } from '@/lib/banco'
import { bancoCheio, CONTA_NOVA } from '@/lib/conta-nova'
import { hoje } from '@/lib/formato'
import { LIMITE_DIARIO } from '@/lib/ia'

/** Reserva um uso da IA antes de chamar a API, para que chamadas em paralelo não furem o limite. Devolve o dia, ou o motivo da recusa. */
export async function reservarUso(empresaId: string): Promise<{ dia: string; recusa?: undefined } | { dia?: undefined; recusa: string }> {
  const dia = hoje()
  return sistema(async (q) => {
    const [e] = await q<{ conta_nova: boolean }>('select conta_nova from empresas where id = $1', [empresaId])
    const limite = e?.conta_nova ? Math.min(CONTA_NOVA.iaPorDia, LIMITE_DIARIO) : LIMITE_DIARIO
    const acabou = { recusa: `Sua empresa usou as ${limite} consultas à IA de hoje. Amanhã libera de novo.` }
    if (e?.conta_nova) {
      if (await bancoCheio(q)) return { recusa: 'O espaço para contas novas acabou por enquanto. Tente mais tarde.' }
      // Uma por vez, e recusa não conta: senão uma conta gastaria a cota das outras só insistindo.
      await q('select pg_advisory_xact_lock(7300902)')
      const [u] = await q<{ minhas: number; todas: number }>(`select coalesce(sum(x.perguntas) filter (where x.empresa_id = $1), 0)::int as minhas, coalesce(sum(x.perguntas), 0)::int as todas
        from uso_ia x join empresas e on e.id = x.empresa_id where e.conta_nova and x.dia = $2`, [empresaId, dia])
      if (u.minhas >= limite) return acabou
      if (u.todas >= CONTA_NOVA.iaJuntasPorDia) return { recusa: 'O assistente já atendeu o máximo de contas novas hoje. Amanhã libera de novo.' }
    }
    const [uso] = await q<{ perguntas: number }>(
      `insert into uso_ia as x (empresa_id, dia, perguntas) values ($1, $2, 1)
       on conflict (empresa_id, dia) do update set perguntas = x.perguntas + 1 returning perguntas`, [empresaId, dia])
    return uso.perguntas > limite ? acabou : { dia }
  })
}
export const somarTokens = (empresaId: string, dia: string, entrada: number, saida: number) =>
  sistema((q) => q('update uso_ia set tokens_entrada = tokens_entrada + $3, tokens_saida = tokens_saida + $4 where empresa_id = $1 and dia = $2', [empresaId, dia, entrada, saida]))
