import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import * as f from '@/acoes/ferramentas'
import { avisosDaObra } from '@/lib/avisos'
import { alugueisAbertos } from '@/lib/aluguel'
import { comEmpresa, sistema, type Linha } from '@/lib/banco'
import { hoje, somarDias } from '@/lib/formato'
import { analisarObra, buscarObra } from '@/lib/obra'
import type { Papel, Usuario } from '@/lib/permissoes'

const s = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => s.u }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))

const fd = (o: Record<string, string>) => { const d = new FormData(); for (const k in o) d.set(k, o[k]); return d }
let a: Usuario, b: Usuario, obra: string, obra2: string, obraB: string
const como = (papel: Papel) => { s.u = { ...a, papel } }
const ler = (sql: string, v: unknown[] = []) => comEmpresa(a, (q) => q<Linha>(sql, v))
const dia = hoje()
const ALUGUEL = { nome: 'Betoneira', quantidade: '1', locadora: 'Loca', valor: '90', periodo: 'dia', inicio: somarDias(dia, -6), devolver_em: somarDias(dia, -1) }
const novaObra = async (u: Usuario) => (await comEmpresa(u, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2027-01-01',1) returning id`)))[0].id as string
const alugar = async (x = {}) => {
  expect((await f.criarAluguel(null, fd({ obra_id: obra, ...ALUGUEL, ...x })))?.erro).toBeUndefined()
  return (await ler('select id from equipamentos where obra_id = $1 order by criado_em desc limit 1', [obra]))[0].id as string
}
const propria = async () => {
  expect((await f.criarFerramenta(null, fd({ obra_id: obra, nome: 'Furadeira', quantidade: '1', onde: 'Almoxarifado' })))?.erro).toBeUndefined()
  return (await ler('select id from equipamentos where obra_id = $1 order by criado_em desc limit 1', [obra]))[0].id as string
}

beforeAll(async () => {
  const criar = async (nome: string) => {
    const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
    return { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' } as Usuario
  }
  a = await criar('ferr-a'); b = await criar('ferr-b')
  obraB = await novaObra(b)
})
beforeEach(async () => { como('admin'); obra = await novaObra(a); obra2 = await novaObra(a) })

it('aluguel vira gasto uma vez só, e só no acerto', async () => {
  const id = await alugar(), gastos = () => ler('select categoria, descricao, valor_centavos from lancamentos where obra_id = $1', [obra])
  const acertar = (x = {}) => f.acertarAluguel(null, fd({ equipamento_id: id, valor: '500', como: 'dinheiro', data: dia, ...x }))
  expect((await acertar())?.erro).toMatch(/devolução/)
  expect((await f.devolverAluguel(null, fd({ equipamento_id: id, data: somarDias(dia, -7) })))?.erro).toMatch(/retirada/)
  const d = await Promise.all([1, 2].map(() => f.devolverAluguel(null, fd({ equipamento_id: id, data: dia })))) // toque duplo
  expect(d.filter((r) => r?.ok)).toHaveLength(1)
  expect(await gastos()).toEqual([])
  expect((await acertar({ data: somarDias(dia, 9) }))?.erro).toMatch(/futura/)
  expect((await acertar({ como: '' }))?.erro).toMatch(/Escolha/)
  const r = await Promise.all([acertar(), acertar()])
  expect(r.filter((x) => x?.ok)).toHaveLength(1)
  expect(await gastos()).toEqual([{ categoria: 'equipamento', descricao: 'Aluguel de Betoneira', valor_centavos: 50_000 }])
  expect((await f.desfazerDevolucao(null, fd({ equipamento_id: id })))?.erro).toBeTruthy()
  expect((await f.excluirFerramenta(null, fd({ equipamento_id: id })))?.ok).toBeTruthy()
  expect(await gastos()).toHaveLength(1)
})

it('acerto em Contas cria a conta; “já lançado” não cria nada', async () => {
  for (const [modo, contas] of [['contas', 1], ['ja_lancado', 1]] as const) {
    const id = await alugar()
    await f.devolverAluguel(null, fd({ equipamento_id: id, data: dia }))
    expect((await f.acertarAluguel(null, fd({ equipamento_id: id, valor: '540', como: modo, data: somarDias(dia, 9) })))?.ok).toBeTruthy()
    expect(await ler('select valor_centavos, categoria, pessoa, ja_lancado from contas where obra_id = $1', [obra])).toEqual(Array(contas).fill({ valor_centavos: 54_000, categoria: 'equipamento', pessoa: 'Loca', ja_lancado: false }))
    expect(await ler('select 1 from lancamentos where obra_id = $1', [obra])).toEqual([])
  }
})

it('lugar: a própria muda de obra e guarda o caminho; a alugada não sai; a de outra empresa não aparece', async () => {
  const id = await propria(), mudar = (x: Record<string, string>) => f.mudarLugar(null, fd({ equipamento_id: id, obra_id: obra2, onde: '2º andar', responsavel: 'Zé', ...x }))
  como('campo')
  expect((await mudar({}))?.ok).toBe('Lugar atualizado.')
  expect((await mudar({}))?.ok).toBe('Nada mudou.')
  expect(await ler('select obra_id, onde, responsavel from equipamentos where id = $1', [id])).toEqual([{ obra_id: obra2, onde: '2º andar', responsavel: 'Zé' }])
  expect(await ler('select obra_id, onde from equipamento_locais where equipamento_id = $1 order by criado_em', [id])).toEqual([{ obra_id: obra, onde: 'Almoxarifado' }, { obra_id: obra2, onde: '2º andar' }])
  expect((await mudar({ obra_id: obraB }))?.erro).toBeTruthy()
  como('admin')
  const alugada = await alugar()
  expect((await mudar({ equipamento_id: alugada }))?.erro).toMatch(/obra que paga/)
  s.u = b
  for (const r of [await mudar({ obra_id: obraB }), await f.excluirFerramenta(null, fd({ equipamento_id: id })), await f.devolverAluguel(null, fd({ equipamento_id: alugada, data: dia })), await f.criarFerramenta(null, fd({ obra_id: obra, nome: 'x', quantidade: '1' }))]) expect(r?.erro).toMatch(/não encontrad/)
})

it('histórico de lugares fica nos 30 mais novos', async () => {
  const id = await propria()
  for (let i = 0; i < 33; i++) await f.mudarLugar(null, fd({ equipamento_id: id, obra_id: obra, onde: `L${i}` }))
  const l = await ler('select onde from equipamento_locais where equipamento_id = $1 order by criado_em desc', [id])
  expect(l).toHaveLength(30)
  expect(l[0].onde).toBe('L32')
})

it('campo só muda lugar e devolve; o aviso dele não tem valor', async () => {
  const id = await alugar()
  como('campo')
  const E = { equipamento_id: id }
  for (const r of [await f.criarFerramenta(null, fd({ obra_id: obra, nome: 'x', quantidade: '1' })), await f.criarAluguel(null, fd({ obra_id: obra, ...ALUGUEL })), await f.editarFerramenta(null, fd({ ...E, nome: 'x', quantidade: '1' })), await f.editarAluguel(null, fd({ ...E, ...ALUGUEL })), await f.desfazerDevolucao(null, fd(E)), await f.acertarAluguel(null, fd({ ...E, valor: '1', como: 'dinheiro', data: dia })), await f.excluirFerramenta(null, fd(E))])
    expect(r?.erro).toMatch(/permissão/)
  const avisos = (valores: boolean, situacao = 'andamento') => comEmpresa(a, async (q) => {
    const o = { ...(await buscarObra(q, obra))!, situacao } as NonNullable<Awaited<ReturnType<typeof buscarObra>>>
    return JSON.stringify(avisosDaObra({ obra: o, ...(await analisarObra(q, o)), contas: [], alugueis: await alugueisAbertos(q, obra, valores) }, valores, dia))
  })
  expect(await avisos(true)).toMatch(/Devolução atrasada: Betoneira.*R\$/)
  for (const sit of ['andamento', 'pausada', 'concluida']) {
    expect(await avisos(false, sit)).toContain('Devolução atrasada: Betoneira')
    expect(await avisos(false, sit)).not.toMatch(/R\$|centavos|custa/)
  }
  expect((await f.devolverAluguel(null, fd({ ...E, data: dia })))?.ok).toBeTruthy()
  expect(await avisos(false)).not.toContain('Betoneira')
  expect(await avisos(true)).toContain('Falta acertar o aluguel')
})

it('valores e datas ruins são recusados, e a edição não troca o tipo', async () => {
  for (const x of [{ quantidade: '0' }, { quantidade: '1,5' }, { valor: '0' }, { valor: '-1' }, { periodo: 'ano' }, { devolver_em: somarDias(dia, -7) }, { inicio: '2026-02-30' }, { nome: '' }])
    expect((await f.criarAluguel(null, fd({ obra_id: obra, ...ALUGUEL, ...x })))?.erro, JSON.stringify(x)).toBeTruthy()
  const id = await propria()
  expect((await f.editarAluguel(null, fd({ equipamento_id: id, ...ALUGUEL })))?.erro).toBeTruthy()
  expect((await f.devolverAluguel(null, fd({ equipamento_id: id, data: dia })))?.erro).toMatch(/não é alugada/)
  await ler(`insert into equipamentos (obra_id, nome) select $1, 'n' || n from generate_series(1, 499) n`, [obra])
  expect((await f.criarFerramenta(null, fd({ obra_id: obra, nome: 'x', quantidade: '1' })))?.erro).toMatch(/limite de 500/)
})
