import { sistema } from '@/lib/banco'
import { hoje } from '@/lib/formato'
import { LIMITE_DIARIO } from '@/lib/ia'

/** Reserva um uso da IA antes de chamar a API, para que chamadas em paralelo não furem o limite. Devolve o dia, ou null se acabou. */
export async function reservarUso(empresaId: string) {
  const dia = hoje()
  const [uso] = await sistema((q) => q<{ perguntas: number }>(
    `insert into uso_ia as x (empresa_id, dia, perguntas) values ($1, $2, 1)
     on conflict (empresa_id, dia) do update set perguntas = x.perguntas + 1 returning perguntas`, [empresaId, dia]))
  return uso.perguntas > LIMITE_DIARIO ? null : dia
}
export const somarTokens = (empresaId: string, dia: string, entrada: number, saida: number) =>
  sistema((q) => q('update uso_ia set tokens_entrada = tokens_entrada + $3, tokens_saida = tokens_saida + $4 where empresa_id = $1 and dia = $2', [empresaId, dia, entrada, saida]))
