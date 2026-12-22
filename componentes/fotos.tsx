'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

/** Reduz no aparelho antes de enviar: economiza 4G e descarta o GPS gravado na foto. */
async function reduzir(arquivo: File) {
  const img = await createImageBitmap(arquivo)
  const f = Math.min(1, 1600 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * f); c.height = Math.round(img.height * f)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error())), 'image/jpeg', 0.8))
}

export function EnviarFotos({ diarioId, rotulo }: { diarioId: string; rotulo: string }) {
  const [estado, setEstado] = useState<{ enviando?: string; erro?: string }>({})
  const rota = useRouter()
  async function enviar(arquivos: File[]) {
    let erro: string | undefined
    for (const [i, a] of arquivos.entries()) {
      setEstado({ enviando: `Enviando ${i + 1} de ${arquivos.length}…` })
      try {
        const r = await fetch(`/api/fotos?diario=${diarioId}`, { method: 'POST', body: await reduzir(a) })
        if (!r.ok) { erro = (await r.json()).erro; break }
      } catch { erro = `Não deu para enviar ${a.name}. Confira a conexão e o formato da foto.`; break }
    }
    setEstado({ erro })
    rota.refresh()
  }
  return (
    <>
      <label className="maisfoto" title="Adicionar fotos"><span aria-hidden="true">+</span>
        <input type="file" aria-label={rotulo} className="oculto" accept="image/*" multiple disabled={!!estado.enviando} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) enviar(f) }} />
      </label>
      <span role="status" className="pequeno">{estado.enviando}{estado.erro && <span className="aviso erro">{estado.erro}</span>}</span>
    </>
  )
}
