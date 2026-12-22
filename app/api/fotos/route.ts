import { comEmpresa } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { ehUuid } from '@/lib/obra'
import { usuarioAtual } from '@/lib/sessao'

const MAXIMO = 3 * 1024 * 1024
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

/** O tipo sai dos bytes do arquivo, nunca do nome nem do Content-Type enviado. */
function tipoReal(b: Buffer) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  const diario = new URL(req.url).searchParams.get('diario')
  if (!ehUuid(diario) || !req.body) return erro('Diário inválido.', 400)
  if (!(await dentroDoLimite(`foto:${u.id}`, 120, 3600))) return erro('Muitas fotos seguidas. Tente mais tarde.', 429)
  const dados = await lerCorpo(req, MAXIMO)
  if (!dados) return erro('Foto grande demais (máximo 3 MB).', 413)
  const mime = tipoReal(dados)
  if (!mime) return erro('Envie uma foto JPG, PNG ou WebP.', 415)
  return comEmpresa(u, async (q) => {
    const [d] = await q('select id from diarios where id = $1 for update', [diario])
    if (!d) return erro('Diário não encontrado.', 404)
    const [c] = await q('select count(*) as n from fotos where diario_id = $1', [diario])
    if (c.n >= 12) return erro('Cada dia aceita até 12 fotos.', 409)
    const [f] = await q('insert into fotos (diario_id, mime, dados) values ($1,$2,$3) returning id', [diario, mime, dados])
    return Response.json({ id: f.id })
  })
}
