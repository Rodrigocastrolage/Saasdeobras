'use client'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { avisarMudanca, comTrava, descartar, enviar, guardar, type Item } from '@/lib/fila'
import { plural } from '@/lib/formato'
import { reduzirFoto } from '@/lib/imagem'

const MAX_FOTOS = 12
/** Guarda no aparelho antes de enviar: se o sinal cair, nada se perde. */
export function FormularioDiario({ usuario, obra, children }: { usuario: string; obra: { id: string; nome: string }; children: React.ReactNode }) {
  const [estado, setEstado] = useState<{ indo?: string; erro?: string; ok?: string }>({}), [fotos, setFotos] = useState(0)
  const form = useRef<HTMLFormElement>(null), rota = useRouter()

  async function salvar(f: HTMLFormElement) {
    const campos: Record<string, string> = {}
    for (const [k, v] of new FormData(f)) if (typeof v === 'string') campos[k] = v
    const arquivos = [...(f.elements.namedItem('fotos') as HTMLInputElement).files ?? []]
    if (arquivos.length > MAX_FOTOS) return setEstado({ erro: `Escolha até ${MAX_FOTOS} fotos por dia.` })
    setEstado({ indo: arquivos.length ? 'Preparando as fotos…' : 'Salvando…' })
    const item: Item = { id: crypto.randomUUID(), usuario, obra_id: obra.id, obra: obra.nome, campos, fotos: [], criado: Date.now() }
    for (const a of arquivos) {
      try { item.fotos.push({ id: crypto.randomUUID(), dados: await reduzirFoto(a) }) } catch { return setEstado({ erro: `Não deu para abrir a foto ${a.name}. Tire essa foto da lista e salve de novo.` }) }
    }
    setEstado({ indo: 'Salvando…' })
    let guardado = false
    const r = await comTrava(async () => {
      // Dentro da trava: a fila não pega o mesmo registro enquanto este envio acontece.
      try { await guardar(item); guardado = true } catch { /* sem armazenamento: só com internet */ }
      const r = await enviar(item, async (i) => { if (guardado) await guardar(i) })
      if (guardado && r.tipo !== 'depois') await descartar(item.id)
      return r
    })
    avisarMudanca()
    if (r.tipo === 'recusado') return setEstado({ erro: r.erro })
    if (r.tipo === 'depois' && !guardado) return setEstado({ erro: `${r.erro ?? 'Sem internet.'} Este navegador não deixa guardar no aparelho: não feche a página e tente de novo.` })
    form.current?.reset(); setFotos(0)
    if (r.tipo === 'depois') {
      navigator.storage?.persist?.().catch(() => {})
      return setEstado({ ok: `Guardado neste aparelho. ${r.erro ? `${r.erro} ` : ''}Vai sozinho quando der para enviar.` })
    }
    setEstado(r.aviso ? { erro: r.aviso } : { ok: 'Diário salvo.' })
    rota.refresh()
  }

  return (
    <form ref={form} className="formulario" onSubmit={(e) => { e.preventDefault(); void salvar(e.currentTarget).catch(() => setEstado({ erro: 'Não deu para salvar. Tente de novo.' })) }}>
      {children}
      <label>Fotos do dia (até {MAX_FOTOS})<input type="file" name="fotos" accept="image/*" multiple onChange={(e) => setFotos(e.target.files?.length ?? 0)} /></label>
      <div className="acoes"><button className="botao cheio" disabled={!!estado.indo}>{estado.indo ?? (fotos ? `Salvar o dia com ${plural(fotos, 'foto', 'fotos')}` : 'Salvar o dia')}</button></div>
      <div role="status" aria-live="polite">{estado.erro && <p className="aviso erro">{estado.erro}</p>}{estado.ok && <p className="aviso ok">{estado.ok}</p>}</div>
    </form>
  )
}
