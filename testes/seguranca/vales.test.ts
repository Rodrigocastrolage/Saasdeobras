import { writeFileSync } from 'node:fs'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import * as g from '@/acoes/gestao'
import { excluirLancamento } from '@/acoes/obras'
import { POST } from '@/app/api/recibo/route'
import { comEmpresa, sistema, type Linha } from '@/lib/banco'
import { dadosDoRecibo } from '@/lib/equipe-obra'
import { hoje, somarDias } from '@/lib/formato'
import { ferramentas } from '@/lib/ia'
import { diariasEmAberto } from '@/lib/painel'
import type { Usuario } from '@/lib/permissoes'
import { gerarRecibo } from '@/lib/recibo-pdf'

const s = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => s.u }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))
const fd = (o: Record<string, string>) => { const d = new FormData(); for (const k in o) d.set(k, o[k]); return d }
let a: Usuario, b: Usuario, obra: string, ze: string
const dia = hoje()
const ler = (sql: string, v: unknown[] = []) => comEmpresa(a, (q) => q<Linha>(sql, v))
const vale = (valor: string, quem = ze) => g.criarVale(null, fd({ trabalhador_id: quem, valor, data: dia }))
const pagar = (quem = 'todos') => g.pagarDiarias(null, fd({ obra_id: obra, trabalhador_id: quem, ate: dia, data: dia }))
const gastos = async () => (await ler('select valor_centavos as v from lancamentos where obra_id = $1 order by criado_em, valor_centavos', [obra])).map((l) => l.v)
const aberto = () => comEmpresa(a, (q) => diariasEmAberto(q, obra))
const trabalhar = async (n: number, quem = ze) => { for (let i = 0; i < n; i++) await ler('insert into presencas (obra_id, trabalhador_id, data, dias, diaria_centavos) values ($1,$2,$3,1,20000)', [obra, quem, somarDias(dia, -i)]) }
const pessoa = async (nome: string) => (await ler(`insert into trabalhadores (obra_id, nome, funcao, diaria_centavos) values ($1,$2,'Pedreiro',20000) returning id`, [obra, nome]))[0].id as string

