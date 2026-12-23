import { randomUUID } from 'node:crypto'
import { beforeAll, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/diario/route'
import { POST as FOTO } from '@/app/api/fotos/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { enviar, type Item } from '@/lib/fila'
import type { Usuario } from '@/lib/permissoes'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

let a: Usuario, b: Usuario, obra: string, obraB: string
const campos = (o = {}) => ({ data: '2026-01-05', clima_manha: 'sol', clima_tarde: 'chuva', equipe: '4', atividades: 'Reboco', ocorrencias: '', ...o })
const cab = (u: Usuario, origem = 'https://app.com') => ({ origin: origem, host: 'app.com', 'x-usuario': u.id })
const mandar = (corpo: object, u = a, origem?: string) => POST(new Request('https://app.com/api/diario', { method: 'POST', body: JSON.stringify(corpo), headers: cab(u, origem) }))
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 9, 0, 9, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1, 0xff, 0xda, 0, 3, 0, 1, 2, 0xff, 0xd9])
const foto = (diario: string, id: string, u = a) => FOTO(new Request(`https://app.com/api/fotos?diario=${diario}&id=${id}`, { method: 'POST', body: JPEG, headers: cab(u) }))
const contar = (t: string) => comEmpresa(a, async (q) => (await q(`select count(*) as n from ${t}`))[0].n)

beforeAll(async () => {
  const criar = async (nome: string) => {
    const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
    const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','campo') returning id`, [e.id, `${nome}@teste.com`]))
    const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'campo' }
    const [o] = await comEmpresa(u, (q) => q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('Obra','2026-01-01','2027-01-01',1000) returning id`))
    return [u, o.id as string] as const
  }
  ;[a, obra] = await criar('dia-a'); [b, obraB] = await criar('dia-b')
})

it('reenviar o mesmo registro ou a mesma foto não duplica', async () => {
  sessao.u = a
  const id = randomUUID(), f = randomUUID()
  const r = await Promise.all([1, 2, 3].map(() => mandar({ ...campos(), id, obra_id: obra })))
  expect(r.map((x) => x.status)).toEqual([200, 200, 200])
  expect(await contar('diarios')).toBe(1)
  expect([(await foto(id, f)).status, (await foto(id, f)).status]).toEqual([200, 200])
  expect(await contar('fotos')).toBe(1)
  expect((await mandar({ ...campos(), id: randomUUID(), obra_id: obra })).status).toBe(409) // outro registro no mesmo dia
})

it('exige sessão, origem, a mesma pessoa e a própria empresa', async () => {
  const novo = () => ({ ...campos({ data: '2026-01-06' }), id: randomUUID(), obra_id: obra })
  sessao.u = null
  expect((await mandar(novo())).status).toBe(401)
  sessao.u = a
  expect((await mandar(novo(), a, 'https://mau.com')).status).toBe(403)
  expect((await mandar(novo(), b)).status).toBe(401) // escrito por outra pessoa no mesmo aparelho
  expect((await mandar({ ...novo(), obra_id: obraB })).status).toBe(404)
  for (const ruim of [{ data: '2099-01-01' }, { equipe: 'x' }, { atividades: '' }, { atividades: 'x'.repeat(4001) }, { clima_manha: 'neve' }, { atividades: 'a\0b' }, { id: 'x' }]) expect((await mandar({ ...novo(), ...ruim })).status, JSON.stringify(ruim)).toBe(400)
  // Id que já existe em outra empresa: recusa, sem contar o que é.
  const [d] = await comEmpresa(a, (q) => q('select id from diarios'))
  sessao.u = b
  expect((await mandar({ ...campos(), id: d.id, obra_id: obraB }, b)).status).toBe(409)
  expect((await foto(d.id, randomUUID(), b)).status).toBe(404)
  expect((await foto(d.id, randomUUID(), a)).status).toBe(401) // foto da pessoa anterior espera por ela, não some
  sessao.u = a
  expect(await contar('diarios')).toBe(1)
})

it('fila: continua de onde o sinal caiu e separa o que passa sozinho do que precisa de gente', async () => {
  const item = (): Item => ({ id: 'd', usuario: 'u', obra_id: 'o', obra: 'Obra', campos: {}, criado: 0, fotos: [{ id: 'f1', dados: new Blob(['1']) }, { id: 'f2', dados: new Blob(['2']) }] })
  const respostas: (number | 'cai')[] = [], pedidos: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    pedidos.push(url.replace(/^\/api\/(diario|fotos)(?:.*id=(f\d))?$/, '$1$2'))
    const r = respostas.shift()!
    if (r === 'cai') throw new TypeError('rede')
    return new Response(JSON.stringify({ erro: 'motivo' }), { status: r })
  })
  try {
    const i = item(), anotar = vi.fn(async () => {})
    respostas.push(200, 200, 'cai')
    expect(await enviar(i, anotar)).toEqual({ tipo: 'depois' })
    expect([i.gravado, i.fotos.length]).toEqual([true, 1])
    respostas.push(200)
    expect(await enviar(i, anotar)).toEqual({ tipo: 'ok', aviso: undefined })
    expect(pedidos).toEqual(['diario', 'fotosf1', 'fotosf2', 'fotosf2'])
    for (const [status, tipo] of [[409, 'recusado'], [400, 'recusado'], [404, 'recusado'], [401, 'depois'], [429, 'depois'], [503, 'depois']] as const) {
      respostas.push(status)
      const r = await enviar(item(), anotar)
      expect(r.tipo, String(status)).toBe(tipo)
      if (r.tipo === 'depois') expect(r.seguir, String(status)).toBe(status >= 500) // erro só deste registro não segura os outros
    }
    respostas.push(200, 415, 200)
    expect(await enviar(item(), anotar)).toMatchObject({ tipo: 'ok', aviso: expect.stringContaining('motivo') })
  } finally { vi.unstubAllGlobals() }
})
