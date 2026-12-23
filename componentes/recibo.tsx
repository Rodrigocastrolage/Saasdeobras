'use client'
import { useEffect, useState } from 'react'

/** Dois toques de propósito: o celular só deixa compartilhar logo depois de um toque, e o PDF demora a chegar. */
export function Recibo({ lancamento, tipo }: { lancamento: string; tipo: 'pagamento' | 'vale' }) {
  const [estado, setEstado] = useState<{ gerando?: boolean; erro?: string; pronto?: { arquivo: File; url: string } }>({})
  const url = estado.pronto?.url
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  async function gerar() {
    setEstado({ gerando: true })
    try {
      const r = await fetch('/api/recibo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lancamento, tipo }) })
      if (!r.ok) return setEstado({ erro: (await r.json().catch(() => null))?.erro ?? 'Não deu para montar o recibo. Tente de novo.' })
      const arquivo = new File([await r.blob()], `recibo-${tipo}.pdf`, { type: 'application/pdf' })
      setEstado({ pronto: { arquivo, url: URL.createObjectURL(arquivo) } })
    } catch { setEstado({ erro: 'Sem conexão. Confira a internet e tente de novo.' }) }
  }
  const p = estado.pronto
  if (p) return <>
    {typeof navigator.canShare === 'function' && navigator.canShare({ files: [p.arquivo] }) && <button type="button" className="linkbotao" onClick={() => navigator.share({ files: [p.arquivo] }).catch(() => {})}>Enviar recibo</button>}
    <a className="linkbotao alto" href={p.url} target="_blank" rel="noreferrer">Abrir recibo</a>
  </>
  return <>
    <button type="button" className="linkbotao" disabled={estado.gerando} onClick={gerar}>{estado.gerando ? 'Montando…' : 'Recibo'}</button>
    {estado.erro && <span role="alert" className="aviso erro">{estado.erro}</span>}
  </>
}
