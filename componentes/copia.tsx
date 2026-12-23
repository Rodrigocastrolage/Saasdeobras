'use client'
import { useEffect, useState } from 'react'

const TIPO = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Dois toques de propósito, como no recibo: o celular só deixa compartilhar logo depois de um toque. */
export function Copia({ nome }: { nome: string }) {
  const [estado, setEstado] = useState<{ gerando?: boolean; erro?: string; pronto?: { arquivo: File; url: string } }>({})
  const url = estado.pronto?.url
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  async function gerar() {
    setEstado({ gerando: true })
    try {
      const r = await fetch('/api/copia', { method: 'POST' })
      if (!r.ok) return setEstado({ erro: (await r.json().catch(() => null))?.erro ?? 'Não deu para montar a cópia. Tente de novo.' })
      const arquivo = new File([await r.blob()], nome, { type: TIPO })
      setEstado({ pronto: { arquivo, url: URL.createObjectURL(arquivo) } })
    } catch { setEstado({ erro: 'Sem conexão. Confira a internet e tente de novo.' }) }
  }
  const p = estado.pronto
  return (
    <div aria-live="polite" className="formulario">
      {estado.erro && <p className="aviso erro">{estado.erro}</p>}
      {p ? <>
        <p>A planilha está pronta. Ela tem valores, nomes e telefones: guarde em lugar seguro.</p>
        <div className="acoes">
          {typeof navigator.canShare === 'function' && navigator.canShare({ files: [p.arquivo] }) && <button type="button" className="botao" onClick={() => navigator.share({ files: [p.arquivo] }).catch(() => {})}>Salvar ou enviar</button>}
          <a className="botao discreto" href={p.url} download={p.arquivo.name}>Baixar</a>
        </div>
      </> : <div className="acoes"><button type="button" className="botao" disabled={estado.gerando} onClick={gerar}>{estado.gerando ? 'Montando…' : 'Gerar planilha'}</button></div>}
    </div>
  )
}
