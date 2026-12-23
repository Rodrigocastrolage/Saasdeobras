import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { alterarMembro, cadastrar, cancelarConvite } from '@/acoes/conta'
import { marcarPresenca } from '@/acoes/gestao'
import { criarExemplo, criarLancamento, excluirObra } from '@/acoes/obras'
import { POST as enviarDiario } from '@/app/api/diario/route'
import { POST as enviarFoto } from '@/app/api/fotos/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { bancoCheio, CONTA_NOVA } from '@/lib/conta-nova'
import { hoje } from '@/lib/formato'
import type { Usuario } from '@/lib/permissoes'
import { reservarUso } from '@/lib/uso'

const s = vi.hoisted(() => ({ u: null as unknown, ip: '1.1.1.1' }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ip': s.ip }), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))
vi.mock('@/lib/sessao', async (original) => ({ ...(await original<object>()), usuarioAtual: async () => s.u }))
vi.mock('@/lib/arquivo', async (original) => ({ ...(await original<object>()), limparJpeg: (b: Uint8Array) => b }))
const f = (o: Record<string, string>) => { const d = new FormData(); for (const k in o) d.set(k, o[k]); return d }
const ir = <T,>(p: Promise<T>) => p.catch((e: Error) => { if (!e.message.startsWith('ir:')) throw e; return { ok: e.message } as { ok: string; erro?: string } })
let n = 0
async function empresa(nova: boolean) {
  const [e] = await sistema((q) => q(`insert into empresas (nome, conta_nova) values ('cn', $1) returning id`, [nova]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `cn${++n}@teste.com`]))
  return { id: p.id, empresa_id: e.id, empresa: 'cn', nome: 'x', email: 'x', papel: 'admin' } as Usuario
}
const diario = (u: Usuario) => comEmpresa(u, async (q) => {
  const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2027-01-01',1) returning id`)
  return (await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, atividades) values ($1,'2026-01-02','sol','sol','x') returning id`, [o.id]))[0].id as string
})
const encher = (u: Usuario, d: string, mb: number) => comEmpresa(u, (q) => q(`insert into fotos (diario_id, mime, dados) select $1, 'image/jpeg', decode(repeat('00', 1048576), 'hex') from generate_series(1, $2::int)`, [d, mb]))
const foto = (d: string, bytes = 1024) => enviarFoto(new Request(`https://app.com/api/fotos?diario=${d}`, { method: 'POST', body: new Uint8Array(randomBytes(bytes)), headers: { origin: 'https://app.com', host: 'app.com' } }))

const original = { ...CONTA_NOVA }
afterEach(() => { Object.assign(CONTA_NOVA, original) })
beforeEach(async () => {
  await sistema(async (q) => { await q(`delete from empresas where nome in ('cn', 'cadastrada')`); await q(`delete from limites where chave like 'cadastro%' or chave like '%-nova%'`) })
})

it('cadastro pelo site nasce limitado; as empresas que já existiam, não; e o dia tem teto mesmo trocando de IP', async () => {
  vi.stubEnv('CABECALHO_IP', 'x-ip')
  try {
    await empresa(false)
    const novo = (i: number) => { s.ip = `10.0.0.${i}`; return ir(cadastrar(null, f({ empresa: 'cadastrada', nome: 'x', email: `novo${i}.${++n}@teste.com`, senha: 'laje batida na terca' }))) }
    expect((await novo(1))?.ok).toBe('ir:/app')
    expect((await sistema((q) => q(`select conta_nova from empresas where nome = 'cadastrada'`)))).toEqual([{ conta_nova: true }])
    expect((await sistema((q) => q(`select conta_nova from empresas where nome = 'cn'`)))).toEqual([{ conta_nova: false }])
    await sistema((q) => q(`update limites set contagem = $1 where chave = 'cadastro-dia'`, [CONTA_NOVA.cadastrosPorDia]))
    expect((await novo(2))?.erro).toMatch(/cheio por hoje/)
    expect(await sistema((q) => q(`select 1 from empresas where nome = 'cadastrada'`))).toHaveLength(1)
  } finally { vi.unstubAllEnvs() }
})

it('conta nova para em 5 obras; a liberada segue', async () => {
  for (const nova of [true, false]) {
    const u = s.u = await empresa(nova)
    await comEmpresa(u as Usuario, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) select 'o','2026-01-01','2027-01-01',1 from generate_series(1, $1::int)`, [CONTA_NOVA.obras]))
    const r = await ir(criarExemplo(null, f({})))
    if (nova) expect(r?.erro).toMatch(/até 5 obras/); else expect(r?.ok).toMatch(/^ir:/)
  }
})

it('fotos: teto por conta e somando as contas novas; a liberada não é afetada, nem com envios juntos', async () => {
  const a = await empresa(true), da = await diario(a), livre = await empresa(false), dl = await diario(livre)
  await encher(a, da, 8) // cada dia aceita 12 fotos pela rota; aqui só importa a soma
  s.u = a
  expect((await foto(da)).status).toBe(200)
  {
    CONTA_NOVA.fotosMB = 9
    const r = await Promise.all([1, 2, 3].map(() => foto(da, 700_000))) // cabe uma só: 8 MB + 1 KB + 700 KB
    expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409])
    CONTA_NOVA.fotosMB = 40; CONTA_NOVA.fotosJuntasMB = 9
    const b = s.u = await empresa(true)
    const lotado = await foto(await diario(b), 700_000)
    expect([lotado.status, (await lotado.json()).erro]).toEqual([409, expect.stringMatching(/contas novas/)])
    s.u = livre
    expect((await foto(dl, 700_000)).status).toBe(200)
  }
})

it('IA: 5 por conta nova, 100 somando todas, recusa não gasta a cota, e a liberada não depende delas', async () => {
  const a = await empresa(true), livre = await empresa(false)
  const r = await Promise.all(Array.from({ length: 12 }, () => reservarUso(a.empresa_id)))
  expect(r.filter((x) => x.dia)).toHaveLength(CONTA_NOVA.iaPorDia)
  expect(r.find((x) => x.recusa)?.recusa).toMatch(/as 5 consultas/)
  expect((await sistema((q) => q('select perguntas from uso_ia where empresa_id = $1', [a.empresa_id])))[0].perguntas).toBe(CONTA_NOVA.iaPorDia)
  const cheia = await empresa(true)
  await sistema((q) => q('insert into uso_ia (empresa_id, dia, perguntas) values ($1,$2,$3)', [cheia.empresa_id, hoje(), CONTA_NOVA.iaJuntasPorDia]))
  expect((await reservarUso((await empresa(true)).empresa_id)).recusa).toMatch(/contas novas hoje/)
  expect((await reservarUso(livre.empresa_id)).dia).toBeTruthy()
})

it('a conta não consegue se liberar sozinha', async () => {
  const a = await empresa(true)
  await expect(comEmpresa(a, (q) => q('update empresas set conta_nova = false'))).rejects.toMatchObject({ code: '42501' })
  await expect(comEmpresa(a, (q) => q('select conta_nova from empresas'))).rejects.toMatchObject({ code: '42501' })
})

const obraDe = (u: Usuario) => comEmpresa(u, async (q) => (await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Casa','2026-01-01','2027-01-01',1) returning id`))[0].id as string)
const gasto = (obra_id: string, descricao = 'areia') => criarLancamento(null, f({ obra_id, tipo: 'gasto', categoria: 'outros', descricao, valor: '10', data: '2026-01-02' }))

it('enviar e apagar foto não devolve a cota do dia: o banco demora a devolver o espaço', async () => {
  const a = s.u = await empresa(true)
  CONTA_NOVA.fotosDiaMB = 2
  const situacoes: number[] = []
  for (let i = 0; i < 4; i++) {
    const d = await diario(a)
    situacoes.push((await foto(d, 700_000)).status)
    await comEmpresa(a, (q) => q('delete from obras'))
  }
  expect(situacoes).toEqual([200, 200, 429, 429]) // 429: a fila do aparelho guarda a foto em vez de descartar
  // A que estourou a própria cota não gasta a das outras.
  expect((await sistema((q) => q(`select contagem from limites where chave = 'fotos-novas'`)))[0].contagem).toBe(2 * Math.ceil(700_000 / 1024))
  s.u = await empresa(true)
  CONTA_NOVA.fotosJuntasDiaMB = 2
  expect((await foto(await diario(s.u as Usuario), 700_000)).status).toBe(429)
})

it('conta nova tem teto diário de registros, que pesa pelo tamanho; a liberada não', async () => {
  const a = s.u = await empresa(true), obra = await obraDe(a)
  CONTA_NOVA.dadosDiaMB = 21 / 1024 // 21 KB: cabem duas gravações pequenas
  expect((await gasto(obra))?.ok).toBeTruthy()
  expect((await gasto(obra))?.ok).toBeTruthy()
  expect((await gasto(obra))?.erro).toMatch(/registros por dia/)
  expect((await comEmpresa(a, (q) => q('select 1 from lancamentos')))).toHaveLength(2)
  const livre = s.u = await empresa(false), dela = await obraDe(livre)
  for (let i = 0; i < 3; i++) expect((await gasto(dela))?.ok).toBeTruthy()
})

it('banco cheio: conta nova só apaga, em todas as portas, e a liberada segue gravando', async () => {
  const a = s.u = await empresa(true), obra = await obraDe(a), d = await diario(a)
  const enviarDia = () => enviarDiario(new Request('https://app.com/api/diario', { method: 'POST', headers: { origin: 'https://app.com', host: 'app.com', 'x-usuario': (s.u as Usuario).id },
    body: JSON.stringify({ id: crypto.randomUUID(), obra_id: obra, data: '2026-01-03', clima_manha: 'sol', clima_tarde: 'sol', equipe: '2', atividades: 'x', ocorrencias: '' }) }))
  CONTA_NOVA.bancoMB = 0
  expect((await gasto(obra))?.erro).toMatch(/excluir/)
  expect((await foto(d)).status).toBe(429)
  expect((await enviarDia()).status).toBe(429)
  expect((await reservarUso(a.empresa_id)).recusa).toMatch(/espaço/)
  expect((await ir(excluirObra(null, f({ obra_id: obra, confirmacao: 'Casa' }))))?.ok).toBe('ir:/app')
  const livre = s.u = await empresa(false)
  expect((await gasto(await obraDe(livre)))?.ok).toBeTruthy()
  expect((await foto(await diario(livre))).status).toBe(200)
})

it('obras pedidas juntas não passam de 5, e tabela temporária não engana a função', async () => {
  const a = s.u = await empresa(true)
  await Promise.all(Array.from({ length: 12 }, () => ir(criarExemplo(null, f({})))))
  expect(await comEmpresa(a, (q) => q('select 1 from obras'))).toHaveLength(CONTA_NOVA.obras)
  const funcoes = await sistema((q) => q<{ c: string }>(`select array_to_string(proconfig, ';') as c from pg_proc where proname in ('app_conta_nova', 'app_fotos_contas_novas')`))
  expect(funcoes).toHaveLength(2)
  for (const x of funcoes) expect(x.c).toMatch(/pg_temp"?$/)
})

it('toda exclusão passa com o espaço esgotado, e nada mais', () => {
  for (const arq of ['obras', 'gestao', 'ferramentas']) for (const parte of readFileSync(`acoes/${arq}.ts`, 'utf8').split('export async function ').slice(1)) {
    const nome = parte.slice(0, parte.indexOf('('))
    expect(parte.includes('apaga: true'), nome).toBe(/^excluir|^desfazerPagamento/.test(nome))
  }
})

it('presença: conta nova para no teto, e o formulário pesa por pessoa', async () => {
  const a = s.u = await empresa(true), obra = await obraDe(a)
  const gente = await comEmpresa(a, (q) => q(`insert into trabalhadores (obra_id, nome, funcao, diaria_centavos) select $1, 'P' || n, 'Pedreiro', 100 from generate_series(1, 30) n returning id`, [obra]))
  const marcar = (data: string) => marcarPresenca(null, f({ obra_id: obra, data, ...Object.fromEntries(gente.map((g) => [`t_${g.id}`, '1'])) }))
  CONTA_NOVA.presencas = 60
  expect((await marcar('2026-01-02'))?.ok).toBeTruthy()
  expect((await sistema((q) => q('select contagem from limites where chave = $1', [`dados-nova:${a.empresa_id}`])))[0].contagem).toBeGreaterThanOrEqual(8 + (30 * 3 * 100) / 1024)
  expect((await marcar('2026-01-03'))?.ok).toBeTruthy()
  expect((await marcar('2026-01-04'))?.erro).toMatch(/presenças/)
  expect(await comEmpresa(a, (q) => q('select 1 from presencas'))).toHaveLength(60)
})

it('equipe: repetir não enche o registro, e bloquear nunca espera', async () => {
  const a = s.u = await empresa(true)
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','campo') returning id`, [a.empresa_id, `cn${++n}@teste.com`]))
  const mudar = (ativo: string) => alterarMembro(null, f({ usuario_id: p.id, papel: 'campo', ativo }))
  const linhas = async () => (await sistema((q) => q('select count(*) as n from auditoria where empresa_id = $1', [a.empresa_id])))[0].n
  for (let i = 0; i < 5; i++) { await cancelarConvite(null, f({ email: 'ninguem@teste.com' })); await mudar('sim') }
  expect(await linhas()).toBe(0)
  await mudar('nao'); await mudar('sim')
  expect(await linhas()).toBe(2)
  await sistema((q) => q('update limites set contagem = 60 where chave = $1', [`acesso:${a.empresa_id}`]))
  expect((await mudar('nao'))?.ok).toBeTruthy()
  expect((await mudar('sim'))?.erro).toMatch(/Muitas mudanças/)
})

it('o espaço é conferido de novo dentro da transação: pedidos juntos não passam do teto', async () => {
  const a = s.u = await empresa(true), obra = await obraDe(a), d = await diario(a)
  const [{ b }] = await sistema((q) => q<{ b: number }>('select pg_database_size(current_database())::bigint as b'))
  CONTA_NOVA.bancoMB = b / 1024 / 1024 + 1.5
  expect(await sistema(bancoCheio)).toBe(false)
  const r = (await Promise.all(Array.from({ length: 10 }, () => foto(d, 1_400_000)))).map((x) => x.status)
  expect(r.filter((x) => x === 200).length).toBeLessThanOrEqual(3)
  expect(r.filter((x) => x === 429).length).toBeGreaterThanOrEqual(7)

  // Cada porta, com o banco enchendo entre a conferência de fora e a de dentro.
  const enche = () => { let vez = 0; Object.defineProperty(CONTA_NOVA, 'bancoMB', { configurable: true, enumerable: true, get: () => (vez++ ? 0 : 1e6) }) }
  try {
    enche(); expect((await gasto(obra))?.erro).toMatch(/excluir/)
    enche(); expect((await foto(d)).status).toBe(429)
    enche(); expect((await enviarDiario(new Request('https://app.com/api/diario', { method: 'POST', headers: { origin: 'https://app.com', host: 'app.com', 'x-usuario': a.id },
      body: JSON.stringify({ id: crypto.randomUUID(), obra_id: obra, data: '2026-01-05', clima_manha: 'sol', clima_tarde: 'sol', equipe: '2', atividades: 'x', ocorrencias: '' }) }))).status).toBe(429)
  } finally { Object.defineProperty(CONTA_NOVA, 'bancoMB', { configurable: true, enumerable: true, writable: true, value: original.bancoMB }) }
  expect(await comEmpresa(a, (q) => q('select 1 from lancamentos'))).toHaveLength(0)
})
