import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Chat } from '@/componentes/chat'
import { comEmpresa, sistema } from '@/lib/banco'
import { criarObraExemplo } from '@/lib/exemplo'
import Painel from '@/app/app/page'
import VisaoGeral from '@/app/app/obras/[id]/page'
import Materiais from '@/app/app/obras/[id]/materiais/page'
import Diario from '@/app/app/obras/[id]/diario/page'
import Cronograma from '@/app/app/obras/[id]/cronograma/page'
import Historico from '@/app/app/obras/[id]/historico/page'
import MaoDeObra from '@/app/app/obras/[id]/mao-de-obra/page'
import Ficha from '@/app/app/obras/[id]/mao-de-obra/[pessoa]/page'
import Contas from '@/app/app/obras/[id]/contas/page'
import Cotacoes from '@/app/app/obras/[id]/cotacoes/page'
import Cotacao from '@/app/app/obras/[id]/cotacoes/[cotacao]/page'
import Relatorio from '@/app/app/obras/[id]/relatorio/page'
import Ferramentas from '@/app/app/obras/[id]/ferramentas/page'
import Dinheiro from '@/app/app/obras/[id]/dinheiro/page'

const sessao = vi.hoisted(() => ({ u: null as null | { papel: string } }))
vi.mock('@/lib/sessao', async () => {
  const { pode } = await import('@/lib/permissoes')
  return { exigir: async (p?: never) => { if (p && !pode(sessao.u as never, p)) throw new Error('sem permissão'); return sessao.u } }
})
// Componente cliente: tudo que chega por prop vai para o navegador, mesmo sem aparecer na tela. Aqui as props viram texto.
const espiao = vi.hoisted(() => {
  const e = { props: [] as string[], espiar: ({ children, ...props }: { children?: ReactNode }) => { e.props.push(JSON.stringify(props)); return children } }
  return e
})
vi.mock('@/componentes/janela', () => ({ Janela: espiao.espiar }))
vi.mock('@/componentes/formulario', () => ({ Formulario: espiao.espiar, BotaoConfirmar: espiao.espiar }))
vi.mock('@/componentes/curva', () => ({ Curva: espiao.espiar }))
vi.mock('@/componentes/diario', () => ({ FormularioDiario: espiao.espiar }))
vi.mock('@/componentes/pedir-preco', () => ({ PedirPreco: espiao.espiar }))
vi.mock('@/componentes/relatorio', () => ({ Relatorio: espiao.espiar }))
vi.mock('@/componentes/fotos', () => ({ EnviarFotos: espiao.espiar }))

const DINHEIRO = /R\$|centavos|preco|preço|fornecedor|orcamento|orçamento|custo|caixa da obra|Depósito São José|Casa do Construtor|Areal do Vale|Folha da equipe|subiu|baixou|comparativo/i

async function empresa(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  return { id: u.id as string, empresa_id: e.id as string, empresa: nome, nome: 'x', email: 'x' }
}
type Pagina = (p: { params: Promise<{ id: string }> }) => Promise<ReactNode>
const abrir = async (pagina: Pagina, id: string) => {
  espiao.props = []
  const html = renderToStaticMarkup(await pagina({ params: Promise.resolve({ id }) }))
  return html + espiao.props.join('\n')
}

it('nenhuma tela entrega dinheiro ao perfil de campo, nem em prop; e obra de outra empresa não abre', async () => {
  const u = await empresa('telas'), outra = await empresa('telas-outra')
  const id = await comEmpresa(u, criarObraExemplo)
  const telas: Record<string, Pagina> = { Painel: Painel as Pagina, VisaoGeral, Materiais, Diario, Cronograma, Historico, MaoDeObra, Ferramentas }

  sessao.u = { ...u, papel: 'admin' }
  // Controle: prova que a busca acha dinheiro onde ele existe.
  for (const t of ['Painel', 'VisaoGeral', 'Materiais', 'Historico', 'MaoDeObra', 'Ferramentas']) expect(await abrir(telas[t], id), t).toMatch(DINHEIRO)

  sessao.u = { ...u, papel: 'campo' }
  for (const [t, pagina] of Object.entries(telas)) {
    const saida = await abrir(pagina, id)
    expect(saida, t).toContain('Casa térrea')
    expect(saida.match(DINHEIRO)?.[0], t).toBeUndefined()
  }
  for (const pagina of [Dinheiro, Contas, Cotacoes, Cotacao as Pagina, Ficha as Pagina, Relatorio]) await expect(abrir(pagina, id)).rejects.toThrow('sem permissão')

  sessao.u = { ...outra, papel: 'admin' }
  for (const pagina of [VisaoGeral, Materiais, Diario, Cronograma, Historico, Dinheiro, MaoDeObra, Ferramentas, Contas, Cotacoes, Cotacao as Pagina, Ficha as Pagina, Relatorio]) await expect(abrir(pagina, id)).rejects.toThrow(/404|NOT_FOUND/)
})

// A conversa guardada é montada no servidor: texto que trava a montagem trava o sistema para todas as empresas.
const montar = (conteudo: string) => renderToStaticMarkup(h(Chat, { obraId: null, conversaId: null, iniciais: [{ papel: 'assistant', conteudo }], sugestoes: [] }))
it('resposta hostil da IA não vira HTML nem link', () => {
  const s = montar('<img src=x onerror=alert(1)>\n- <script>alert(1)</script>: R$ 10\n- [a](javascript:alert(1))\n**<b>x</b>**')
  expect(s).not.toMatch(/<img|<script|<a |<b>/)
})
it('resposta hostil da IA não trava o servidor', () => {
  expect(montar('- Reforço da equipe: R$ 14.800,00')).toContain('<strong>R$ 14.800,00</strong>')
  // Melhor de três: máquina ocupada atrasa uma medida; texto que trava atrasa todas.
  const tempo = (t: string) => Math.min(...[1, 2, 3].map(() => { const inicio = performance.now(); montar(t); return performance.now() - inicio }))
  const casos: ((n: number) => string)[] = [
    (n) => `- aa:${' '.repeat(2 * n)}x`, (n) => `- ${':'.repeat(80)}${' '.repeat(2 * n)}x`, (n) => `- aa: R$ ${'1.'.repeat(n)}x`,
    (n) => '**a'.repeat(n), (n) => `- ${'*'.repeat(2 * n)}`, (n) => `${' '.repeat(2 * n)}x`,
  ]
  for (const texto of casos) {
    const cheio = tempo(texto(20_000)), nome = JSON.stringify(texto(20_000).slice(0, 12))
    expect(cheio, nome).toBeLessThan(3000)
    // Máquina lenta passa de 300 ms com texto honesto. O que trava é o tempo crescer mais que o texto: dobro do texto, 2x é normal e 4x é o defeito.
    if (cheio > 300) expect(cheio / tempo(texto(10_000)), nome).toBeLessThan(3)
  }
})
