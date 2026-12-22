import { expect, it, vi } from 'vitest'
import { editarObra, lancarCompra } from '@/acoes/obras'
import { cadastrar, linkDeSenha } from '@/acoes/conta'
import { comEmpresa, sistema } from '@/lib/banco'
import { listarMateriais } from '@/lib/obra'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/sessao', async (original) => ({ ...(await original<object>()), usuarioAtual: async () => sessao.u }))

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }

async function admin(email: string) {
  const [e] = await sistema((q) => q(`insert into empresas (nome) values ('acoes') returning id`))
  const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, email]))
  return (sessao.u = { id: u.id as string, empresa_id: e.id as string, empresa: 'acoes', nome: 'x', email, papel: 'admin' }) as { id: string; empresa_id: string }
}

it('mover etapas para data impossível é recusado e não grava nada', async () => {
  const u = await admin('datas@teste.com')
  const obra = await comEmpresa(u, async (q) => {
    const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2026-01-02',1000) returning id`)
    await q(`insert into etapas (obra_id, nome, peso, inicio_previsto, fim_previsto, ordem) values ($1,'e',1,'2030-01-01','2030-02-01',0)`, [o.id])
    return o.id as string
  })
  const mudar = (fim: string) => editarObra(null, form({ obra_id: obra, nome: 'o', endereco: '', tipo: 'reforma', area_m2: '10', inicio: '2026-01-01', fim_previsto: fim, orcamento: '1000', situacao: 'andamento', mover_etapas: 'on' }))
  expect((await mudar('2045-01-01'))?.erro).toMatch(/data impossível/)
  const ler = () => comEmpresa(u, async (q) => [(await q('select fim_previsto from obras'))[0].fim_previsto, (await q('select inicio_previsto from etapas'))[0].inicio_previsto])
  expect(await ler()).toEqual(['2026-01-02', '2030-01-01'])
  expect((await mudar('2026-01-04'))?.ok).toBeTruthy()
})

it('administrador não gera link de senha para si mesmo (sessão roubada viraria conta roubada)', async () => {
  const u = await admin('proprio@teste.com')
  expect((await linkDeSenha(null, form({ usuario_id: u.id })))?.erro).toMatch(/própria senha/)
})

it('em produção o cadastro só abre com CADASTRO_ABERTO=sim, mesmo chamando a ação direto', async () => {
  const novo = { empresa: 'Intrusa', nome: 'x', email: 'intrusa@teste.com', senha: 'laje batida na terca' }
  vi.stubEnv('NODE_ENV', 'production')
  try {
    for (const valor of ['', 'nao', 'true', 'SIM ']) {
      vi.stubEnv('CADASTRO_ABERTO', valor)
      expect((await cadastrar(null, form(novo)))?.erro, valor).toMatch(/cadastro está fechado/)
    }
    vi.stubEnv('CADASTRO_ABERTO', 'sim')
    expect((await cadastrar(null, form({ ...novo, senha: '123' })))?.erro).not.toMatch(/fechado/)
  } finally { vi.unstubAllEnvs() }
  expect(await sistema((q) => q(`select 1 from empresas where nome = 'Intrusa'`))).toEqual([])
})

it('compra avisa a mudança de preço, compara com a anterior pela data e não deixa campo lançar nem ver', async () => {
  const u = await admin('precos@teste.com')
  const [obra, m] = await comEmpresa(u, async (q) => {
    const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2026-12-01',1000) returning id`)
    const [k] = await q(`insert into materiais (obra_id, nome, unidade) values ($1,'Tijolo','un') returning id`, [o.id])
    return [o.id as string, k.id as string]
  })
  const comprar = async (data: string, total: string) => lancarCompra(null, form({ material_id: m, quantidade: '30.000', total, fornecedor: '', data }))
  expect((await comprar('2026-01-10', '60.000'))?.ok).toBe('Compra de Tijolo lançada.')
  expect((await comprar('2026-01-20', '0'))?.ok).toBe('Compra de Tijolo lançada.') // doação não vira comparação
  expect((await comprar('2026-02-10', '70.000'))?.alerta).toMatch(/subiu 16,7%.*10\.000,00 a mais/)
  expect(await comprar('2026-01-05', '90.000')).toEqual({ ok: 'Compra de Tijolo lançada.' }) // atrasada: nada antes dela
  const [t] = await comEmpresa(u, (q) => listarMateriais(q, obra, '2026-02-20'))
  expect(t.compras.map((c) => [c.data, c.total_centavos])).toEqual([['2026-02-10', 7_000_000], ['2026-01-10', 6_000_000]])
  sessao.u = { ...u, papel: 'campo' }
  const negado = await comprar('2026-02-11', '80.000')
  expect(negado?.ok).toBeUndefined()
  expect(JSON.stringify(negado)).not.toMatch(/R\$|subiu/)
})
