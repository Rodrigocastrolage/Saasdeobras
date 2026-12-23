import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, inflateRawSync } from 'node:zlib'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/copia/route'
import { comEmpresa, sistema, type Linha } from '@/lib/banco'
import { dadosDaCopia } from '@/lib/copia'
import { criarObraExemplo } from '@/lib/exemplo'
import { analisarObra, listarObras } from '@/lib/obra'
import type { Usuario } from '@/lib/permissoes'
import { gerarPlanilha } from '@/lib/planilha'
import { gerarHash } from '@/lib/senha'

const s = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', async () => ({ usuarioAtual: async () => s.u, auditar: (q: (s: string, v: unknown[]) => unknown, u: Usuario, acao: string, detalhe?: string) => q('insert into auditoria (empresa_id, usuario_id, acao, detalhe) values ($1,$2,$3,$4)', [u.empresa_id, u.id, acao, detalhe ?? null]) }))

/** Abre o zip pelo índice do fim, como o Excel faz, e confere a soma de cada arquivo. */
function abrir(z: Buffer) {
  const fim = z.length - 22, arquivos: Record<string, string> = {}
  let p = z.readUInt32LE(fim + 16)
  for (let i = 0; i < z.readUInt16LE(fim + 10); i++) {
    const n = z.readUInt16LE(p + 28), nome = z.toString('utf8', p + 46, p + 46 + n), local = z.readUInt32LE(p + 42)
    const inicio = local + 30 + z.readUInt16LE(local + 26), dados = inflateRawSync(z.subarray(inicio, inicio + z.readUInt32LE(p + 20)))
    expect(crc32(dados), nome).toBe(z.readUInt32LE(p + 16))
    arquivos[nome] = dados.toString(); p += 46 + n
  }
  expect(p).toBe(fim)
  return arquivos
}
let a: Usuario, b: Usuario
const SENHA = 'laje batida na terca'
const pedir = (origem = 'https://app.com', corpo: unknown = { senha: SENHA }) => POST(new Request('https://app.com/api/copia', { method: 'POST', body: JSON.stringify(corpo), headers: { origin: origem, host: 'app.com' } }))
const aba = async (u: Usuario, nome: string) => (await comEmpresa(u, (q) => dadosDaCopia(q, u.empresa))).find((x) => x.nome === nome)!

beforeAll(async () => {
  const hash = await gerarHash(SENHA)
  const criar = async (nome: string) => {
    const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,$3,'admin') returning id`, [e.id, `${nome}@teste.com`, hash]))
    return { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' } as Usuario
  }
  a = await criar('copia-a'); b = await criar('copia-b')
  await comEmpresa(a, (q) => criarObraExemplo(q))
  await comEmpresa(a, (q) => criarObraExemplo(q))
  await comEmpresa(b, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('SEGREDO DE B','2026-01-01','2027-01-01',1)`))
})
beforeEach(() => sistema((q) => q(`delete from limites where chave = any($1::text[])`, [[a, b].flatMap((x) => [`copia:${x.empresa_id}`, `senha:${x.id}`])])))

it('só administrador baixa, só os dados da própria empresa, e a saída fica registrada', async () => {
  s.u = null; expect((await pedir()).status).toBe(401)
  for (const papel of ['campo', 'engenheiro']) { s.u = { ...a, papel }; expect((await pedir()).status, papel).toBe(403) }
  s.u = a
  expect((await pedir('https://mau.com')).status).toBe(403)
  const [r, outro] = await Promise.all([pedir(), pedir()])
  expect([r.status, outro.status].sort()).toEqual([200, 429])
  const certo = r.ok ? r : outro
  expect(certo.headers.get('cache-control')).toBe('no-store')
  const z = Buffer.from(await certo.arrayBuffer()), tudo = Object.values(abrir(z)).join()
  if (process.env.GRAVAR_COPIA) writeFileSync(process.env.GRAVAR_COPIA, z)
  expect(tudo).toContain('Antônio')
  expect(tudo).not.toMatch(/SEGREDO DE B|@teste\.com|senha_hash/)
  expect(await sistema((q) => q(`select 1 from auditoria where empresa_id = $1 and acao = 'copia'`, [a.empresa_id]))).toHaveLength(1)
  await sistema((q) => q(`update limites set contagem = 10 where chave = $1`, [`copia:${a.empresa_id}`]))
  expect((await pedir()).status).toBe(429)
})

