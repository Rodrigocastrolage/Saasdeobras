import { createECDH, createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DELETE, POST } from '@/app/api/avisos/route'
import { GET } from '@/app/api/avisos/disparar/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { aceitarConvite, alterarMembro } from '@/acoes/conta'
import { hashToken } from '@/lib/senha'
import { gravarSenha } from '@/lib/credencial'
import { criarObraExemplo } from '@/lib/exemplo'
import type { Usuario } from '@/lib/permissoes'
import { avisarPessoa, chavePublica, enderecoDePush, enviarPush, rodadaDeAvisos, type Mensagem } from '@/lib/push'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
const rede = vi.hoisted(() => ({ enviar: vi.fn(async (..._: unknown[]) => ({})) }))
vi.mock('@/lib/sessao', async (original) => ({ ...(await original<object>()), usuarioAtual: async () => sessao.u, abrirSessao: async () => true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {} }) }))
vi.mock('next/navigation', () => ({ redirect: (para: string) => { throw new Error(`ir:${para}`) } }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('web-push', () => ({ sendNotification: rede.enviar }))

const aparelho = (n: string) => { const e = createECDH('prime256v1'); e.generateKeys(); return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } } }
const pedir = (f: typeof POST, corpo: unknown, origem = 'https://app.com') => f(new Request('https://app.com/api/avisos', { method: 'POST', body: JSON.stringify(corpo), headers: { origin: origem, host: 'app.com' } }))
const formulario = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }
const inscritos = () => sistema((q) => q('select usuario_id, endereco from inscricoes_push order by endereco'))
const abrir = (id: string) => sistema((q) => q(`insert into sessoes (token_hash, usuario_id, expira_em) values ($1,$2, now() + interval '1 day')`, [randomBytes(8).toString('hex'), id]))
let a: Usuario, campo: Usuario, b: Usuario

beforeAll(async () => {
  const e = createECDH('prime256v1'); e.generateKeys()
  vi.stubEnv('VAPID_PRIVATE_KEY', e.getPrivateKey('base64url')); vi.stubEnv('CRON_SECRET', 'segredo-do-agendador-1234')
  expect(chavePublica()).toBe(e.getPublicKey('base64url'))
  const pessoa = async (empresa: string, papel: Usuario['papel']) => {
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x',$3) returning id`, [empresa, `${papel}-${empresa}@push.com`, papel]))
    await abrir(p.id)
    return { id: p.id, empresa_id: empresa, empresa: 'x', nome: 'x', email: 'x', papel } as Usuario
  }
  const [ea, eb] = await sistema((q) => q(`insert into empresas (nome) values ('push-a'), ('push-b') returning id`))
  a = await pessoa(ea.id, 'admin'); campo = await pessoa(ea.id, 'campo'); b = await pessoa(eb.id, 'admin')
  const obra = await comEmpresa(a, criarObraExemplo)
  await comEmpresa(a, (q) => q(`insert into contas (obra_id, tipo, descricao, valor_centavos, vencimento, grupo) values ($1,'pagar','Boleto vencido',1000,'2026-01-01',gen_random_uuid())`, [obra]))
})
afterAll(() => vi.unstubAllEnvs())

it('só aceita endereço de serviço de navegador (o servidor não chama rede interna)', async () => {
  for (const bom of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) expect(enderecoDePush(bom), bom).toBe(true)
  const ruins = ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://fcm.googleapis.com.mau.com/x', 'https://fcm.googleapis.com:8443/x', 'https://x@fcm.googleapis.com/x', 'https://mau.com/?fcm.googleapis.com', 'https://mau.com#.notify.windows.com', 'https://a.b.notify.windows.com/x', 'file:///etc/passwd', 'x', `https://web.push.apple.com/${'x'.repeat(1000)}`]
  sessao.u = a
  for (const ruim of ruins) {
    expect(enderecoDePush(ruim), ruim).toBe(false)
    expect((await pedir(POST, { ...aparelho('x'), endpoint: ruim })).status).toBe(400)
  }
  expect((await pedir(POST, { ...aparelho('x'), keys: { p256dh: 'AAAA', auth: 'AAAA' } })).status).toBe(400)
  // Endereço que já estivesse gravado também é conferido na hora de enviar.
  expect(await enviarPush([{ id: 'x', endereco: 'https://localhost/x', p256dh: 'x', auth: 'x' }], { titulo: '', texto: '', url: '', grupo: '' })).toBe(false)
  expect(rede.enviar).not.toHaveBeenCalled()
  expect(await inscritos()).toEqual([])
})

