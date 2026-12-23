import { z } from 'zod'
import { semDados } from '@/lib/acao'
import { comEmpresa } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { dadosDoRecibo } from '@/lib/equipe-obra'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { gerarRecibo } from '@/lib/recibo-pdf'
import { usuarioAtual } from '@/lib/sessao'

const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })
const pedido = z.object({ lancamento: z.uuid(), tipo: z.enum(['pagamento', 'vale']) })

/** Monta o recibo na hora, para a pessoa assinar. Nada fica guardado. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!pode(u, 'financeiro')) return erro('Seu perfil não tem permissão para isso.', 403)
  try {
    if (!(await dentroDoLimite(`recibo:${u.id}`, 60, 600))) return erro('Muitos recibos seguidos. Espere alguns minutos.', 429)
    let bruto: unknown
    try { bruto = JSON.parse(((await lerCorpo(req, 1024)) ?? '').toString()) } catch { /* cai na validação */ }
    const v = pedido.safeParse(bruto)
    if (!v.success) return erro('Recibo inválido.', 400)
    const dados = await comEmpresa(u, (q) => dadosDoRecibo(q, v.data.lancamento, v.data.tipo))
    if (!dados) return erro('Pagamento não encontrado. Atualize a página.', 404)
    return new Response(new Uint8Array(await gerarRecibo(dados, u.empresa)), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="recibo.pdf"' } })
  } catch (e) {
    console.error('[recibo]', semDados(e))
    return erro('Não deu para montar o recibo. Tente de novo.', 500)
  }
}
