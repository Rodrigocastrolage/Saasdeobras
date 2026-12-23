import Link from 'next/link'
import { APP, dinheiroCurto, mesAno, numero, plural } from '@/lib/formato'
import { estoqueEmAlerta as emAlerta, type Dica } from '@/lib/previsao'
import type { Mes } from '@/lib/painel'
import { Icone, Simbolo } from './icones'

export const Marca = ({ href = '/', claro, tamanho }: { href?: string; claro?: boolean; tamanho?: number }) => (
  <Link className="marca" href={href}><Simbolo claro={claro} tamanho={tamanho} />{APP}</Link>
)

export const Cabecalho = ({ titulo, sub, children }: { titulo: string; sub?: React.ReactNode; children?: React.ReactNode }) => (
  <div className="cabecalho"><div><h1>{titulo}</h1>{sub && <p className="suave pequeno">{sub}</p>}</div>{children && <div className="acoes">{children}</div>}</div>
)

const ICONES = { bom: 'certo', atencao: 'alerta', ruim: 'relogio' } as const
export type Tom = keyof typeof ICONES | 'neutro'
export const Status = ({ tom, pilula, children }: { tom: Tom; pilula?: boolean; children: React.ReactNode }) => (
  <span className={`status ${tom}${pilula ? ' pilula' : ''}`}>{tom !== 'neutro' && <Icone nome={ICONES[tom]} tamanho={14} />}<span>{children}</span></span>
)

export const Prazo = ({ atraso, pilula }: { atraso: number | null; pilula?: boolean }) =>
  atraso === null ? null
    : atraso > 7 ? <Status tom="ruim" pilula={pilula}>{numero(atraso)} dias de atraso</Status>
    : atraso < -7 ? <Status tom="bom" pilula={pilula}>{numero(-atraso)} dias adiantada</Status>
    : <Status tom="bom" pilula={pilula}>No prazo</Status>

export const Indicador = ({ rotulo, valor, tom, children }: { rotulo: string; valor: React.ReactNode; tom?: Tom; children?: React.ReactNode }) => (
  <dl className="folha indicador"><dt>{rotulo}</dt><dd className={`valor ${tom ? `t-${tom}` : ''}`}>{valor}</dd>{children && <dd>{children}</dd>}</dl>
)

export function Avanco({ real, planejado }: { real: number; planejado?: number }) {
  return (
    <div className="formulario junto">
      <div className="barra" role="img" aria-label={`${Math.round(real)}% pronto${planejado === undefined ? '' : `, planejado ${Math.round(planejado)}%`}`}>
        <span style={{ width: `${Math.min(100, real)}%` }} />
        {planejado !== undefined && <i style={{ left: `${Math.min(100, planejado)}%` }} />}
      </div>
      <p className="pequeno num"><strong>{Math.round(real)}% pronto</strong>{planejado !== undefined && <span className="suave">, o plano pedia {Math.round(planejado)}% (traço)</span>}</p>
    </div>
  )
}

/** Anel do quanto está pronto; o risco marca onde o plano pedia estar hoje. */
export function Anel({ real, planejado }: { real: number; planejado?: number }) {
  const r = 52, volta = 2 * Math.PI * r, pct = Math.max(0, Math.min(100, real))
  return (
    <svg className="anel" viewBox="0 0 128 128" role="img" aria-label={`${Math.floor(real)}% pronto${planejado === undefined ? '' : `, o plano pedia ${Math.round(planejado)}%`}`}>
      <g transform="rotate(-90 64 64)" fill="none" strokeWidth="12">
        <circle cx="64" cy="64" r={r} stroke="var(--linha)" />
        {pct > 0 && <circle cx="64" cy="64" r={r} stroke="var(--marca)" strokeLinecap="round" strokeDasharray={`${(volta * pct) / 100} ${volta}`} />}
        {planejado !== undefined && <line x1="107" x2="125" y1="64" y2="64" stroke="var(--tinta)" strokeWidth="3" strokeLinecap="round" transform={`rotate(${Math.min(100, planejado) * 3.6} 64 64)`} />}
      </g>
      <text x="64" y="66" textAnchor="middle">{Math.floor(real)}%</text><text className="menor-t" x="64" y="83" textAnchor="middle">pronto</text>
    </svg>
  )
}

const NIVEL = { urgente: 'Urgente: ', atencao: 'Atenção: ', oportunidade: 'Economia: ' }

export const Alertas = ({ dicas }: { dicas: Dica[] }) => (
  <ul className="alertas">{dicas.map((d) => (
    <li key={d.titulo}><i className={d.nivel} aria-hidden="true" /><div><h3><span className="oculto">{NIVEL[d.nivel]}</span>{d.titulo}</h3><p>{d.detalhe}{!!d.economia_centavos && ` Em jogo: ${dinheiroCurto(d.economia_centavos)}.`}</p></div></li>))}</ul>
)

export const Economia = ({ dicas }: { dicas: Dica[] }) => (
  <ul className="economia">{dicas.map((d) => (
    <li key={d.titulo}><h3>{d.titulo}</h3><strong className="num">{!!d.economia_centavos && dinheiroCurto(d.economia_centavos)}</strong><p>{d.detalhe}</p></li>))}</ul>
)

export const Barras = ({ itens }: { itens: { nome: string; valor: number }[] }) => {
  const max = Math.max(...itens.map((i) => i.valor), 1)
  return (
    <ul className="barras">{itens.map((i) => (
      <li key={i.nome}><span>{i.nome}</span><span className="mono">{dinheiroCurto(i.valor)}</span><span className="barra"><span style={{ width: `${(i.valor / max) * 100}%` }} /></span></li>))}
    </ul>
  )
}

export const Meses = ({ meses }: { meses: Mes[] }) => {
  const max = Math.max(...meses.flatMap((m) => [m.entrou, m.saiu]), 1)
  return <>
    <ul className="meses">{meses.map((m) => {
      const texto = `${mesAno(`${m.mes}-01`)}: entrou ${dinheiroCurto(m.entrou)}, saiu ${dinheiroCurto(m.saiu)}`
      return (
        <li key={m.mes} title={texto}>
          <div aria-hidden="true"><i className="entrou" style={{ height: `${(m.entrou / max) * 100}%` }} /><i style={{ height: `${(m.saiu / max) * 100}%` }} /></div>
          <span aria-hidden="true">{mesAno(`${m.mes}-01`)}</span><span className="oculto">{texto}</span>
        </li>)
    })}</ul>
    <p className="legenda"><span><i className="bloco entrou" />Entrou</span><span><i className="bloco previsto" />Saiu</span></p>
  </>
}

/** Quanto o estoque ainda dura, em palavras. */
export const Duracao = ({ m }: { m: { dias_de_estoque: number | null; falta_comprar: number; estoque: number } }) => {
  if (m.dias_de_estoque === null) return <span className="suave">{m.estoque > 0 ? 'Sem uso recente' : 'Sem estoque'}</span>
  if (m.estoque <= 0) return <Status tom="ruim">Acabou</Status>
  return <Status tom={emAlerta(m) ? 'atencao' : 'bom'}>{plural(m.dias_de_estoque, 'dia', 'dias')}</Status>
}
export { emAlerta }
