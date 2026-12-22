import Link from 'next/link'
import { APP, dinheiroCurto, numero } from '@/lib/formato'
import type { Dica } from '@/lib/previsao'

export const Marca = ({ href = '/' }: { href?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <Link className="marca" href={href}><img src="/icon.svg" alt="" />{APP}</Link>
)

export function Avanco({ real, planejado }: { real: number; planejado?: number }) {
  return (
    <div className="formulario" style={{ gap: '.5rem' }}>
      <div className="barra" role="img" aria-label={`${Math.round(real)}% pronto${planejado === undefined ? '' : `, planejado ${Math.round(planejado)}%`}`}>
        <span style={{ width: `${Math.min(100, real)}%` }} />
        {planejado !== undefined && <i style={{ left: `${Math.min(100, planejado)}%` }} />}
      </div>
      <p className="pequeno num"><strong>{Math.round(real)}% pronto</strong>{planejado !== undefined && <span className="suave">, o plano pedia {Math.round(planejado)}% (traço)</span>}</p>
    </div>
  )
}

const NIVEL = { urgente: ['Urgente', 'ruim'], atencao: ['Atenção', 'medio'], oportunidade: ['Economia', 'bom'] } as const

export const ListaDicas = ({ dicas }: { dicas: Dica[] }) => (
  <ul className="dicas">
    {dicas.map((d, i) => (
      <li key={i}>
        <span className={`selo ${NIVEL[d.nivel][1]}`}>{NIVEL[d.nivel][0]}</span>
        <div className="texto"><h3>{d.titulo}</h3><p>{d.detalhe}</p></div>
        {!!d.economia_centavos && <p className="ganho">{dinheiroCurto(d.economia_centavos)}<small>em jogo</small></p>}
      </li>
    ))}
  </ul>
)

export const Barras = ({ itens }: { itens: { nome: string; valor: number }[] }) => {
  const max = Math.max(...itens.map((i) => i.valor), 1)
  return (
    <ul className="barras">
      {itens.map((i) => (
        <li key={i.nome} title={`${i.nome}: ${dinheiroCurto(i.valor)}`}>
          <span>{i.nome}</span><strong className="num">{dinheiroCurto(i.valor)}</strong>
          <span className="barra"><span style={{ width: `${(i.valor / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  )
}

export const Selo = ({ atraso }: { atraso: number | null }) =>
  atraso === null ? null
    : atraso > 7 ? <span className="selo ruim">{numero(atraso)} dias de atraso</span>
    : atraso < -7 ? <span className="selo bom">{numero(-atraso)} dias adiantada</span>
    : <span className="selo bom">No prazo</span>
