import { limparJpeg } from '@/lib/arquivo'
import { comEmpresa } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { contaNovaSemEspaco, freioContaNova, SEM_ESPACO, semEspacoParaFoto } from '@/lib/conta-nova'
import { dentroDoLimite } from '@/lib/limites'
import { mesmaOrigem } from '@/lib/origem'
import { ehUuid } from '@/lib/obra'
import { usuarioAtual } from '@/lib/sessao'

const MAXIMO = 3 * 1024 * 1024
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  const dono = req.headers.get('x-usuario') // a fila diz de quem é a foto; se outra pessoa entrou, espera a dona
  if (dono && dono !== u.id) return erro('Essa foto é de outra pessoa. Entre com a conta dela para enviar.', 401)
  const p = new URL(req.url).searchParams, diario = p.get('diario'), foto = p.get('id') ?? crypto.randomUUID() // da fila: reenviar não duplica
  if (!ehUuid(diario) || !ehUuid(foto) || !req.body) return erro('Diário inválido.', 400)
  if (!(await dentroDoLimite(`foto:${u.id}`, 120, 3600))) return erro('Muitas fotos seguidas. Tente mais tarde.', 429)
  const bruto = await lerCorpo(req, MAXIMO)
  if (!bruto) return erro('Foto grande demais (máximo 3 MB).', 413)
  const dados = limparJpeg(bruto) // a tela sempre converte para JPEG; outro formato traria GPS sem limpeza
  if (!dados) return erro('Não deu para ler essa foto. Tente outra.', 415)
  const freio = await freioContaNova(u.empresa_id, 'fotos', dados.length)
  if (freio) return erro(freio, 429) // a fila do aparelho guarda e tenta de novo depois
  return comEmpresa(u, async (q) => {
    const [d] = await q('select id from diarios where id = $1 for update', [diario])
    if (!d) return erro('Diário não encontrado.', 404)
    const [ja] = await q('select id from fotos where id = $1 and diario_id = $2', [foto, diario])
    if (ja) return Response.json({ id: ja.id })
    const [c] = await q('select count(*) as n from fotos where diario_id = $1', [diario])
    if (c.n >= 12) return erro('Cada dia aceita até 12 fotos.', 409)
    if (await contaNovaSemEspaco(q)) return erro(SEM_ESPACO, 429)
    const cheio = await semEspacoParaFoto(q, dados.length)
    if (cheio) return erro(cheio, 409)
    const [f] = await q('insert into fotos (id, diario_id, mime, dados) values ($4,$1,$2,$3) on conflict (id) do nothing returning id', [diario, 'image/jpeg', dados, foto])
    if (!f) return erro('Foto inválida.', 409)
    return Response.json({ id: f.id })
  })
}