it('sem a senha certa não sai nada, e errar demais trava até a senha certa', async () => {
  s.u = a
  const erros = async () => (await sistema((q) => q(`select 1 from auditoria where empresa_id = $1 and acao = 'login_falhou'`, [a.empresa_id]))).length
  for (const corpo of [null, {}, { senha: '' }, { senha: ['x'] }, { senha: 'x'.repeat(201) }, { senha: 'x'.repeat(9000) }]) expect((await pedir(undefined, corpo)).status).toBe(400)
  const antes = await erros()
  for (let i = 0; i < 8; i++) {
    const r = await pedir(undefined, { senha: `errada ${i}` })
    expect([r.status, r.headers.get('content-type')]).toEqual([403, expect.stringContaining('json')])
  }
  expect(await erros()).toBe(antes + 8)
  expect((await pedir()).status).toBe(429)
  await sistema((q) => q(`delete from limites where chave = $1`, [`senha:${a.id}`]))
  expect((await pedir()).status).toBe(200)
})

it('bloqueado ou rebaixado enquanto o envio está preso não leva nada, e não prende os outros', async () => {
  for (const [depois, status] of [[null, 401], [{ ...a, papel: 'campo' }, 403]] as const) {
    s.u = a
    let soltar!: () => void
    const preso = new ReadableStream({ async pull(c) { await new Promise<void>((ok) => { soltar = ok }); c.enqueue(Buffer.from(JSON.stringify({ senha: SENHA }))); c.close() } })
    const pedido = POST(new Request('https://app.com/api/copia', { method: 'POST', body: preso, duplex: 'half', headers: { origin: 'https://app.com', host: 'app.com' } } as RequestInit))
    await new Promise((ok) => setTimeout(ok, 20))
    expect((await pedir()).status).toBe(200)
    s.u = depois; soltar()
    expect((await pedido).status).toBe(status)
  }
  // Bloqueado depois da sessão lida, na fila da senha: o banco dá a última palavra.
  s.u = a
  await sistema((q) => q('update usuarios set ativo = false where id = $1', [a.id]))
  expect((await pedir()).status).toBe(403)
  await sistema((q) => q('update usuarios set ativo = true where id = $1', [a.id]))
})

it('nenhuma linha se perde e os totais batem com os da tela', async () => {
  const conta = async (t: string) => (await comEmpresa(a, (q) => q<{ n: number }>(`select count(*) as n from ${t}`)))[0].n
  for (const [nome, tabela] of Object.entries({ Obras: 'obras', Etapas: 'etapas', Avanço: 'progresso_diario', Materiais: 'materiais', 'Compras e uso': 'movimentos', Dinheiro: 'lancamentos', Contas: 'contas', 'Pessoas da obra': 'trabalhadores', Presenças: 'presencas', Vales: 'vales', Empreitas: 'empreitas', Ferramentas: 'equipamentos', 'Caminho das ferramentas': 'equipamento_locais', Diário: 'diarios' }))
    expect((await aba(a, nome)).linhas.length, nome).toBe(await conta(tabela))
  const gasto = (await aba(a, 'Obras')).linhas.map((l) => l[9])
  const naTela = await comEmpresa(a, async (q) => { const r = []; for (const o of await listarObras(q)) r.push((await analisarObra(q, o)).analise.gasto_centavos); return r })
  expect(gasto.sort()).toEqual(naTela.sort())
  const soma = (l: unknown[][], i: number, f = (_: unknown[]) => true) => l.filter(f).reduce((t, x) => t + Number(x[i] ?? 0), 0)
  expect(soma((await aba(a, 'Dinheiro')).linhas, 5, (l) => l[2] === 'Gasto') + soma((await aba(a, 'Compras e uso')).linhas, 6)).toBe(naTela.reduce((x, y) => x + y, 0))
  for (const x of await comEmpresa(a, (q) => dadosDaCopia(q, 'x'))) for (const l of x.linhas) expect(l.length, x.nome).toBe(x.colunas.length)
})

