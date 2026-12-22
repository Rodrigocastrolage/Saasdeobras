import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/assistente/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { ferramentas } from '@/lib/ia'
import type { Usuario } from '@/lib/permissoes'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u }))

// API da IA de mentira, na própria máquina. `responder` diz o que o "modelo" faz em cada ida.
type Pedido = { input: { type?: string; output?: string; role?: string; content?: string }[]; store: boolean; tool_choice: string; instructions: string }
type Resposta = { status?: number; codigo?: string; texto?: string; chamar?: { nome: string; args: string }; vezes?: number; entrada?: number; fim?: 'completed' | 'incomplete' | 'failed'; motivo?: string }
const api = { pedidos: [] as Pedido[], responder: (_: number): Resposta => ({ texto: 'oi' }) }
const servidor = createServer(async (req, res) => {
  let b = ''
  for await (const c of req) b += c
  api.pedidos.push(JSON.parse(b))
  const r = api.responder(api.pedidos.length), fim = r.fim ?? 'completed'
  if (r.status) { res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'segredo-da-api', code: r.codigo } })) }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const ev = (o: { type: string } & Record<string, unknown>) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`)
  const item = r.chamar && { id: 'f', type: 'function_call', call_id: `c${api.pedidos.length}`, name: r.chamar.nome, arguments: r.chamar.args, status: 'completed' }
  const itens = item ? Array.from({ length: r.vezes ?? 1 }, (_, i) => ({ ...item, arguments: item.arguments.replace('N', String(i + 1)), id: `f${i}`, call_id: `${item.call_id}-${i}` })) : null
  if (item) ev({ type: 'response.output_item.added', output_index: 0, item })
  if (r.texto) ev({ type: 'response.output_text.delta', item_id: 'm', output_index: 0, content_index: 0, delta: r.texto })
  ev({ type: `response.${fim}`, response: {
    id: 'r', object: 'response', status: fim, error: fim === 'failed' ? { code: 'server_error', message: 'segredo-da-api' } : null, incomplete_details: r.motivo ? { reason: r.motivo } : null,
    output: itens ?? [{ id: 'm', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: r.texto ?? '', annotations: [] }] }],
    usage: { input_tokens: r.entrada ?? 100, output_tokens: 10, total_tokens: 110 },
  } })
  res.end()
})
beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  vi.stubEnv('OPENAI_API_KEY', 'falsa')
  vi.stubEnv('OPENAI_BASE_URL', `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`)
})
afterAll(() => { servidor.close(); vi.unstubAllEnvs() })
beforeEach(() => { api.pedidos = [] })

async function preparar(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' }
  const obra = await comEmpresa(u, async (q) => (await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ($1,'2026-01-01','2026-12-01',98765400) returning id`, [`obra ${nome}`]))[0].id as string)
  return { u, obra }
}
async function perguntar(corpo: object = {}) {
  const r = await POST(new Request('https://app.com/api/assistente', { method: 'POST', body: JSON.stringify({ pergunta: 'e aí?', ...corpo }), headers: { origin: 'https://app.com', host: 'app.com' } }))
  return (await r.text()).trim().split('\n').map((l) => JSON.parse(l) as { t: string; v: string; conversa_id?: string })
}
const saidas = () => api.pedidos.at(-1)!.input.filter((i) => i.type === 'function_call_output').map((i) => i.output)

it('consulta a obra, responde, guarda a conversa só no nosso banco e registra o gasto', async () => {
  const a = await preparar('chat-fluxo')
  sessao.u = a.u
  api.responder = (n) => (n === 1 ? { chamar: { nome: 'resumo_da_obra', args: JSON.stringify({ obra_id: a.obra }) } } : { texto: 'Tudo certo.' })
  const r = await perguntar({ obra_id: a.obra })
  expect(r.map((x) => x.t)).toEqual(['inicio', 'consulta', 'texto'])
  expect(saidas()[0]).toContain('987654')
  expect(api.pedidos.every((p) => p.store === false)).toBe(true)
  await perguntar({ conversa_id: r[0].conversa_id, pergunta: 'e depois?' })
  expect(api.pedidos.at(-1)!.input.map((i) => [i.role, i.content])).toEqual([['user', 'e aí?'], ['assistant', 'Tudo certo.'], ['user', 'e depois?']])
  expect(await sistema((q) => q('select perguntas, tokens_entrada::int, tokens_saida::int from uso_ia where empresa_id = $1', [a.u.empresa_id]))).toEqual([{ perguntas: 2, tokens_entrada: 300, tokens_saida: 30 }])
})

