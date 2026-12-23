import { z } from 'zod'
import { comEmpresa, sistema } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { chavePublica, enderecoDePush, enviarPush } from '@/lib/push'
import { usuarioAtual } from '@/lib/sessao'

const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })
const chave = (bytes: number) => z.string().max(200).refine((s) => /^[\w-]+={0,2}$/.test(s) && Buffer.from(s, 'base64url').length === bytes)
const inscricao = z.object({ endpoint: z.string().refine(enderecoDePush), keys: z.object({ p256dh: chave(65), auth: chave(16) }) })
const MAX_APARELHOS = 10

async function ler(req: Request) {
  try { return JSON.parse(((await lerCorpo(req, 4096)) ?? '').toString()) as unknown } catch { return null }
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const corpo = await ler(req) // antes da sessão: corpo lento não pode atravessar uma troca de senha
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!chavePublica()) return erro('Os avisos ainda não foram ligados neste sistema.', 503)
  if (!(await dentroDoLimite(`push:${u.id}`, 30, 3600))) return erro('Muitas tentativas. Espere um pouco.', 429)
  const v = inscricao.safeParse(corpo)
  if (!v.success) return erro('Este navegador não é aceito para avisos.', 400)
  const { endpoint, keys } = v.data
  // Aparelho que mudou de pessoa passa para quem está usando agora; por isso roda fora da RLS.
  const nova = await sistema(async (q) => {
    // Dois comandos: num só, quem esperou a trava ainda enxergaria as sessões de antes da troca de senha.
    await q('select 1 from usuarios where id = $1 for update', [u.id])
    const [vale] = await q('select 1 from usuarios u where id = $1 and ativo and exists (select 1 from sessoes s where s.usuario_id = u.id)', [u.id])
    if (!vale) return null
    const [ja] = await q('select 1 from inscricoes_push where endereco = $1 and usuario_id = $2 and empresa_id = $3 and p256dh = $4 and auth = $5', [endpoint, u.id, u.empresa_id, keys.p256dh, keys.auth])
    if (ja) return ''
    await q('delete from inscricoes_push where endereco = $1', [endpoint])
    await q(`delete from inscricoes_push where id in (select id from inscricoes_push where usuario_id = $1 order by criado_em desc offset ${MAX_APARELHOS - 1})`, [u.id])
    return (await q<{ id: string }>('insert into inscricoes_push (empresa_id, usuario_id, endereco, p256dh, auth) values ($1,$2,$3,$4,$5) returning id', [u.empresa_id, u.id, endpoint, keys.p256dh, keys.auth]))[0].id
  })
  if (nova === null) return erro('Entre de novo para continuar.', 401)
  const teste = !nova || await enviarPush([{ id: nova, endereco: endpoint, ...keys }], { titulo: 'Avisos ligados', texto: 'É por aqui que o Obra Certa vai chamar quando a obra pedir atenção.', url: '/app', grupo: 'teste' }).catch(() => false)
  return Response.json({ ok: true, teste })
}

export async function DELETE(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  const v = z.object({ endpoint: z.string().max(1000) }).safeParse(await ler(req))
  if (v.success) await comEmpresa(u, (q) => q('delete from inscricoes_push where endereco = $1', [v.data.endpoint]))
  return Response.json({ ok: true })
}
