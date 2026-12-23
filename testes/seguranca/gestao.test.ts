import { beforeAll, expect, it, vi } from 'vitest'
import * as g from '@/acoes/gestao'
import { excluirLancamento, lancarCompra } from '@/acoes/obras'
import { comEmpresa, sistema, type Linha } from '@/lib/banco'
import type { Estado } from '@/lib/acao'
import type { Usuario } from '@/lib/permissoes'
import { hoje, somarDias } from '@/lib/formato'
import { ferramentas } from '@/lib/ia'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))

type Acao = (e: Estado, fd: FormData) => Promise<Estado>
const fazer = async (acao: Acao, campos: Record<string, string>) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(campos)) fd.set(k, v)
  try { return await acao(null, fd) } catch (e) { if (/^ir:/.test((e as Error).message)) return { ok: (e as Error).message }; throw e }
}
const certo = async (acao: Acao, campos: Record<string, string>) => { const r = await fazer(acao, campos); expect(r?.erro).toBeUndefined(); return r }
let a: Usuario, b: Usuario, obra: string, obraB: string
const ler = (sql: string, v: unknown[] = []) => comEmpresa(a, (q) => q<Linha>(sql, v))
const lancamentos = () => ler('select tipo, categoria, descricao, valor_centavos from lancamentos where obra_id = $1 order by criado_em, descricao', [obra])
const dia = hoje(), O = () => ({ obra_id: obra })

