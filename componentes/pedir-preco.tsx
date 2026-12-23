'use client'
import { useState } from 'react'
import { Janela } from './janela'

export function PedirPreco({ texto }: { texto: string }) {
  const [msg, setMsg] = useState(texto), [copiado, setCopiado] = useState(false)
  return (
    <Janela botao="Pedir preço" tipo="discreto">
      <label>Mensagem para as lojas<textarea rows={12} value={msg} onChange={(e) => { setMsg(e.target.value); setCopiado(false) }} /></label>
      <div className="acoes">
        <a className="botao" href={`https://wa.me/?text=${encodeURIComponent(msg.toWellFormed())}`} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>
        <button type="button" className="botao discreto" onClick={() => navigator.clipboard.writeText(msg).then(() => setCopiado(true), () => {})}>{copiado ? 'Copiado' : 'Copiar'}</button>
      </div>
    </Janela>
  )
}
