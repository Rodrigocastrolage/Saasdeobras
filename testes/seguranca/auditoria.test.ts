import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { alterarMembro, entrar } from '@/acoes/conta'
import * as g from '@/acoes/gestao'
import { adicionarCalculados, criarExemplo, criarMaterial, excluirMovimento, excluirObra, lancarNota } from '@/acoes/obras'
import { semDados } from '@/lib/acao'
import { comEmpresa, sistema, type Linha } from '@/lib/banco'
import { hoje, somarDias } from '@/lib/formato'
import { limparLimites } from '@/lib/limites'
import type { Usuario } from '@/lib/permissoes'
import { gerarHash } from '@/lib/senha'

const s = vi.hoisted(() => ({ u: null as unknown, ip: '1.1.1.1' }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-real-ip': s.ip }), cookies: async () => ({ get: () => undefined, set: () => {} }) }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))
vi.mock('@/lib/sessao', async (o) => ({ ...(await o<object>()), usuarioAtual: async () => s.u }))

const f = (o: Record<string, string>) => { const d = new FormData(); for (const k in o) d.set(k, o[k]); return d }
const ir = async (p: Promise<{ ok?: string; erro?: string } | null>) => { try { return await p } catch (e) { if (/^ir:/.test((e as Error).message)) return { ok: (e as Error).message }; throw e } }
const SENHA = 'laje batida na terca'
const login = (email: string, senha: string) => ir(entrar(null, f({ email, senha })))
let empresa: string, a: Usuario, b: Usuario, obra: string
const ler = (sql: string, v: unknown[] = []) => comEmpresa(a, (q) => q<Linha>(sql, v))

beforeAll(async () => {
  vi.stubEnv('CABECALHO_IP', 'x-real-ip')
  const hash = await gerarHash(SENHA)
  empresa = (await sistema((q) => q(`insert into empresas (nome) values ('auditoria') returning id`)))[0].id
  const pessoa = async (email: string) => {
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,$3,'admin') returning id`, [empresa, email, hash]))
    return { id: p.id, empresa_id: empresa, empresa: 'auditoria', nome: 'x', email, papel: 'admin' } as Usuario
  }
  a = await pessoa('a@auditoria.com'); b = await pessoa('b@auditoria.com')
})
beforeEach(async () => {
  s.u = a
  obra = (await ler(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2027-01-01',1) returning id`))[0].id
})
afterAll(() => vi.unstubAllEnvs())

it('uma máquina só não tranca a conta de outra pessoa, e continua bloqueada ela mesma', async () => {
  s.ip = '6.6.6.6'
  for (let i = 0; i < 45; i++) await login(a.email, 'errada')
  expect((await login(a.email, SENHA))?.erro).toMatch(/Muitas tentativas/)
  s.ip = '2.2.2.2'
  expect((await login(a.email, SENHA))?.ok).toBe('ir:/app')
}, 60_000)

it('ataque de várias máquinas à mesma conta ainda é barrado', async () => {
  for (let m = 0; m < 5; m++) { s.ip = `9.9.9.${m}`; for (let i = 0; i < 8; i++) await login(b.email, 'errada') }
  s.ip = '9.9.9.99'
  expect((await login(b.email, 'errada'))?.erro).toMatch(/Muitas tentativas/)
}, 60_000)

