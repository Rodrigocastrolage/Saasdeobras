'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { reduzirFoto } from '@/lib/imagem'

export function EnviarFotos({ diarioId, rotulo }: { diarioId: string; rotulo: string }) {
  const [estado, setEstado] = useState<{ enviando?: string; erro?: string }>({})
  const rota = useRouter()
  async function enviar(arquivos: File[]) {
    let erro: string | undefined
    for (const [i, a] of arquivos.entries()) {
      setEstado({ enviando: `Enviando ${i + 1} de ${arquivos.length}…` })
      try {
        const r = await fetch(`/api/fotos?diario=${diarioId}`, { method: 'POST', body: await reduzirFoto(a) })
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
