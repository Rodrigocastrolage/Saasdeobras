import { z } from 'zod'
import { semDados } from '@/lib/acao'
import { comEmpresa } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { dentroDoLimite } from '@/lib/limites'
import { buscarObra } from '@/lib/obra'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { dadosDoRelatorio } from '@/lib/relatorio'
import { gerarPdf } from '@/lib/relatorio-pdf'
import { usuarioAtual } from '@/lib/sessao'

export const maxDuration = 60
const montando = new Set<string>() // um por empresa de cada vez: as fotos ocupam memória
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })
const pedido = z.object({
  obra: z.uuid(), dias: z.union([z.literal(0), z.literal(7), z.literal(15), z.literal(30)]), mensagem: z.string().trim().max(1500),
  previsao: z.boolean(), ocorrencias: z.boolean(), valores: z.boolean(), fotos: z.boolean(),
})

/** Monta o PDF na hora e devolve. Nada fica guardado nem com endereço público: quem envia ao cliente é a pessoa. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!pode(u, 'obras')) return erro('Seu perfil não tem permissão para isso.', 403)
  if (montando.has(u.empresa_id)) return erro('Já tem um relatório sendo montado. Espere ele terminar.', 429)
  montando.add(u.empresa_id) // na mesma linha de execução do teste acima: com um await no meio, pedidos juntos passariam todos
  try {
    if (!(await dentroDoLimite(`relatorio:${u.id}`, 20, 600))) return erro('Muitos relatórios seguidos. Espere alguns minutos.', 429)
    let bruto: unknown
    try { bruto = JSON.parse(((await lerCorpo(req, 16_384)) ?? '').toString()) } catch { /* cai na validação */ }
    const v = pedido.safeParse(bruto)
    if (!v.success) return erro('Confira as opções do relatório.', 400)
    const { obra: obraId, ...opcoes } = v.data
    if (!pode(u, 'financeiro')) opcoes.valores = false
    const dados = await comEmpresa(u, async (q) => { const o = await buscarObra(q, obraId); return o && dadosDoRelatorio(q, o, opcoes) })
    if (!dados) return erro('Obra não encontrada.', 404)
    const pdf = await gerarPdf(dados, u.empresa)
    // Em partes: a hospedagem recusa resposta inteira acima de 4,5 MB, e relatório com fotos passa disso.
    let i = 0
    const corpo = new ReadableStream<Uint8Array>({
      pull(c) { if (i >= pdf.length) return c.close(); c.enqueue(new Uint8Array(pdf.subarray(i, i += 65_536))) },
    })
    return new Response(corpo, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="relatorio.pdf"' } })
  } catch (e) {
    console.error('[relatorio]', semDados(e))
    return erro('Não deu para montar o relatório. Tente de novo.', 500)
  } finally { montando.delete(u.empresa_id) }
}