it('IP bloqueado não cria linha nova, e a faxina apaga só o que venceu', async () => {
  const linhas = async () => (await sistema((q) => q('select count(*) as n from limites where chave not like \'%-nova%\' and chave not like \'senha:%\' and chave not like \'cadastro%\'')))[0].n
  s.ip = '7.7.7.7'
  for (let i = 0; i < 60; i++) await login(`x${i}@nada.com`, 'x')
  const antes = await linhas()
  for (let i = 0; i < 20; i++) expect((await login(`y${i}@nada.com`, 'x'))?.erro).toMatch(/Muitas tentativas/)
  expect(await linhas()).toBe(antes)
  await sistema(async (q) => {
    await q(`delete from limites where chave in ('velha', 'nova')`) // só os daqui: no Postgres os outros arquivos rodam juntos
    await q(`insert into limites (chave, inicio, contagem) values ('velha', now() - interval '2 days', 9), ('nova', now() - interval '50 minutes', 9)`)
    await q(`insert into auditoria (empresa_id, acao, criado_em) values (null,'velha', now() - interval '31 days'), (null,'nova', now()), ($1,'da-empresa', now() - interval '400 days')`, [empresa])
  })
  await limparLimites()
  expect(await sistema((q) => q(`select chave from limites where chave in ('velha', 'nova')`))).toEqual([{ chave: 'nova' }])
  expect((await sistema((q) => q(`select acao from auditoria where acao in ('velha','nova','da-empresa') order by acao`))).map((l) => l.acao)).toEqual(['da-empresa', 'nova'])
}, 60_000)

async function cotar() {
  const m = await ler(`insert into materiais (obra_id, nome, unidade) values ($1,'A','un'), ($1,'B','un') returning id`, [obra])
  const r = await ir(g.criarCotacao(null, f({ obra_id: obra, [`q_${m[0].id}`]: '10', [`q_${m[1].id}`]: '10' })))
  const cotacao = r!.ok!.split('/').at(-1)!, itens = await ler('select id from cotacao_itens where cotacao_id = $1 order by material_id', [cotacao])
  await g.salvarProposta(null, f({ cotacao_id: cotacao, fornecedor: 'L', [`p_${itens[0].id}`]: '10', [`p_${itens[1].id}`]: '20' }))
  const [p] = await ler('select id from propostas where cotacao_id = $1', [cotacao])
  // 10 x R$ 10 + 10 x R$ 20 + R$ 30 de frete rateado 1:2 = R$ 110 + R$ 220 = boleto de R$ 330
  expect((await g.comprarDaCotacao(null, f({ proposta_id: p.id, data: hoje(), frete: '30', vencimento: somarDias(hoje(), 9), [`i_${itens[0].id}`]: 'on', [`i_${itens[1].id}`]: 'on' })))?.ok).toBeTruthy()
  return ler('select id, total_centavos from movimentos where obra_id = $1 order by total_centavos', [obra])
}
const boletos = async () => (await ler('select valor_centavos from contas where obra_id = $1', [obra])).map((c) => c.valor_centavos)