it('modelo enganado não alcança outra empresa nem dá dinheiro ao campo', async () => {
  const a = await preparar('chat-a'), b = await preparar('chat-b')
  sessao.u = b.u
  const pedir = (nome: string, args: string) => { api.pedidos = []; api.responder = (n) => (n === 1 ? { chamar: { nome, args } } : { texto: 'ok' }) }
  pedir('resumo_da_obra', JSON.stringify({ obra_id: a.obra, empresa_id: a.u.empresa_id }))
  await perguntar()
  expect(saidas()).toEqual([expect.stringMatching(/^Obra não encontrada/)])
  sessao.u = { ...a.u, papel: 'campo' }
  for (const nome of ['resumo_da_obra', 'gastos_da_obra', 'materiais_da_obra', 'listar_obras']) {
    pedir(nome, JSON.stringify({ obra_id: a.obra }))
    await perguntar({ obra_id: a.obra })
    expect(JSON.stringify(api.pedidos), nome).not.toContain('987654')
  }
  sessao.u = a.u
  for (const [nome, args] of [['apagar_tudo', '{}'], ['resumo_da_obra', '{"obra_id"'], ['resumo_da_obra', '{"obra_id":5}'], ['resumo_da_obra', `{"obra_id":"' or 1=1"}`]]) {
    pedir(nome, args)
    expect((await perguntar()).at(-1)).toEqual({ t: 'texto', v: 'ok' })
    expect(saidas()[0], args).toMatch(/inexistente|inválidos|não encontrada/)
  }
})

it('modelo que só consulta para no limite de idas', async () => {
  const a = await preparar('chat-laco')
  sessao.u = a.u
  api.responder = () => ({ chamar: { nome: 'listar_obras', args: '{}' } })
  expect((await perguntar()).at(-1)?.t).toBe('erro')
  expect(api.pedidos).toHaveLength(8)
  expect(api.pedidos.at(-1)!.tool_choice).toBe('none')
})

it('uma pergunta não vira dezenas de consultas grandes', async () => {
  const a = await preparar('chat-custo')
  sessao.u = a.u
  await comEmpresa(a.u, (q) => q(`insert into materiais (obra_id, nome, unidade) select $1, 'Material número ' || n, 'un' from generate_series(1, 400) n`, [a.obra]))
  const chamar = { nome: 'materiais_da_obra', args: JSON.stringify({ obra_id: a.obra }) }
  api.responder = (n) => (n === 1 ? { chamar, vezes: 40 } : { texto: 'ok' })
  await perguntar()
  expect(saidas()).toHaveLength(40) // toda chamada precisa de resposta
  expect(saidas().slice(1).every((s) => s!.startsWith('Consulta repetida'))).toBe(true)
  expect(saidas()[0]!.length).toBeLessThan(40_100)
  expect(saidas()[0]).toContain('cortado')
  api.pedidos = []; api.responder = (n) => (n === 1 ? { chamar: { nome: 'diario_da_obra', args: `{"obra_id":"${a.obra}","dias":N}` }, vezes: 20 } : { texto: 'ok' })
  await perguntar()
  expect(saidas().filter((s) => s!.startsWith('Limite'))).toHaveLength(12)
  api.pedidos = []; api.responder = () => ({ chamar, entrada: 160_000 })
  await perguntar()
  expect(api.pedidos[1].tool_choice).toBe('none')
  expect(api.pedidos).toHaveLength(2)
})

it('falha vira mensagem clara, sem vazar o texto da API na tela nem no log', async () => {
  const a = await preparar('chat-falha')
  sessao.u = a.u
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const [r, esperado] of [
    [{ status: 401 }, /chave da IA.*recusada/], [{ status: 404 }, /não tem acesso ao modelo/], [{ fim: 'failed' }, /falhou no meio/],
    [{ fim: 'incomplete', motivo: 'max_output_tokens', texto: 'a' }, /foi cortada/], [{ fim: 'incomplete', motivo: 'content_filter' }, /não pode responder/],
  ] as [Resposta, RegExp][]) {
    api.responder = () => r
    const linhas = await perguntar()
    expect(linhas.filter((l) => l.t === 'erro').map((l) => l.v)).toEqual([expect.stringMatching(esperado)])
    expect(JSON.stringify([linhas, log.mock.calls])).not.toContain('segredo-da-api')
  }
  log.mockRestore()
})

it('ferramentas seguem o formato estrito da API', async () => {
  for (const f of ferramentas({ papel: 'admin' } as Usuario)) {
    const p = JSON.parse(JSON.stringify(f.definicao)) as { strict: boolean; name: string; parameters: { properties: object; required: string[]; additionalProperties: boolean } }
    expect([p.name, p.strict, p.parameters.additionalProperties]).toEqual([f.nome, true, false])
    expect(p.parameters.required.sort()).toEqual(Object.keys(p.parameters.properties).sort())
  }
  const calc = ferramentas({ papel: 'campo' } as Usuario).find((f) => f.nome === 'calcular_material')!
  expect(await calc.executar(JSON.stringify({ servico: 'alvenaria', medidas: [] }))).toMatch(/inválid|faltando/)
})