it('inscrição: exige sessão e origem, muda de dono com o aparelho e só o dono apaga', async () => {
  const x = aparelho('celular')
  sessao.u = null
  expect((await pedir(POST, x)).status).toBe(401)
  sessao.u = a
  expect((await pedir(POST, x, 'https://mau.com')).status).toBe(403)
  expect((await pedir(POST, x)).status).toBe(200)
  expect((await pedir(POST, x)).status).toBe(200)
  rede.enviar.mockRejectedValueOnce(new Error('x'))
  expect(await (await pedir(POST, aparelho('falha'))).json()).toEqual({ ok: true, teste: false }) // a tela conta que o teste não saiu
  await pedir(DELETE, { endpoint: 'https://fcm.googleapis.com/fcm/send/falha' })
  rede.enviar.mockRejectedValueOnce(Object.assign(new Error(), { statusCode: 410 }))
  expect(await (await pedir(POST, aparelho('morto'))).json()).toEqual({ ok: true, teste: false })
  expect((await inscritos()).map((i) => i.endereco)).toEqual([x.endpoint]) // aparelho que já não existe sai na hora
  expect(rede.enviar).toHaveBeenCalledTimes(3) // renovar não manda boas-vindas de novo
  sessao.u = b
  await pedir(DELETE, { endpoint: x.endpoint })
  expect(await inscritos()).toEqual([{ usuario_id: a.id, endereco: x.endpoint }])
  expect((await pedir(POST, x)).status).toBe(200)
  expect(await inscritos()).toEqual([{ usuario_id: b.id, endereco: x.endpoint }])
  for (let i = 0; i < 12; i++) await pedir(POST, aparelho(`n${i}`))
  expect(await inscritos()).toHaveLength(10)
  await sistema((q) => gravarSenha(q, b.id, 'x', 'y')) // senha trocada: aparelho perdido para de receber
  expect(await inscritos()).toEqual([])
  // Sessão encerrada entre a conferência e a gravação: não inscreve.
  await sistema((q) => q('delete from sessoes where usuario_id = $1', [b.id]))
  expect((await pedir(POST, x)).status).toBe(401)
  expect(await inscritos()).toEqual([])
  sessao.u = null
})

it('link de senha nova e bloqueio desligam o aparelho perdido', async () => {
  sessao.u = campo
  await pedir(POST, aparelho('perdido'))
  const token = 'k'.repeat(43)
  await sistema((q) => q(`insert into convites (empresa_id, email, papel, usuario_id, token_hash, expira_em) select empresa_id, email, papel, id, $2, now() + interval '1 day' from usuarios where id = $1`, [campo.id, hashToken(token)]))
  await expect(aceitarConvite(null as never, formulario({ token, senha: 'andaime azul 4471 ponte' }))).rejects.toThrow('ir:/app')
  expect(await inscritos()).toEqual([])
  await abrir(campo.id)
  await pedir(POST, aparelho('perdido'))
  sessao.u = a
  expect(await alterarMembro(null as never, formulario({ usuario_id: campo.id, papel: 'campo', ativo: 'nao' }))).toMatchObject({ ok: expect.any(String) })
  expect(await inscritos()).toEqual([])
  await sistema((q) => q('update usuarios set ativo = true where id = $1', [campo.id])); await abrir(campo.id)
  sessao.u = null
})

