'use client'
import { useState } from 'react'
import { adicionarCalculados } from '@/acoes/obras'
import { calcular, SERVICOS, type IdServico, type Servico } from '@/lib/calculadora'
import { lerNumero, quantidade } from '@/lib/formato'
import { Formulario } from './formulario'

export function Calculadora({ obras, obraId }: { obras: { id: string; nome: string }[]; obraId?: string }) {
  const [servico, setServico] = useState<IdServico>('concreto')
  const [campos, setCampos] = useState<Record<string, string>>({})
  const s: Servico = SERVICOS[servico]
  const de = (id: string, padrao?: number) => campos[`${servico}.${id}`] ?? (padrao === undefined ? '' : String(padrao).replace('.', ','))
  const mudar = (id: string, v: string) => setCampos((c) => ({ ...c, [`${servico}.${id}`]: v }))
  const valores = Object.fromEntries([...s.campos.map((c) => [c.id, lerNumero(de(c.id, c.padrao))]), ['perda', lerNumero(de('perda', 10))]])
  const itens = calcular(servico, valores)

  return (
    <div className="duas">
      <section className="folha">
        <label>Serviço
          <select value={servico} onChange={(e) => setServico(e.target.value as IdServico)}>
            {Object.entries(SERVICOS).map(([id, x]) => <option key={id} value={id}>{x.nome}</option>)}
          </select>
        </label>
        <div className="campos">
          {[...s.campos, { id: 'perda', rotulo: 'Perda', unidade: '%', padrao: 10 }].map((c) => (
            <label key={`${servico}.${c.id}`}>{c.rotulo}{c.unidade && ` (${c.unidade})`}
              <input inputMode="decimal" value={de(c.id, c.padrao)} onChange={(e) => mudar(c.id, e.target.value)} />
            </label>
          ))}
        </div>
        <p className="suave pequeno">{s.premissa}</p>
      </section>
      <section className="folha saida" aria-live="polite">
        <h2>Material necessário</h2>
        {itens ? <>
          <dl>{itens.map((i) => <div key={i.nome}><dt>{i.nome}</dt><dd>{quantidade(i.quantidade, i.unidade)}</dd></div>)}</dl>
          {obras.length > 0 && (
            <Formulario acao={adicionarCalculados} botao="Somar à lista da obra">
              <input type="hidden" name="servico" value={servico} />
              <input type="hidden" name="valores" value={JSON.stringify(valores)} />
              <label>Obra<select name="obra_id" defaultValue={obraId}>{obras.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</select></label>
            </Formulario>
          )}
        </> : <p className="suave">Preencha as medidas para ver as quantidades.</p>}
      </section>
    </div>
  )
}
