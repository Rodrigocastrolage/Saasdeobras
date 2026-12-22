import type { Metadata } from 'next'
import Link from 'next/link'
import { Chat, type Fala } from '@/componentes/chat'
import { Janela } from '@/componentes/janela'
import { Cabecalho } from '@/componentes/pecas'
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
    <div className="conversa">
      <Cabecalho titulo="Assistente" sub={obra ? `Responde usando os dados de ${obra.nome}` : 'Responde usando os dados das suas obras'}>
        <Janela botao="Conversas" tipo="discreto">
          {obras.length > 0 && <div className="formulario junto"><h3>Falar sobre uma obra</h3><ul className="formulario">{obras.map((o) => <li key={o.id}><Link href={`/app/assistente?obra=${o.id}`}>{o.nome}</Link></li>)}</ul></div>}
          <div className="formulario junto"><h3>Conversas guardadas</h3>
            {conversas.length ? <ul className="formulario">{conversas.map((c) => <li key={c.id}><Link href={`/app/assistente?conversa=${c.id}`}>{c.titulo}</Link></li>)}</ul> : <p className="suave">Nenhuma ainda.</p>}</div>
        </Janela>
        {conversa && <Link className="botao discreto" href={`/app/assistente${obra ? `?obra=${obra.id}` : ''}`}>Nova conversa</Link>}
      </Cabecalho>
      {!iaLigada() && <p className="aviso erro">O assistente ainda não foi ligado: falta configurar a chave da IA no servidor. O resto do sistema funciona normalmente.</p>}
      <Chat key={`${conversa?.id}${obra?.id}`} obraId={obra?.id ?? null} conversaId={conversa?.id ?? null} iniciais={falas} sugestoes={sugestoes} />
    </div>
  )
}