it('estouro de orçamento avisa sem mostrar o valor', async () => {
  const [o] = await comEmpresa(b, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Cara', current_date - 100, current_date + 100, 100000) returning id`))
  await comEmpresa(b, async (q) => {
    await q(`insert into etapas (obra_id, nome, peso, progresso, inicio_previsto, fim_previsto, ordem) values ($1,'x',1,50,current_date - 100,current_date + 100,0)`, [o.id])
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'gasto','servico','x',90000000,current_date)`, [o.id])
    await q(`insert into inscricoes_push (empresa_id, usuario_id, endereco, p256dh, auth) values ($1,$2,'https://fcm.googleapis.com/fcm/send/b','x','y')`, [b.empresa_id, b.id])
  })
  expect(await avisarPessoa(b, async () => true, Date.now() - 1)).toBe(0) // prazo da rodada acabou: para entre obras
  const m: Mensagem[] = []
  await avisarPessoa(b, async (_, x) => { m.push(x); return true })
  expect(m[0].texto).toContain('passar do orçamento')
  expect(JSON.stringify(m)).not.toContain('R$')
  await sistema((q) => q('delete from inscricoes_push where usuario_id = $1', [b.id]))
})

it('rodada: sem segredo não abre, não repete assunto e o campo não vê dinheiro', async () => {
  const chamar = (h: Record<string, string> = {}) => GET(new Request('https://app.com/api/avisos/disparar', { headers: h }))
  expect((await chamar()).status).toBe(404)
  expect((await chamar({ authorization: 'Bearer errado' })).status).toBe(404)
  vi.stubEnv('CRON_SECRET', '')
  expect((await chamar({ authorization: 'Bearer ' })).status).toBe(404)
  vi.stubEnv('CRON_SECRET', 'segredo-do-agendador-1234')

  for (const u of [a, campo]) { sessao.u = u; await pedir(POST, aparelho(u.papel)) }
  sessao.u = null; rede.enviar.mockClear()
  const r = await chamar({ authorization: 'Bearer segredo-do-agendador-1234' })
  expect(await r.json()).toEqual({ pessoas: 2, enviados: 2, completa: true })
  const mensagens = rede.enviar.mock.calls.map((c) => [(c[0] as { endpoint: string }).endpoint.split('/').at(-1), JSON.parse(c[1] as string) as Mensagem] as const)
  const de = (papel: string) => mensagens.find(([p]) => p === papel)![1]
  expect(de('admin').texto).toContain('conta vencida')
  expect(de('campo').texto).toMatch(/acaba em|acabou|prazo/)
  expect(JSON.stringify(de('campo'))).not.toMatch(/R\$|conta|caixa|preço|subiu|orçado|custo/i)
  for (const [, m] of mensagens) { expect(m.url).toMatch(/^\/app\/obras\//); expect(JSON.stringify(m)).not.toContain('R$') } // tela bloqueada não mostra valor
  // Mesma rodada de novo, e depois no dia seguinte sem novidade: silêncio.
  expect(await rodadaDeAvisos(5000)).toMatchObject({ pessoas: 0 })
  await sistema((q) => q(`update usuarios set avisos_em = now() - interval '1 day'`))
  expect(await rodadaDeAvisos(5000)).toEqual({ pessoas: 2, enviados: 0, completa: true })
  // Se o envio falhou, o assunto não conta como avisado.
  await sistema((q) => q('delete from avisos_enviados'))
  expect(await avisarPessoa(a, async () => false)).toBe(0)
  expect(await avisarPessoa(a, async () => true)).toBe(1)
})

it('pessoa bloqueada não recebe; aparelho que sumiu sai da lista', async () => {
  await sistema(async (q) => { await q('delete from avisos_enviados'); await q('update usuarios set avisos_em = null'); await q('update usuarios set ativo = false where id = $1', [campo.id]) })
  rede.enviar.mockImplementation(async () => { throw Object.assign(new Error(), { statusCode: 410 }) })
  expect(await rodadaDeAvisos(5000)).toEqual({ pessoas: 1, enviados: 0, completa: true })
  expect((await inscritos()).map((i) => i.usuario_id)).toEqual([campo.id])
})

it('service worker: guarda só arquivo fixo e troca a versão quando eles mudam', () => {
  const sw = readFileSync('public/sw.js', 'utf8'), fixos: string[] = JSON.parse(sw.match(/FIXOS = (\[.*?\])/)![1].replaceAll("'", '"'))
  expect(fixos.every((f) => /^\/(offline\.|icon\.svg)/.test(f))).toBe(true)
  expect(sw).not.toMatch(/cache\.put|\.put\(/)
  const resumo = createHash('sha256').update(Buffer.concat(fixos.map((f) => readFileSync(`public${f}`)))).digest('hex').slice(0, 12)
  expect(sw.match(/VERSAO = '(\w+)'/)![1]).toBe(resumo)
  expect(readFileSync('public/offline.html', 'utf8')).not.toMatch(/<script(?! src="\/offline\.js")|\son\w+=|style=/)
  expect(readFileSync('public/offline.js', 'utf8')).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|eval\(/)
})