it('excluir compra da cotação desconta do boleto; sem nenhuma, o boleto some', async () => {
  const [barata, cara] = await cotar()
  expect(await boletos()).toEqual([33_000])
  // Estoque sobrando, sem custo: sem ele, a conferência de estoque barraria o segundo toque e esconderia a falta da trava.
  await ler(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data) select obra_id, material_id, 'compra', 100, 0, data from movimentos where obra_id = $1`, [obra])
  const excluir = (id: string) => excluirMovimento(null, f({ movimento_id: id }))
  await Promise.all([1, 2, 3].map(() => ler('select pg_sleep(0.05)'))) // abre as conexões antes: senão o segundo toque chega tarde
  const juntos = await Promise.all([excluir(barata.id), excluir(barata.id)]) // toque duplo desconta uma vez
  expect(juntos.filter((r) => r?.ok)).toHaveLength(1)
  expect(await boletos()).toEqual([22_000]) // 330 - 110
  await excluir(cara.id)
  expect(await boletos()).toEqual([])
})

it('excluir as duas compras juntas também zera o boleto; excluir o boleto ou a obra não quebra', async () => {
  const l = await cotar()
  expect((await Promise.all(l.map((m) => excluirMovimento(null, f({ movimento_id: m.id }))))).every((r) => r?.ok)).toBe(true)
  expect(await boletos()).toEqual([])
  await cotar()
  const [c] = await ler('select id from contas where obra_id = $1', [obra])
  expect((await g.excluirConta(null, f({ conta_id: c.id, seguintes: 'nao' })))?.ok).toBeTruthy()
  expect(await ler('select 1 from movimentos where obra_id = $1 and boleto_id is not null', [obra])).toEqual([])
  expect(await ler('select 1 from movimentos where obra_id = $1', [obra])).toHaveLength(2)
  await cotar()
  expect((await ir(excluirObra(null, f({ obra_id: obra, confirmacao: 'o' }))))?.ok).toBe('ir:/app')
})

it('compra não aponta para boleto de outra obra', async () => {
  const [m] = await cotar(), [c] = await ler('select id from contas where obra_id = $1', [obra])
  const [o2] = await ler(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o2','2026-01-01','2027-01-01',1) returning id`)
  const [m2] = await ler(`insert into materiais (obra_id, nome, unidade) values ($1,'A','un') returning id`, [o2.id])
  expect(m.id).toBeTruthy()
  await expect(ler(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data, boleto_id) values ($1,$2,'compra',1,1,'2026-01-02',$3)`, [o2.id, m2.id, c.id])).rejects.toMatchObject({ code: '23503' })
})

it('materiais e obras têm teto', async () => {
  await ler(`insert into materiais (obra_id, nome, unidade) select $1, 'm' || n, 'un' from generate_series(1, 1999) n`, [obra])
  const novo = (nome: string) => criarMaterial(null, f({ obra_id: obra, nome, unidade: 'un', qtd_prevista: '1', preco_previsto: '1' }))
  expect((await novo('ultimo'))?.ok).toBeTruthy()
  expect((await novo('demais'))?.erro).toMatch(/limite de 2\.000/)
  const item = { material: 'novo', descricao: 'x', nome: 'demais', unidade: 'un', quantidade: '1', total: '1' }
  expect((await lancarNota(null, f({ obra_id: obra, data: '2026-01-02', itens: JSON.stringify([item]) })))?.erro).toMatch(/limite de 2\.000/)
  expect((await adicionarCalculados(null, f({ obra_id: obra, servico: 'concreto', valores: '{"comprimento":4,"largura":3,"altura":10,"espessura":10,"perda":10}' })))?.erro).toMatch(/limite de 2\.000/)
  expect((await ler('select count(*) as n from materiais where obra_id = $1', [obra]))[0].n).toBe(2000)
  await ler(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) select 'o' || n, '2026-01-01','2027-01-01',1 from generate_series(1, 300) n`)
  expect((await ir(criarExemplo(null, f({}))))?.erro).toMatch(/limite de 300 obras/)
  await ler(`delete from obras where nome ~ '^o[0-9]+$'`)
})

it('dois administradores se rebaixando ao mesmo tempo: sobra um', async () => {
  const rebaixar = (quem: Usuario, alvo: Usuario) => { s.u = quem; return alterarMembro(null, f({ usuario_id: alvo.id, papel: 'campo', ativo: 'sim' })) }
  const r = await Promise.all([rebaixar(a, b), rebaixar(b, a)])
  expect(r.filter((x) => x?.ok)).toHaveLength(1)
  expect((await sistema((q) => q(`select count(*) as n from usuarios where empresa_id = $1 and papel = 'admin' and ativo`, [empresa])))[0].n).toBe(1)
})

it('o registro de erros não repete o que a pessoa digitou', async () => {
  const e = await ler(`select 'Rua Secreta 10'::int`).catch((x) => x)
  expect(e.message).toContain('Rua Secreta')
  expect(semDados(e)).not.toContain('Secreta')
  expect(semDados(e)).toContain('22P02')
  expect(semDados(new Error('linha 1\nRua Secreta 10'))).not.toContain('Secreta')
  expect(semDados(new Error('x\n    at Rua Secreta 10'))).not.toContain('Secreta')
  expect(semDados(undefined)).toBe('{}')
})
