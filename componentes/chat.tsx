'use client'
import { Fragment, useEffect, useRef, useState } from 'react'

export type Fala = { papel: 'user' | 'assistant'; conteudo: string }

const CONSULTAS: Record<string, string> = {
  listar_obras: 'Vendo suas obras…', resumo_da_obra: 'Conferindo prazo e custo…', materiais_da_obra: 'Olhando o estoque…',
  gastos_da_obra: 'Somando os gastos…', diario_da_obra: 'Lendo o diário…', calcular_material: 'Fazendo a conta…',
}

const negrito = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))

/** Só parágrafo, lista e negrito. Nunca vira HTML, link ou imagem: resposta de IA é texto não confiável. */
function Texto({ children }: { children: string }) {
  const blocos: React.ReactNode[] = []
  let lista: string[] = []
  const fechar = () => { if (lista.length) blocos.push(<ul key={blocos.length}>{lista.map((l, i) => <li key={i}>{negrito(l)}</li>)}</ul>); lista = [] }
  for (const l of children.split('\n')) {
    const item = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/)
    if (item) { lista.push(item[1]); continue }
    fechar()
    if (l.trim()) blocos.push(<p key={blocos.length}>{negrito(l.replace(/^#+\s*/, ''))}</p>)
  }
  fechar()
  return <>{blocos}</>
}

export function Chat({ obraId, conversaId, iniciais, sugestoes }: { obraId: string | null; conversaId: string | null; iniciais: Fala[]; sugestoes: string[] }) {
  const [falas, setFalas] = useState(iniciais)
  const [status, setStatus] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [texto, setTexto] = useState('')
  const conversa = useRef(conversaId)
  const fim = useRef<HTMLDivElement>(null)
  useEffect(() => { if (falas.length) fim.current?.scrollIntoView({ block: 'nearest' }) }, [falas, status])

  async function perguntar(pergunta: string) {
    pergunta = pergunta.trim()
    if (!pergunta || status) return
    setTexto(''); setErro(null); setStatus('Pensando…')
    setFalas((f) => [...f, { papel: 'user', conteudo: pergunta }])
    let resposta = ''
    const receber = (linha: string) => {
      const m = JSON.parse(linha)
      if (m.t === 'inicio') conversa.current = m.conversa_id
      if (m.t === 'consulta') setStatus(CONSULTAS[m.v] ?? 'Consultando…')
      if (m.t === 'erro') setErro(m.v)
      if (m.t === 'texto') {
        const primeira = !resposta
        resposta += m.v
        setFalas((f) => [...(primeira ? f : f.slice(0, -1)), { papel: 'assistant', conteudo: resposta }])
      }
    }
    try {
      const r = await fetch('/api/assistente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pergunta, conversa_id: conversa.current, obra_id: obraId }),
      })
      if (!r.ok || !r.body) { setErro((await r.json().catch(() => null))?.erro ?? 'O assistente não respondeu. Tente de novo.'); return }
      const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader()
      let resto = ''
      for (;;) {
        const { done, value } = await leitor.read()
        if (done) break
        const linhas = (resto + value).split('\n')
        resto = linhas.pop()!
        linhas.filter(Boolean).forEach(receber)
      }
    } catch { setErro('A conexão caiu. Confira a internet e pergunte de novo.') } finally { setStatus(null) }
  }

  return (
    <section className="folha chat">
      <div className="falas">
        {!falas.length && <>
          <p className="suave">Pergunte sobre prazo, gasto, material ou qualquer dúvida de obra. As respostas usam o que está lançado no sistema.</p>
          <div className="sugestoes">{sugestoes.map((s) => <button key={s} type="button" onClick={() => perguntar(s)}>{s}</button>)}</div>
        </>}
        {falas.map((f, i) => f.papel === 'user'
          ? <div key={i} className="fala minha">{f.conteudo}</div>
          : <div key={i} className="fala"><Texto>{f.conteudo}</Texto></div>)}
        <p role="status" className="suave">{status}</p>
        {erro && <p role="alert" className="aviso erro">{erro}</p>}
        <div ref={fim} />
      </div>
      <form className="pergunta" onSubmit={(e) => { e.preventDefault(); perguntar(texto) }}>
        <label><span className="oculto">Sua pergunta</span>
          <textarea rows={1} maxLength={3000} value={texto} placeholder="Ex.: quanto cimento ainda preciso comprar?" onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); perguntar(texto) } }} />
        </label>
        <button className="botao" disabled={!!status || !texto.trim()}>Perguntar</button>
      </form>
    </section>
  )
}
