'use client'
import { useState } from 'react'
import { data, mesAno, numero } from '@/lib/formato'

export type Ponto = { data: string; planejado: number; real: number | null }

/** Avanço planejado x real, em % da obra. */
export function Curva({ pontos }: { pontos: Ponto[] }) {
  const [foco, setFoco] = useState<number | null>(null)
  const L = 640, A = 250, e = 40, b = 26, t = 10, d = 40
  const t0 = Date.parse(pontos[0].data), t1 = Date.parse(pontos.at(-1)!.data)
  const xDe = (iso: string) => e + ((Date.parse(iso) - t0) / (t1 - t0)) * (L - e - d)
  const y = (v: number) => t + (1 - v / 100) * (A - t - b)
  const reais = pontos.filter((p) => p.real !== null)
  const linha = (ps: [number, number][]) => ps.map(([x, v], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${v.toFixed(1)}`).join('')
  const ultimo = reais.at(-1)
  const p = foco === null ? null : pontos[foco]
  const marcas = [0, 1, 2, 3].map((i) => new Date(t0 + ((t1 - t0) * i) / 3).toISOString().slice(0, 10))
  const mover = (n: number) => setFoco((f) => Math.min(pontos.length - 1, Math.max(0, (f ?? 0) + n)))

  return (
    <div className="formulario">
      <div className="grafico">
        <svg viewBox={`0 0 ${L} ${A}`} role="img" tabIndex={0}
          aria-label={`Avanço da obra: ${ultimo ? `${numero(Math.round(ultimo.real!))}% feito, contra ${numero(Math.round(ultimo.planejado))}% previsto` : 'sem avanço lançado'}. Use as setas para percorrer.`}
          onPointerMove={(ev) => {
            const r = ev.currentTarget.getBoundingClientRect()
            const x = ((ev.clientX - r.left) / r.width) * L
            setFoco(pontos.reduce((m, q, i) => (Math.abs(xDe(q.data) - x) < Math.abs(xDe(pontos[m].data) - x) ? i : m), 0))
          }}
          onPointerLeave={() => setFoco(null)} onBlur={() => setFoco(null)}
          onKeyDown={(ev) => { if (ev.key === 'ArrowRight') mover(1); if (ev.key === 'ArrowLeft') mover(-1) }}>
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}><line x1={e} x2={L - d} y1={y(v)} y2={y(v)} stroke="var(--linha)" /><text x={e - 8} y={y(v) + 4} textAnchor="end">{v}%</text></g>
          ))}
          {marcas.map((m, i) => <text key={i} x={xDe(m)} y={A - 6} textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>{mesAno(m)}</text>)}
          <path d={linha(pontos.map((q) => [xDe(q.data), y(q.planejado)]))} fill="none" stroke="var(--tracejado)" strokeWidth="2" strokeDasharray="5 4" />
          <path d={linha(reais.map((q) => [xDe(q.data), y(q.real!)]))} fill="none" stroke="var(--marca)" strokeWidth="2.5" strokeLinejoin="round" />
          {ultimo && <>
            <circle cx={xDe(ultimo.data)} cy={y(ultimo.real!)} r="5" fill="var(--marca)" stroke="var(--folha)" strokeWidth="2" />
            <text x={xDe(ultimo.data) + 9} y={y(ultimo.real!) + 14} style={{ fill: 'var(--tinta)', fontWeight: 600 }}>{Math.round(ultimo.real!)}%</text>
          </>}
          {p && <line x1={xDe(p.data)} x2={xDe(p.data)} y1={t} y2={A - b} stroke="var(--tinta)" />}
        </svg>
        {p && (
          <div className="dicaflutuante" style={xDe(p.data) > L / 2 ? { right: `${(1 - xDe(p.data) / L) * 100 + 2}%` } : { left: `${(xDe(p.data) / L) * 100 + 2}%` }}>
            <strong>{data(p.data)}</strong><br />
            {p.real !== null && <>Realizado: {numero(+p.real.toFixed(1))}%<br /></>}Previsto: {numero(+p.planejado.toFixed(1))}%
          </div>
        )}
      </div>
      <p className="legenda"><span><i />Realizado{ultimo && ` ${Math.round(ultimo.real!)}%`}</span><span><i className="plano" />Previsto{ultimo && ` ${Math.round(ultimo.planejado)}%`}</span></p>
    </div>
  )
}
