import type { Metadata } from 'next'
import Link from 'next/link'
import { Chat, type Fala } from '@/componentes/chat'
import { comEmpresa } from '@/lib/banco'
import { buscarConversa, listarConversas } from '@/lib/conversas'
import { iaLigada } from '@/lib/ia'
import { buscarObra, ehUuid, listarObras } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Assistente' }

export default async function Assistente({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await exigir()
  const p = await searchParams
  const { obra, obras, conversas, conversa, falas } = await comEmpresa(u, async (q) => {
    const conversa = ehUuid(p.conversa) ? await buscarConversa(q, u, p.conversa) : undefined
    const id = conversa ? conversa.obra_id : p.obra
    return {
      conversa,
      falas: conversa ? await q<Fala>('select papel, conteudo from mensagens where conversa_id = $1 order by id limit 200', [conversa.id]) : [],
      obra: typeof id === 'string' ? await buscarObra(q, id) : null,
      obras: await listarObras(q),
      conversas: await listarConversas(q, u),
    }
  })
  const sugestoes = obra
    ? [...(pode(u, 'financeiro') ? ['Onde dá para economizar nesta obra?', 'Vou estourar o orçamento?'] : []), 'Quando a obra fica pronta e o que está atrasando?', 'O que preciso comprar nas próximas duas semanas?']
    : ['Quanto bloco e cimento para um muro de 20 m por 2 m?', 'Como evitar trinca no reboco?', 'Qual das minhas obras está mais atrasada?']
  return (
    <>
      <div className="topo">
        <h1>Assistente{obra && `: ${obra.nome}`}</h1>
        {(conversa || p.obra) && <Link className="botao discreto" href="/app/assistente">Nova conversa</Link>}
      </div>
      {!iaLigada() && <p className="aviso erro">O assistente ainda não foi ligado: falta configurar a chave da IA no servidor. O resto do sistema funciona normalmente.</p>}
      <div className="duas com-lado">
        <Chat key={`${conversa?.id}${obra?.id}`} obraId={obra?.id ?? null} conversaId={conversa?.id ?? null} iniciais={falas} sugestoes={sugestoes} />
        <section className="folha">
          <h2>Falar sobre</h2>
          <ul className="formulario" style={{ gap: '.5rem' }}>{obras.map((o) => <li key={o.id}><Link href={`/app/assistente?obra=${o.id}`}>{o.nome}</Link></li>)}</ul>
          {conversas.length > 0 && <><h2>Conversas</h2><ul className="formulario" style={{ gap: '.5rem' }}>{conversas.map((c) => <li key={c.id} className="pequeno"><Link href={`/app/assistente?conversa=${c.id}`}>{c.titulo}</Link></li>)}</ul></>}
        </section>
      </div>
    </>
  )
}
