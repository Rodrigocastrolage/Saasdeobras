import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { lancarCompra } from '@/acoes/obras'
import Materiais from '@/app/app/obras/[id]/materiais/page'
import VisaoGeral from '@/app/app/obras/[id]/page'
import { comEmpresa, sistema } from '@/lib/banco'
import { ferramentas } from '@/lib/ia'
import { listarMateriais } from '@/lib/obra'
import type { Usuario } from '@/lib/permissoes'

// O comparativo de preços lê duas compras por material: não pode cruzar empresa, chegar ao campo, virar HTML nem quebrar com valor extremo.
const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u, exigir: async () => sessao.u }))
const espiao = vi.hoisted(() => {
  const e = { props: [] as string[], espiar: ({ children, ...props }: { children?: ReactNode }) => { e.props.push(JSON.stringify(props)); return children } }
  return e
})
vi.mock('@/componentes/janela', () => ({ Janela: espiao.espiar }))
vi.mock('@/componentes/formulario', () => ({ Formulario: espiao.espiar, BotaoConfirmar: espiao.espiar }))
vi.mock('@/componentes/curva', () => ({ Curva: espiao.espiar }))

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }
const HOSTIL = '<img src=x onerror=alert(1)>'

async function empresa(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' }
  const [obra, material] = await comEmpresa(u, async (q) => {
    const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Obra', current_date - 30, current_date + 90, 1000) returning id`)
    const [m] = await q(`insert into materiais (obra_id, nome, unidade, qtd_prevista) values ($1,'Tijolo','un',100) returning id`, [o.id])
    return [o.id as string, m.id as string]
  })
  const comprar = (como: Usuario, quantidade: string, total: string, data: string) => {
    sessao.u = como
    return lancarCompra(null, form({ material_id: material, quantidade, total, fornecedor: HOSTIL, data }))
  }
  return { u, obra, material, comprar }
}
const dia = (atras: number) => new Date(Date.now() - atras * 86_400_000).toISOString().slice(0, 10)
const abrir = async (pagina: typeof Materiais, id: string) => {
  espiao.props = []
  return renderToStaticMarkup(h('main', null, await pagina({ params: Promise.resolve({ id }) }) as ReactNode)) + espiao.props.join('\n')
}

it('variação de preço: isolada por empresa, invisível ao campo e com fornecedor sempre como texto', async () => {
  const a = await empresa('precos-a'), b = await empresa('precos-b')
  expect((await a.comprar(a.u, '100', '1.000', dia(10)))?.ok).toBeTruthy()
  expect((await a.comprar(a.u, '100', '1.370', dia(5)))?.alerta).toContain('37%')

  // Outra empresa: nem lança no material alheio, nem recebe o preço dele na mensagem, nem lê as compras.
  expect(await a.comprar(b.u, '1', '1', dia(1))).toEqual({ erro: 'Material não encontrado.' })
  expect(await comEmpresa(b.u, (q) => listarMateriais(q, a.obra))).toEqual([])
  const [m] = await comEmpresa(a.u, (q) => listarMateriais(q, a.obra))
  expect(m.compras.map((c) => c.total_centavos)).toEqual([137_000, 100_000])

  const VARIACAO = /subiu|baixou|comparativo|compra anterior|_anterior|variacao|diferenca|total_centavos|onerror/i
  const verTudo = async (papel: Usuario['papel']) => {
    const u = { ...a.u, papel }
    sessao.u = u
    const ia: string[] = []
    for (const f of ferramentas(u)) if (f.nome !== 'calcular_material') ia.push(await f.executar(JSON.stringify({ obra_id: a.obra, dias: 10 })))
    return { materiais: await abrir(Materiais, a.obra), geral: await abrir(VisaoGeral, a.obra), ia: ia.join('\n') }
  }
  const admin = await verTudo('admin'), campo = await verTudo('campo')
  for (const [onde, saida] of Object.entries(admin)) expect(saida, onde).toMatch(VARIACAO) // controle: a busca acha onde existe
  for (const [onde, saida] of Object.entries(campo)) {
    expect(saida, onde).toContain('Obra')
    expect(saida.match(VARIACAO)?.[0], onde).toBeUndefined()
  }
  expect(admin.materiais).toContain('&lt;img')
  expect(admin.materiais).not.toContain('<img')
  expect(admin.geral).not.toContain('<img')
})

it('valores extremos na compra não quebram a tela nem a mensagem', async () => {
  const a = await empresa('precos-extremos')
  const respostas = [await a.comprar(a.u, '1.000.000.000', '0,01', dia(10)), await a.comprar(a.u, '0,001', '1.000.000.000', dia(5))]
  sessao.u = a.u
  const saida = [...respostas.map((r) => r?.ok), respostas[1]?.alerta, await abrir(Materiais, a.obra), await abrir(VisaoGeral, a.obra)]
  for (const s of saida) { expect(s).toBeTruthy(); expect(s).not.toMatch(/NaN|Infinity|∞/) }
  expect((await a.comprar(a.u, '0', '10', dia(1)))?.erro).toBeTruthy()
})
