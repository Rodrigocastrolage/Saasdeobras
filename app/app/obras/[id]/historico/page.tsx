import Link from 'next/link'
import { Icone } from '@/componentes/icones'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, hoje } from '@/lib/formato'
import { FILTROS, lerFiltro, listarHistoricoDaObra, type Assunto, type Evento } from '@/lib/historico'
import { pode } from '@/lib/permissoes'

const formatar = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...o })
const mesPorExtenso = (iso: string) => { const t = formatar(iso, { month: 'long', year: 'numeric' }); return t[0].toUpperCase() + t.slice(1) }
const agrupar = <T,>(itens: T[], chave: (i: T) => string) => [...Map.groupBy(itens, chave)]

export default async function Historico({ params, searchParams }: PropsObra & { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { u, obra } = await obraDaPagina((await params).id)
  const valores = pode(u, 'financeiro'), { ver, antes } = lerFiltro((await searchParams) ?? {}, valores)
  const { eventos, proxima } = await comEmpresa(u, (q) => listarHistoricoDaObra(q, obra, { valores, ver, antes, hoje: hoje() }))
  const b = `/app/obras/${obra.id}/historico`
  const link = (v: Assunto | null, a?: string) => { const p = new URLSearchParams({ ...(v && { ver: v }), ...(a && { antes: a }) }).toString(); return p ? `${b}?${p}` : b }
  const filtros: [Assunto | null, string][] = [[null, 'Tudo'], ...(Object.entries(FILTROS) as [Assunto, string][]).filter(([k]) => valores || k !== 'dinheiro')]

  return (
    <>
      <Cabecalho titulo="Linha do tempo" sub={obra.nome} />
      <nav className="filtros" aria-label="O que mostrar">{filtros.map(([k, nome]) => <Link key={nome} href={link(k)} aria-current={k === ver ? 'true' : undefined}>{nome}</Link>)}</nav>
      {antes && <p><Link href={link(ver)}>Voltar para os mais recentes</Link></p>}
      {eventos.length ? agrupar(eventos, (e) => e.data.slice(0, 7)).map(([mes, doMes]) => (
        <section key={mes} className="folha">
          <h2>{mesPorExtenso(`${mes}-01`)}</h2>
          <ol className="tempo">{agrupar(doMes, (e) => e.data).map(([dia, doDia]) => (
            <li key={dia}>
              <h3><time dateTime={dia}><strong className="num">{dia.slice(8)}</strong> <span className="suave pequeno">{formatar(dia, { weekday: 'short' }).replace('.', '')}</span><span className="oculto"> {data(dia)}</span></time></h3>
              <ul>{doDia.map((e) => <Item key={e.id} e={e} />)}</ul>
            </li>))}
          </ol>
        </section>
      )) : <section className="folha"><h2>{ver || antes ? 'Nada por aqui' : 'A história da obra começa aqui'}</h2><p className="suave">{ver || antes ? 'Não há registro desse tipo neste período.' : 'Ela se monta sozinha com o que você lança no Diário, em Materiais e no Cronograma.'}</p></section>}
      {proxima && <p><Link className="botao discreto" href={link(ver, proxima)}>Ver mais antigos</Link></p>}
    </>
  )
}

const Item = ({ e }: { e: Evento }) => (
  <li>
    <span className={`ponto ${e.tom ? `t-${e.tom}` : ''}`}><Icone nome={e.assunto === 'avanco' ? 'cronograma' : e.assunto === 'material' ? 'materiais' : e.assunto} tamanho={16} /></span>
    <div>
      <div className="linha"><h4>{e.titulo}</h4>{e.valor && <span className={`mono ${e.assunto === 'dinheiro' && e.tom === 'bom' ? 't-bom' : ''}`}>{e.valor}</span>}</div>
      {e.aviso && <Status tom={e.tom ?? 'neutro'}>{e.aviso}</Status>}
      {e.detalhes.map((d, i) => <p key={i} className="suave">{d}</p>)}
      {!!e.fotos?.length && <div className="fotos">{e.fotos.map((f, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <a key={f} href={`/api/fotos/${f}`} target="_blank" rel="noreferrer"><img src={`/api/fotos/${f}`} alt={`Foto ${i + 1} de ${data(e.data)}`} loading="lazy" /></a>))}</div>}
    </div>
  </li>
)