it('cotação sai com o preço de cada fornecedor, e item sem preço não some', async () => {
  await comEmpresa(b, async (q) => {
    const [o] = await q('select id from obras'), novo = async (sql: string, v: unknown[]) => (await q(`${sql} returning id`, v))[0].id
    const m1 = await novo(`insert into materiais (obra_id, nome, unidade) values ($1,'Areia','m³')`, [o.id]), m2 = await novo(`insert into materiais (obra_id, nome, unidade) values ($1,'Brita','m³')`, [o.id])
    const c = await novo(`insert into cotacoes (obra_id, titulo) values ($1,'Laje')`, [o.id])
    const i1 = await novo('insert into cotacao_itens (obra_id, cotacao_id, material_id, quantidade) values ($1,$2,$3,5)', [o.id, c, m1])
    const p = await novo(`insert into propostas (obra_id, cotacao_id, fornecedor, frete_centavos) values ($1,$2,'Areal',8000)`, [o.id, c])
    await q('insert into proposta_precos (cotacao_id, proposta_id, item_id, total_centavos) values ($1,$2,$3,70000)', [c, p, i1])
    await q('insert into cotacao_itens (obra_id, cotacao_id, material_id, quantidade) values ($1,$2,$3,2)', [o.id, c, m2])
  })
  expect((await aba(b, 'Cotações')).linhas.map((l) => [l[3], l[4], l[6], l[7], l[8], l[10]])).toEqual([['Areia', 5, 'Areal', 70_000, 8_000, ''], ['Brita', 2, 'Areal', null, 8_000, '']])
})

it('tabela nova com dado da empresa entra na cópia ou é deixada de fora por escolha', async () => {
  const fora = ['usuarios', 'convites', 'auditoria', 'sessoes', 'conversas', 'mensagens', 'uso_ia', 'inscricoes_push', 'avisos_enviados']
  const tabelas = (await sistema((q) => q<Linha>(`select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'empresa_id'`))).map((l) => l.t as string)
  const codigo = readFileSync('lib/copia.ts', 'utf8')
  expect(tabelas.filter((t) => !fora.includes(t) && !new RegExp(`(from|join) ${t}\\b`).test(codigo))).toEqual([])
})

it('texto hostil não quebra o arquivo nem vira fórmula; data, dinheiro e coluna saem certos', async () => {
  const mau = `=HYPERLINK("http://x")</t></is></c>&\u0000\u0007\ud800 _x0041_ 😀`
  const arquivos = abrir(await gerarPlanilha([{ nome: 'A & B', colunas: [['T', 'texto'], ['D', 'data'], ['R', 'dinheiro'], ['N', 'numero']], linhas: [
    [mau, '2026-12-23', 123456, 0], ['x'.repeat(50_000), '0001-01-01', null, 'abc'],
  ] }, { nome: 'Larga', colunas: Array.from({ length: 28 }, (_, i): [string, 'texto'] => [`c${i}`, 'texto']), linhas: [] }]))
  const f = arquivos['xl/worksheets/sheet1.xml']
  expect(f).not.toMatch(/<f>|\u0000|\u0007/)
  expect(f).toContain('=HYPERLINK(&quot;http://x&quot;)&lt;/t&gt;&lt;/is&gt;&lt;/c&gt;&amp;\ufffd _x005F_x0041_ 😀')
  // 23/12/2026 = 46.379 dias depois de 30/12/1899 (01/01/2026 é 46.023; mais 356)
  expect(f).toContain('<c r="B2" s="3"><v>46379</v></c><c r="C2" s="4"><v>1234.56</v></c><c r="D2" s="0"><v>0</v></c>')
  expect(f).toContain('0001-01-01')
  expect(Math.max(...[...f.matchAll(/<t [^>]*>([^<]*)/g)].map((m) => m[1].length))).toBeLessThanOrEqual(32_767)
  expect(arquivos['xl/workbook.xml']).toContain('name="A &amp; B"')
  expect(arquivos['xl/worksheets/sheet2.xml']).toContain('r="AB1"') // coluna 28
})