beforeAll(async () => {
  const criar = async (nome: string) => {
    const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
    return { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' } as Usuario
  }
  a = await criar('vale-a'); b = await criar('vale-b')
})
beforeEach(async () => {
  s.u = a
  obra = (await ler(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Casa','2026-01-01','2027-01-01',1) returning id`))[0].id
  ze = await pessoa('Zé')
})

it('vale sai do caixa na hora e do próximo pagamento: o total gasto é igual ao das diárias', async () => {
  await trabalhar(3) // 3 x R$ 200 = R$ 600
  expect((await vale('100'))?.ok).toBeTruthy()
  expect((await vale('50'))?.alerta).toBeUndefined()
  expect(await aberto()).toBe(45_000) // 600 - 150
  const r = await Promise.all([pagar(), pagar()]) // toque duplo
  expect(r.filter((x) => x?.ok)).toHaveLength(1)
  expect(await gastos()).toEqual([10_000, 5_000, 45_000]) // soma 600
  expect(await aberto()).toBe(0)
  const [{ id: pagamento }] = await ler('select lancamento_id as id from presencas where obra_id = $1 limit 1', [obra])
  const [v] = await ler('select lancamento_id as id from vales where obra_id = $1 limit 1', [obra])
  expect((await excluirLancamento(null, fd({ lancamento_id: v.id })))?.erro).toMatch(/já foi descontado/)
  expect((await g.desfazerPagamento(null, fd({ lancamento_id: pagamento })))?.ok).toBeTruthy()
  expect(await aberto()).toBe(45_000)
  expect((await excluirLancamento(null, fd({ lancamento_id: v.id })))?.ok).toBeTruthy()
  expect(await ler('select 1 from vales where obra_id = $1', [obra])).toHaveLength(1)
})

it('vale igual às diárias quita sem gasto novo, e desfazer não apaga o vale', async () => {
  await trabalhar(2)
  await vale('150'); await vale('250') // 400 = 2 x 200
  expect((await pagar())?.ok).toMatch(/Diárias quitadas.*400,00/)
  expect(await gastos()).toEqual([15_000, 25_000])
  const [{ id }] = await ler('select lancamento_id as id from presencas where obra_id = $1 limit 1', [obra])
  const recibo = await comEmpresa(a, (q) => dadosDoRecibo(q, id, 'pagamento'))
  expect(recibo).toMatchObject({ bruto: 40_000, liquido: 0, nome: 'Zé' })
  expect((await g.desfazerPagamento(null, fd({ lancamento_id: id })))?.ok).toBeTruthy()
  expect(await gastos()).toEqual([15_000, 25_000])
  expect(await ler('select 1 from vales where obra_id = $1 and acerto_id is null', [obra])).toHaveLength(2)
  expect(await ler('select 1 from presencas where obra_id = $1 and lancamento_id is null', [obra])).toHaveLength(2)
})

it('recibo de dias quitados por vale leva a data do acerto, e quem sai da obra perde o telefone', async () => {
  await trabalhar(1)
  await g.criarVale(null, fd({ trabalhador_id: ze, valor: '200', data: somarDias(dia, -5) }))
  await pagar()
  const [{ id }] = await ler('select lancamento_id as id from presencas where obra_id = $1', [obra])
  expect((await comEmpresa(a, (q) => dadosDoRecibo(q, id, 'pagamento')))?.data).toBe(dia)
  expect((await comEmpresa(a, (q) => dadosDoRecibo(q, id, 'vale')))?.data).toBe(somarDias(dia, -5))
  const editar = (x = {}) => g.editarTrabalhador(null, fd({ trabalhador_id: ze, nome: 'Zé', diaria: '200', telefone: '(11) 99999-0000', ...x }))
  await editar({ ativo: 'on' })
  expect((await ler('select telefone from trabalhadores where id = $1', [ze]))[0].telefone).toBe('(11) 99999-0000')
  await editar()
  expect((await ler('select telefone from trabalhadores where id = $1', [ze]))[0].telefone).toBe('')
  expect((await editar({ telefone: 'javascript:1' }))?.erro).toMatch(/telefone/)
})

it('excluir um pagamento no meio de outro não dá dia por pago sem pagar', async () => {
  for (let i = 0; i < 12; i++) {
    const p = await pessoa(`Q${i}x`)
    await trabalhar(2, p) // hoje e ontem, R$ 200 cada
    await g.pagarDiarias(null, fd({ obra_id: obra, trabalhador_id: p, ate: somarDias(dia, -1), data: dia }))
    const [{ id }] = await ler('select lancamento_id as id from presencas where trabalhador_id = $1 and lancamento_id is not null', [p])
    await Promise.all([1, 2, 3].map(() => ler('select pg_sleep(0.02)'))) // abre as conexões antes, senão um chega tarde
    await Promise.all([pagar(p), excluirLancamento(null, fd({ lancamento_id: id }))])
    const [t] = await ler(`select (select coalesce(sum(dias * diaria_centavos), 0)::bigint from presencas where trabalhador_id = $1 and lancamento_id is not null) as pagos, (select coalesce(sum(valor_centavos), 0)::bigint from lancamentos where descricao like '%Q${i}x%' and obra_id = $2) as saiu`, [p, obra])
    expect(t.pagos).toBe(t.saiu)
  }
})

it('vale maior que as diárias espera, sem travar o pagamento dos outros', async () => {
  const ana = await pessoa('Ana')
  await trabalhar(1); await trabalhar(1, ana)
  expect((await vale('300'))?.alerta).toMatch(/100,00/) // 300 - 200
  expect(await aberto()).toBe(20_000) // só Ana; o vale de Zé não abate o dela
  expect((await pagar(ze))?.erro).toMatch(/maior que as diárias.*Zé/)
  expect(await pagar()).toMatchObject({ ok: expect.stringMatching(/200,00.*1 pessoa/), alerta: expect.stringContaining('Zé') })
  expect(await ler('select 1 from presencas where trabalhador_id = $1 and lancamento_id is null', [ze])).toHaveLength(1)
})

it('excluir o vale no mesmo instante do pagamento nunca deixa a conta errada', async () => {
  for (let i = 0; i < 6; i++) {
    const p = await pessoa(`P${i}`)
    await trabalhar(2, p)
    await vale('100', p)
    const [v] = await ler('select lancamento_id as id from vales where trabalhador_id = $1', [p])
    await Promise.all([pagar(p), excluirLancamento(null, fd({ lancamento_id: v.id }))])
    // Pago ou não, o que saiu do caixa tem de bater com o que consta: R$ 400 pelos 2 dias.
    const [t] = await ler(`select (select count(*) from presencas where trabalhador_id = $1 and lancamento_id is not null) as pagos, (select coalesce(sum(valor_centavos), 0)::bigint from lancamentos where descricao like '%P${i}%' and obra_id = $2) as saiu`, [p, obra])
    if (t.pagos) expect(t.saiu).toBe(40_000)
  }
})

it('campo e outra empresa não lançam vale, não desfazem nem tiram recibo; pessoa com vale não some', async () => {
  await trabalhar(1); await vale('50')
  const [v] = await ler('select lancamento_id as id from vales where obra_id = $1', [obra])
  const recibo = (o: object, origem = 'https://app.com') => POST(new Request('https://app.com/api/recibo', { method: 'POST', body: JSON.stringify(o), headers: { origin: origem, host: 'app.com' } }))
  const R = { lancamento: v.id, tipo: 'vale' }
  s.u = { ...a, papel: 'campo' }
  for (const r of [await vale('1'), await g.desfazerPagamento(null, fd({ lancamento_id: v.id }))]) expect(r?.erro).toMatch(/permissão/)
  expect((await recibo(R)).status).toBe(403)
  const ia = (await Promise.all(ferramentas(s.u as Usuario).filter((f) => f.nome !== 'calcular_material').map((f) => f.executar(JSON.stringify({ obra_id: obra, dias: 9 }))))).join()
  expect(ia).not.toMatch(/Zé|vale/i)
  s.u = b
  expect((await vale('1'))?.erro).toMatch(/não encontrada/)
  expect((await recibo(R)).status).toBe(404)
  s.u = null
  expect((await recibo(R)).status).toBe(401)
  s.u = a
  expect((await recibo(R, 'https://mau.com')).status).toBe(403)
  expect((await recibo({ ...R, tipo: 'x' })).status).toBe(400)
  expect((await recibo({ ...R, tipo: 'pagamento' })).status).toBe(404) // ainda é só vale
  const r = await recibo(R)
  expect([r.status, r.headers.get('cache-control')]).toEqual([200, 'no-store'])
  expect((await ferramentas(a).find((f) => f.nome === 'gastos_da_obra')!.executar(JSON.stringify({ obra_id: obra })))).not.toContain('Zé')
  await ler('delete from presencas where trabalhador_id = $1', [ze])
  expect((await g.excluirTrabalhador(null, fd({ trabalhador_id: ze })))?.erro).toMatch(/vale/)
  for (const x of ['0', '-1', 'abc', '200000']) expect((await vale(x))?.erro, x).toBeTruthy()
  await expect(ler('insert into vales (obra_id, trabalhador_id, valor_centavos, data, lancamento_id) select $1, $2, 1, $3, gen_random_uuid()', [obra, ze, dia])).rejects.toMatchObject({ code: '23503' })
})

it('recibo aguenta nome comprido, símbolo estranho e muitos dias', async () => {
  const dias = Array.from({ length: 400 }, (_, i) => ({ data: somarDias('2025-01-01', i), dias: i % 2 ? 1 : 0.5 }))
  const d = { tipo: 'pagamento' as const, nome: 'W'.repeat(120), funcao: 'x 😀', obra: 'O'.repeat(120), endereco: '', data: dia, bruto: 9e9, liquido: 8e9, dias, vales: dias.map((x) => ({ data: x.data, valor: 100 })) }
  for (const x of [d, { ...d, nome: 'João da Silva', funcao: 'Pedreiro', obra: 'Casa térrea', dias: dias.slice(0, 5), vales: [{ data: '2025-01-02', valor: 15000 }], bruto: 90000, liquido: 75000 }]) {
    const pdf = await gerarRecibo(x, 'Construtora Boa Vista')
    expect(pdf.toString('latin1', 0, 5)).toBe('%PDF-')
    if (process.env.GRAVAR_RECIBO) writeFileSync(process.env.GRAVAR_RECIBO, pdf)
  }
})
