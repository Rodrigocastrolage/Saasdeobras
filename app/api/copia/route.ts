import { semDados } from '@/lib/acao'
import { comEmpresa, sistema } from '@/lib/banco'
import { dadosDaCopia } from '@/lib/copia'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { gerarPlanilha } from '@/lib/planilha'
import { auditar, usuarioAtual } from '@/lib/sessao'

export const maxDuration = 60
const montando = new Set<string>() // uma por empresa de cada vez: a planilha inteira passa pela memória
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

/** Cópia de tudo em planilha, só para administrador. Montada na hora, não fica guardada, e a saída entra no registro de acessos. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!pode(u, 'equipe')) return erro('Só um administrador pode baixar a cópia dos dados.', 403)
  if (montando.has(u.empresa_id)) return erro('Já tem uma cópia sendo montada. Espere ela terminar.', 429)
  montando.add(u.empresa_id)
  try {
    if (!(await dentroDoLimite(`copia:${u.empresa_id}`, 10, 3600))) return erro('Muitas cópias seguidas. Tente de novo daqui a uma hora.', 429)
    const planilha = await gerarPlanilha(await comEmpresa(u, (q) => dadosDaCopia(q, u.empresa)))
    await sistema((q) => auditar(q, u, 'copia'))
    // Em partes: a hospedagem recusa resposta inteira acima de 4,5 MB.
    let i = 0
    const corpo = new ReadableStream<Uint8Array>({
      pull(c) { if (i >= planilha.length) return c.close(); c.enqueue(new Uint8Array(planilha.subarray(i, i += 65_536))) },
    })
    return new Response(corpo, { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="obra-certa.xlsx"' } })
  } catch (e) {
    console.error('[copia]', semDados(e))
    return erro('Não deu para montar a cópia. Tente de novo.', 500)
  } finally { montando.delete(u.empresa_id) }
}
