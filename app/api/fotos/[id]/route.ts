import { comEmpresa } from '@/lib/banco'
import { ehUuid } from '@/lib/obra'
import { usuarioAtual } from '@/lib/sessao'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const u = await usuarioAtual()
  if (!u || !ehUuid(id)) return new Response(null, { status: 404 })
  const [f] = await comEmpresa(u, (q) => q<{ mime: string; dados: Uint8Array<ArrayBuffer> }>('select mime, dados from fotos where id = $1', [id]))
  if (!f) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(f.dados), {
    headers: {
      'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
    },
  })
}
