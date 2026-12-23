import { createHash, timingSafeEqual } from 'node:crypto'
import { limparLimites } from '@/lib/limites'
import { chavePublica, rodadaDeAvisos } from '@/lib/push'

export const maxDuration = 60
export const dynamic = 'force-dynamic'
const resumo = (s: string) => createHash('sha256').update(s).digest()

/** Rodada diária, chamada pelo agendador da hospedagem (vercel.json). Não tem sessão: quem abre a porta é o CRON_SECRET. */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET ?? ''
  if (segredo.length < 16 || !timingSafeEqual(resumo(req.headers.get('authorization') ?? ''), resumo(`Bearer ${segredo}`))) return new Response(null, { status: 404 })
  await limparLimites().catch((e) => console.error('[limites] faxina', (e as Error).name))
  if (!chavePublica()) return Response.json({ desligado: true })
  const r = await rodadaDeAvisos(45_000)
  console.log('[avisos] rodada', JSON.stringify(r))
  return Response.json(r)
}
