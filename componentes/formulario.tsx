'use client'
import { startTransition, useEffect, useRef, useState } from 'react'
import { useAcao, type Acao } from '@/componentes/acao'
import { Atualizar } from '@/componentes/atualizar'

/** Formulário ligado a uma Server Action: mostra erro sem apagar o que a pessoa digitou. */
export function Formulario({ acao, botao, children, limpar = false, tipo = '' }: {
  acao: Acao; botao: string; children?: React.ReactNode; limpar?: boolean; tipo?: string
}) {
  const [estado, enviar, pendente] = useAcao(acao)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!estado?.ok) return
    if (limpar) form.current?.reset()
    form.current?.querySelectorAll<HTMLInputElement>('input[type=password]').forEach((i) => { i.value = '' }) // não fica pronta para o próximo toque
  }, [estado, limpar])
  return (
    <form ref={form} action={enviar} className="formulario" onSubmit={(e) => {
      e.preventDefault()
      const fd = new FormData(e.currentTarget)
      startTransition(() => enviar(fd))
    }}>
      {children}
      <div className="acoes"><button className={`botao ${tipo}`} disabled={pendente}>{pendente ? 'Aguarde…' : botao}</button></div>
      <div role="status" aria-live="polite">
        {estado?.erro && <p className="aviso erro">{estado.erro}</p>}
        {estado?.atualizar && <Atualizar />}
        {estado?.ok && <p className="aviso ok">{estado.ok}</p>}
        {estado?.alerta && <p className="aviso atencao">{estado.alerta}</p>}
      </div>
      {estado?.link && <LinkCopiavel caminho={estado.link} />}
    </form>
  )
}

function LinkCopiavel({ caminho }: { caminho: string }) {
  const [copiado, setCopiado] = useState(false)
  const url = `${window.location.origin}${caminho}`
  return (
    <div className="copiavel">
      <label>Link<input readOnly value={url} onFocus={(e) => e.target.select()} /></label>
      <button type="button" className="botao discreto" onClick={() => navigator.clipboard.writeText(url).then(() => setCopiado(true))}>{copiado ? 'Copiado' : 'Copiar'}</button>
    </div>
  )
}

/** Ação de um clique que pede confirmação (excluir, cancelar). */
export function BotaoConfirmar({ acao, campos, texto, pergunta }: { acao: Acao; campos: Record<string, string>; texto: string; pergunta: string }) {
  const [estado, enviar, pendente] = useAcao(acao)
  return (
    <>
      <button type="button" className="linkbotao apagar" disabled={pendente} onClick={() => {
        if (!window.confirm(pergunta)) return
        const fd = new FormData()
        for (const [k, v] of Object.entries(campos)) fd.set(k, v)
        startTransition(() => enviar(fd))
      }}>{pendente ? 'Aguarde…' : texto}</button>
      {estado?.erro && <span role="alert" className="aviso erro">{estado.erro}</span>}
      {estado?.atualizar && <Atualizar />}
    </>
  )
}
