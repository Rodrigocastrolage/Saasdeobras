import { z } from 'zod'
import { semDados } from '@/lib/acao'
import { comEmpresa, sistema } from '@/lib/banco'
import { dadosDaCopia } from '@/lib/copia'
import { lerCorpo } from '@/lib/corpo'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { gerarPlanilha } from '@/lib/planilha'
import { conferirSenha, FilaCheia } from '@/lib/senha'
import { auditar, usuarioAtual } from '@/lib/sessao'

export const maxDuration = 60
const montando = new Set<string>() // uma por empresa de cada vez: a planilha inteira passa pela memória
const pedido = z.object({ senha: z.string().min(1).max(200) })
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

/** Cópia de tudo em planilha, só para administrador e com a senha de novo: um celular desbloqueado não basta para levar a base. Montada na hora, não fica guardada, e a saída entra no registro de acessos. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  // O corpo vem antes da sessão: quem segura o envio e é bloqueado no meio não passa, nem prende a vez da empresa.
  let bruto: unknown
  try { bruto = JSON.parse(((await lerCorpo(req, 2048)) ?? '').toString()) } catch { /* cai na validação */ }
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!pode(u, 'equipe')) return erro('Só um administrador pode baixar a cópia dos dados.', 403)
  if (montando.has(u.empresa_id)) return erro('Já tem uma cópia sendo montada. Espere ela terminar.', 429)
  montando.add(u.empresa_id)
  try {
    const v = pedido.safeParse(bruto)
    if (!v.success) return erro('Digite sua senha.', 400)
    // Mesma contagem da troca de senha: não dá para usar as duas telas e tentar em dobro.
    if (!(await dentroDoLimite(`senha:${u.id}`, 8, 900))) return erro('Muitas tentativas. Espere 15 minutos e tente de novo.', 429)
    const [l] = await sistema((q) => q('select senha_hash from usuarios where id = $1 and empresa_id = $2 and ativo and papel = $3', [u.id, u.empresa_id, u.papel]))
    if (!(await conferirSenha(v.data.senha, l?.senha_hash))) {
      await sistema((q) => auditar(q, u, 'login_falhou', 'na cópia dos dados'))
      return erro('A senha não confere.', 403)
    }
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
    if (e instanceof FilaCheia) return erro('Muita gente entrando agora. Tente de novo em instantes.', 503)
    console.error('[copia]', semDados(e))
    return erro('Não deu para montar a cópia. Tente de novo.', 500)
  } finally { montando.delete(u.empresa_id) }
}
