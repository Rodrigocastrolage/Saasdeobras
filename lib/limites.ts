import { headers } from 'next/headers'
import { sistema } from '@/lib/banco'

/** Conta uma tentativa (ou `peso` delas). Devolve false quando passou do máximo dentro da janela. */
export async function dentroDoLimite(chave: string, maximo: number, janelaSegundos: number, peso = 1) {
  const [l] = await sistema((q) =>
    q<{ contagem: number }>(
      `insert into limites as l (chave, contagem) values ($1, $3)
       on conflict (chave) do update set
         contagem = case when l.inicio < now() - make_interval(secs => $2) then $3 else l.contagem + $3 end,
         inicio   = case when l.inicio < now() - make_interval(secs => $2) then now() else l.inicio end
       returning contagem`,
      [chave, janelaSegundos, peso],
    ))
  return l.contagem <= maximo
}

export const zerarLimite = (chave: string) => sistema((q) => q('delete from limites where chave = $1', [chave]))

/** Faxina diária. A maior janela é de um dia (cadastros e contas novas); tentativa de entrar com e-mail que não existe não pertence a empresa nenhuma. */
export const limparLimites = () => sistema(async (q) => {
  await q(`delete from limites where inicio < now() - interval '1 day'`)
  await q(`delete from auditoria where empresa_id is null and criado_em < now() - interval '30 days'`)
})

/** Só confia no cabeçalho que o seu proxy sobrescreve; sem ele, todos caem no mesmo balde. */
export async function ipCliente() {
  const nome = process.env.CABECALHO_IP || (process.env.VERCEL ? 'x-real-ip' : '')
  return (nome && (await headers()).get(nome)?.split(',')[0].trim()) || 'sem-ip'
}
