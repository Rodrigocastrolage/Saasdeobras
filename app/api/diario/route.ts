import { revalidatePath } from 'next/cache'
import { comEmpresa } from '@/lib/banco'
import { contaNovaSemEspaco, freioContaNova, SEM_ESPACO } from '@/lib/conta-nova'
import { lerCorpo } from '@/lib/corpo'
import { diarioEnviado } from '@/lib/diario'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { usuarioAtual } from '@/lib/sessao'

const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

/** Grava o dia vindo da fila do aparelho. Rota em vez de ação porque a fila reenvia sozinha, até depois de versão nova. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  let bruto: unknown // lido antes da sessão: corpo lento não pode atravessar uma troca de senha
  try { bruto = JSON.parse(((await lerCorpo(req, 65_536)) ?? '').toString()) } catch { /* cai na validação */ }
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para enviar.', 401)
  if (!pode(u, 'campo')) return erro('Seu perfil não tem permissão para isso.', 403)
  // Quem estava usando o aparelho quando escreveu pode não ser quem entrou agora.
  if (req.headers.get('x-usuario') !== u.id) return erro('Esse registro é de outra pessoa. Entre com a conta dela para enviar.', 401)
  if (!(await dentroDoLimite(`diario:${u.id}`, 200, 3600))) return erro('Muitos envios seguidos. Tente mais tarde.', 429)
  const v = diarioEnviado.safeParse(bruto)
  if (!v.success) return erro(v.error.issues[0].message, 400)
  const d = v.data
  const freio = await freioContaNova(u.empresa_id, 'dados', Buffer.byteLength(d.atividades + d.ocorrencias))
  if (freio) return erro(freio, 429)
  const r = await comEmpresa(u, async (q) => {
    const [obra] = await q('select 1 from obras where id = $1', [d.obra_id])
    if (!obra) return erro('Essa obra não existe mais.', 404)
    if (await contaNovaSemEspaco(q)) return erro(SEM_ESPACO, 429)
    const [novo] = await q(`insert into diarios (id, obra_id, data, clima_manha, clima_tarde, praticavel, equipe, atividades, ocorrencias) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning id`,
      [d.id, d.obra_id, d.data, d.clima_manha, d.clima_tarde, !d.parado, d.equipe, d.atividades, d.ocorrencias])
    if (novo) return Response.json({ id: d.id })
    const [meu] = await q('select 1 from diarios where id = $1 and obra_id = $2 and autor_id = $3', [d.id, d.obra_id, u.id])
    return meu ? Response.json({ id: d.id }) : erro('Já existe diário desse dia. Exclua o antigo ou escolha outra data.', 409)
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return r
}
