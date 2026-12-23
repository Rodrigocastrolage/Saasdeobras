'use client'
import { useEffect, useState } from 'react'

type Pronto = { arquivo: File; url: string }

export function Relatorio({ obraId, nome, periodos, valores }: { obraId: string; nome: string; periodos: [string, string][]; valores: boolean }) {
  const [estado, setEstado] = useState<{ gerando?: boolean; erro?: string; pronto?: Pronto }>({})
  const url = estado.pronto?.url
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const compartilha = !!estado.pronto && typeof navigator.canShare === 'function' && navigator.canShare({ files: [estado.pronto.arquivo] })

  async function gerar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), tem = (n: string) => f.get(n) === 'on'
    setEstado({ gerando: true })
    try {
      const r = await fetch('/api/relatorio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ obra: obraId, dias: Number(f.get('dias')), mensagem: String(f.get('mensagem')), previsao: tem('previsao'), ocorrencias: tem('ocorrencias'), valores: tem('valores'), fotos: tem('fotos') }),
      })
      if (!r.ok) return setEstado({ erro: (await r.json().catch(() => null))?.erro ?? 'Não deu para montar o relatório. Tente de novo.' })
      const arquivo = new File([await r.blob()], `relatorio-${nome.normalize('NFKD').replace(/[^\w ]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'obra'}.pdf`, { type: 'application/pdf' })
      setEstado({ pronto: { arquivo, url: URL.createObjectURL(arquivo) } })
    } catch { setEstado({ erro: 'Sem conexão. Confira a internet e tente de novo.' }) }
  }

  return (
    <div className="duas">
      <section className="folha"><h2>O que vai no relatório</h2>
        <form className="formulario" onSubmit={gerar} onChange={() => estado.pronto && setEstado({})}>
          <label>Período<select name="dias" defaultValue="7">{periodos.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          <label>Recado para o cliente (opcional)<textarea name="mensagem" maxLength={1500} placeholder="Nesta semana terminamos a alvenaria. Na próxima começa a cobertura." /></label>
          <div className="formulario junto">
            <label className="caixa"><input type="checkbox" name="fotos" defaultChecked />Fotos do diário (até 12)</label>
            <label className="caixa"><input type="checkbox" name="previsao" defaultChecked />Previsão de entrega no ritmo atual</label>
            <label className="caixa"><input type="checkbox" name="ocorrencias" />Ocorrências do diário</label>
            {valores && <label className="caixa"><input type="checkbox" name="valores" />Valores: orçamento, recebido e gasto</label>}
          </div>
          <div className="acoes"><button className="botao" disabled={estado.gerando}>{estado.gerando ? 'Montando…' : 'Gerar PDF'}</button></div>
        </form>
      </section>
      <section className="folha" aria-live="polite"><h2>Enviar</h2>
        {estado.erro && <p className="aviso erro">{estado.erro}</p>}
        {estado.pronto ? <>
          <p>O relatório está pronto. Abra e confira antes de mandar.</p>
          <div className="acoes">
            {compartilha && <button type="button" className="botao" onClick={() => navigator.share({ files: [estado.pronto!.arquivo] }).catch(() => {})}>Enviar pelo WhatsApp ou e-mail</button>}
            <a className="botao discreto" href={estado.pronto.url} target="_blank" rel="noreferrer">Abrir</a>
            <a className="botao discreto" href={estado.pronto.url} download={estado.pronto.arquivo.name}>Baixar</a>
          </div>
        </> : <p className="suave">Escolha o que mostrar e toque em Gerar PDF. O arquivo aparece aqui para você conferir e mandar ao cliente.</p>}
      </section>
    </div>
  )
}
