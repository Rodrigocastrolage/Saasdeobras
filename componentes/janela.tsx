'use client'
import { useId, useRef } from 'react'
import { Icone } from './icones'

/** Botão que abre um formulário por cima da página. Esc fecha; clicar fora não, para não perder o que foi digitado. */
export function Janela({ botao, titulo = botao, tipo = '', className, children }: { botao: string; titulo?: string; tipo?: string; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  return (
    <>
      <button type="button" className={className ?? `botao ${tipo}`} aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>{botao}</button>
      <dialog ref={ref} aria-labelledby={id}>
        <div className="janela" onClick={(e) => { if ((e.target as Element).closest('a')) ref.current?.close() }}>
          <header><h2 id={id}>{titulo}</h2><button type="button" className="fechar" aria-label="Fechar" onClick={() => ref.current?.close()}><Icone nome="fechar" /></button></header>
          {children}
        </div>
      </dialog>
    </>
  )
}