beforeAll(async () => {
  const criar = async (nome: string) => {
    const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
    const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' }
    const [o] = await comEmpresa(u, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Obra','2026-01-01','2027-01-01',1000) returning id`))
    return [u, o.id as string] as const
  }
  ;[a, obra] = await criar('gestao-a'); [b, obraB] = await criar('gestao-b')
  sessao.u = a
})

it('conta: quitar lança uma vez só, desfazer e excluir o lançamento reabrem', async () => {
  await certo(g.criarConta, { ...O(), tipo: 'pagar', categoria: 'equipamento', descricao: 'Andaime', valor: '1.200,50', vencimento: dia, parcelas: '3', intervalo: 'mensal' })
  const contas = await ler('select * from contas where obra_id = $1 order by parcela', [obra])
  expect(contas.map((c) => [c.parcela, c.valor_centavos])).toEqual([[1, 120050], [2, 120050], [3, 120050]])
  expect(await lancamentos()).toEqual([]) // conta aberta ainda não é gasto
  const pagar = () => fazer(g.quitarConta, { conta_id: contas[0].id, data: dia, valor: '1.250' })
  const juntos = await Promise.all([pagar(), pagar()]) // toque duplo
  expect(juntos.filter((r) => r?.ok)).toHaveLength(1)
  expect(await lancamentos()).toEqual([{ tipo: 'gasto', categoria: 'equipamento', descricao: 'Andaime (1/3)', valor_centavos: 125000 }])
  await certo(g.reabrirConta, { conta_id: contas[0].id })
  expect(await lancamentos()).toEqual([])
  await pagar()
  const [l] = await ler('select lancamento_id as id from contas where id = $1', [contas[0].id])
  await certo(excluirLancamento, { lancamento_id: l.id })
  expect((await ler('select pago_em, lancamento_id from contas where id = $1', [contas[0].id]))[0]).toEqual({ pago_em: null, lancamento_id: null })
  await pagar()
  expect((await fazer(g.excluirConta, { conta_id: contas[0].id, seguintes: 'sim' }))?.erro).toMatch(/quitada/)
  await certo(g.excluirConta, { conta_id: contas[1].id, seguintes: 'sim' })
  expect(await ler('select parcela from contas where obra_id = $1', [obra])).toEqual([{ parcela: 1 }])
  for (const ruim of <Record<string, string>[]>[{ parcelas: '61' }, { parcelas: '1,5' }, { valor: '0' }, { vencimento: '2026-02-30' }, { tipo: 'receber', ja_lancado: 'on' }, { vencimento: '2100-12-01', parcelas: '2' }])
    expect((await fazer(g.criarConta, { ...O(), tipo: 'pagar', descricao: 'x', valor: '1', vencimento: dia, parcelas: '1', intervalo: 'mensal', ...ruim }))?.erro, JSON.stringify(ruim)).toBeTruthy()
  await comEmpresa(a, (q) => q('delete from lancamentos'))
})

it('compra a prazo cria boleto que não soma de novo como gasto', async () => {
  const [m] = await ler(`insert into materiais (obra_id, nome, unidade) values ($1,'Cimento','sc') returning id`, [obra])
  await certo(lancarCompra, { material_id: m.id, quantidade: '10', total: '400', fornecedor: 'Loja', data: dia, vencimento: somarDias(dia, 28) })
  const [c] = await ler('select * from contas where ja_lancado')
  expect([c.valor_centavos, c.descricao, c.vencimento]).toEqual([40000, 'Compra de Cimento', somarDias(dia, 28)])
  await certo(g.quitarConta, { conta_id: c.id, data: dia, valor: '999' })
  expect(await lancamentos()).toEqual([])
  await comEmpresa(a, (q) => q('delete from movimentos'))
  expect(await ler('select 1 from contas where ja_lancado')).toEqual([])
})

it('mão de obra: diária do dia, pagamento único e dia pago travado', async () => {
  await certo(g.criarTrabalhador, { ...O(), nome: 'Zé', funcao: 'Pedreiro', diaria: '200' })
  const [t] = await ler('select id from trabalhadores where obra_id = $1', [obra]), k = `t_${t.id}`
  sessao.u = { ...a, papel: 'campo' } // quem é de campo marca presença
  await certo(g.marcarPresenca, { ...O(), data: somarDias(dia, -1), [k]: '1' })
  sessao.u = a
  await certo(g.editarTrabalhador, { trabalhador_id: t.id, nome: 'Zé', funcao: '', diaria: '250', ativo: 'on' })
  await certo(g.marcarPresenca, { ...O(), data: dia, [k]: '0.5' })
  const pagar = () => fazer(g.pagarDiarias, { ...O(), trabalhador_id: 'todos', ate: dia, data: dia })
  expect((await Promise.all([pagar(), pagar()])).filter((r) => r?.ok)).toHaveLength(1)
  const [l] = await ler('select id, valor_centavos, categoria, descricao from lancamentos')
  expect([l.valor_centavos, l.categoria]).toEqual([32500, 'mao_de_obra']) // 200 de ontem + metade de 250
  expect(l.descricao).toContain('1,5 dia')
  expect((await fazer(g.marcarPresenca, { ...O(), data: dia, [k]: '' }))?.erro).toMatch(/já foi pago/)
  await certo(g.marcarPresenca, { ...O(), data: dia, [k]: '0.5' }) // sem mudança, passa
  expect((await fazer(g.excluirTrabalhador, { trabalhador_id: t.id }))?.erro).toBeTruthy()
  await certo(excluirLancamento, { lancamento_id: l.id })
  await certo(g.marcarPresenca, { ...O(), data: dia, [k]: '' })
  expect(await ler('select dias from presencas')).toEqual([{ dias: 1 }])
  expect((await fazer(g.marcarPresenca, { ...O(), data: dia, [k]: '9' }))?.erro).toBeTruthy()
})

it('empreita: soma os pagamentos, avisa se passar, e excluir não apaga o gasto', async () => {
  await certo(g.criarEmpreita, { ...O(), nome: 'Gesso', servico: 'Forro', valor: '1000' })
  const [e] = await ler('select id from empreitas')
  expect((await certo(g.pagarEmpreita, { empreita_id: e.id, valor: '600', data: dia }))?.ok).toContain('400,00')
  expect((await certo(g.pagarEmpreita, { empreita_id: e.id, valor: '500', data: dia }))?.alerta).toContain('100,00')
  await certo(g.excluirEmpreita, { empreita_id: e.id })
  expect((await lancamentos()).map((l) => l.valor_centavos)).toEqual([60000, 50000])
})

it('cotação: compra com frete rateado, sem comprar o mesmo item duas vezes', async () => {
  const [m1, m2] = await ler(`insert into materiais (obra_id, nome, unidade) values ($1,'Areia','m³'), ($1,'Brita','m³') returning id`, [obra])
  const r = await certo(g.criarCotacao, { ...O(), titulo: 'Cotação', [`q_${m1.id}`]: '10', [`q_${m2.id}`]: '5' })
  const cotacao = r!.ok!.split('/').at(-1)!
  const itens = await ler('select id, material_id from cotacao_itens where cotacao_id = $1', [cotacao])
  const i1 = itens.find((i) => i.material_id === m1.id)!.id, i2 = itens.find((i) => i.material_id === m2.id)!.id
  await certo(g.salvarProposta, { cotacao_id: cotacao, fornecedor: 'Loja A', frete: '40', [`p_${i1}`]: '30', [`p_${i2}`]: '20' }) // 300 + 100 + 40
  const [p] = await ler('select id from propostas')
  const comprar = () => fazer(g.comprarDaCotacao, { proposta_id: p.id, data: dia, frete: '40', vencimento: somarDias(dia, 5), [`i_${i1}`]: 'on', [`i_${i2}`]: 'on' })
  expect((await Promise.all([comprar(), comprar()])).filter((x) => x?.ok)).toHaveLength(1)
  expect((await ler('select total_centavos from movimentos order by total_centavos')).map((x) => x.total_centavos)).toEqual([11000, 33000]) // frete 3:1
  expect((await ler('select valor_centavos from contas where ja_lancado')).map((x) => x.valor_centavos)).toEqual([44000])
  expect((await fazer(g.criarCotacao, { ...O(), titulo: '' }))?.erro).toBeTruthy()
  expect((await fazer(g.salvarProposta, { cotacao_id: cotacao, fornecedor: 'B', [`p_${i1}`]: 'abc' }))?.erro).toBeTruthy()
})

it('perfil de campo e outra empresa não alcançam nada disso', async () => {
  const [conta] = await ler('select id from contas limit 1'), [t] = await ler('select id from trabalhadores'), [c] = await ler('select id from cotacoes'), [p] = await ler('select id from propostas'), [m] = await ler('select id from materiais limit 1')
  await certo(g.criarEmpreita, { ...O(), nome: 'E', servico: 's', valor: '1' })
  const [e] = await ler('select id from empreitas'), [i] = await ler('select id from cotacao_itens limit 1')
  const pedidos: [Acao, Record<string, string>][] = [
    [g.criarConta, { ...O(), tipo: 'pagar', descricao: 'x', valor: '1', vencimento: dia, parcelas: '1', intervalo: 'mensal' }], [g.quitarConta, { conta_id: conta.id, data: dia }], [g.reabrirConta, { conta_id: conta.id }],
    [g.excluirConta, { conta_id: conta.id, seguintes: 'nao' }], [g.criarTrabalhador, { ...O(), nome: 'x', diaria: '1' }], [g.editarTrabalhador, { trabalhador_id: t.id, nome: 'x', diaria: '1' }], [g.excluirTrabalhador, { trabalhador_id: t.id }],
    [g.criarVale, { trabalhador_id: t.id, valor: '1', data: dia }], [g.desfazerPagamento, { lancamento_id: conta.id }],
    [g.pagarDiarias, { ...O(), trabalhador_id: 'todos', ate: dia, data: dia }], [g.criarEmpreita, { ...O(), nome: 'x', servico: 'x', valor: '1' }], [g.pagarEmpreita, { empreita_id: e.id, valor: '1', data: dia }], [g.excluirEmpreita, { empreita_id: e.id }],
    [g.criarCotacao, { ...O(), [`q_${m.id}`]: '1' }], [g.salvarProposta, { cotacao_id: c.id, fornecedor: 'x', [`p_${i.id}`]: '1' }], [g.excluirProposta, { proposta_id: p.id }], [g.excluirCotacao, { cotacao_id: c.id }], [g.comprarDaCotacao, { proposta_id: p.id, data: dia, frete: '0', [`i_${i.id}`]: 'on' }],
  ]
  // Toda ação do arquivo entra na lista; só marcar presença é liberado ao campo.
  expect(new Set(pedidos.map(([f]) => f)).size).toBe(Object.keys(g).length - 1)
  const foto = () => ler(`select (select jsonb_agg(c order by id) from contas c) as c, (select jsonb_agg(l order by id) from lancamentos l) as l, (select jsonb_agg(x order by id) from trabalhadores x) as t, (select count(*) from cotacoes) as k, (select count(*) from propostas) as p, (select count(*) from movimentos) as m, (select count(*) from empreitas) as e`)
  const antes = await foto()
  for (const u of [{ ...a, papel: 'campo' }, b, null]) {
    sessao.u = u
    for (const [f, campos] of pedidos) expect(u ? (await fazer(f, campos))?.erro : (await fazer(f, campos))?.ok, f.name).toBeTruthy()
  }
  sessao.u = b
  await fazer(g.marcarPresenca, { ...O(), data: dia, [`t_${t.id}`]: '1' })
  await fazer(g.marcarPresenca, { obra_id: obraB, data: dia, [`t_${t.id}`]: '1' })
  // Material de outra empresa não entra na cotação da própria obra.
  expect((await fazer(g.criarCotacao, { obra_id: obraB, [`q_${m.id}`]: '1' }))?.erro).toBeTruthy()
  sessao.u = a
  expect(await foto()).toEqual(antes)
  expect((await ler('select count(*) as n from presencas'))[0].n).toBe(1)
})

it('nome de pessoa não vai para a IA, nem depois de quitar a conta ou excluir a empreita', async () => {
  sessao.u = a
  const [o] = await ler(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Nomes','2026-01-01','2027-01-01',1000) returning id`), n = { obra_id: o.id as string }
  await certo(g.criarConta, { ...n, tipo: 'pagar', categoria: 'servico', descricao: 'Frete da areia', pessoa: 'ZEFERINO', valor: '10', vencimento: dia, parcelas: '1', intervalo: 'mensal' })
  await certo(g.quitarConta, { conta_id: (await ler('select id from contas where obra_id = $1', [o.id]))[0].id, data: dia })
  await certo(g.criarEmpreita, { ...n, nome: 'ZEFERINO', servico: 'Telhado', valor: '100' })
  const [e] = await ler('select id from empreitas where obra_id = $1', [o.id])
  await certo(g.pagarEmpreita, { empreita_id: e.id, valor: '50', data: dia })
  await certo(g.excluirEmpreita, { empreita_id: e.id })
  await certo(g.criarTrabalhador, { ...n, nome: 'ZEFERINO', diaria: '200' })
  const [t] = await ler('select id from trabalhadores where obra_id = $1', [o.id])
  await certo(g.marcarPresenca, { ...n, data: dia, [`t_${t.id}`]: '1' })
  await certo(g.pagarDiarias, { ...n, trabalhador_id: 'todos', ate: dia, data: dia })
  const saida = (await Promise.all(ferramentas(a).filter((f) => f.nome !== 'calcular_material').map((f) => f.executar(JSON.stringify({ obra_id: o.id, dias: 10 }))))).join('\n')
  expect(saida).toContain('Frete da areia')
  expect(saida).toContain('Pagamento de empreita')
  expect(saida).not.toContain('ZEFERINO')
  // Teto por obra: 300 pessoas.
  await ler(`insert into trabalhadores (obra_id, nome, diaria_centavos) select $1, 'P' || i, 1 from generate_series(2, 300) i returning id`, [o.id])
  expect((await fazer(g.criarTrabalhador, { ...n, nome: 'A mais', diaria: '1' }))?.erro).toContain('limite')
  expect((await fazer(g.criarEmpreita, { ...n, nome: 'x', servico: 'x', valor: '0,0001' }))?.erro).toContain('R$ 0,01')
})
