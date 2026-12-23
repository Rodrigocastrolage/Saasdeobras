import { z } from 'zod'
import { dataPassada, id, marcado, numeroBR, texto, textoOpcional } from '@/lib/acao'

const clima = z.enum(['sol', 'nublado', 'chuva'], 'Escolha o tempo.')
/** O `id` nasce no aparelho: se o sinal cair depois de gravar, reenviar não duplica. */
export const diarioEnviado = z.object({
  id, obra_id: id, data: dataPassada, clima_manha: clima, clima_tarde: clima, parado: marcado,
  equipe: numeroBR('o número de pessoas', { max: 5000 }).refine(Number.isInteger, 'Número de pessoas precisa ser inteiro.'),
  atividades: texto('o que foi feito', 4000), ocorrencias: textoOpcional(4000),
})
