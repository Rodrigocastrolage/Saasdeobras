import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { aceitarConvite, alterarMembro, convidar, linkDeSenha } from '@/acoes/conta'
import { sistema } from '@/lib/banco'
import type { Papel, Usuario } from '@/lib/permissoes'
import { gerarHash } from '@/lib/senha'

const s = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }))
vi.mock('next/navigation', () => ({ redirect: (p: string) => { throw new Error(`ir:${p}`) } }))
vi.mock('@/lib/sessao', async (original) => ({ ...(await original<object>()), usuarioAtual: async () => s.u }))
const f = (o: Record<string, string>) => { const d = new FormData(); for (const k in o) d.set(k, o[k]); return d }
const SENHA = 'laje batida na terca', PEDE = /Digite sua senha/
let hash: string, empresa: string, dono: Usuario, n = 0
const pessoa = async (papel: Papel, ativo = true) => {
  const email = `cs${++n}@teste.com`
  const [p] = await sistema((q) => q('insert into usuarios (empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$2,$3,$4,$5) returning id', [empresa, email, hash, papel, ativo]))
  return { id: p.id, empresa_id: empresa, empresa: 'cs', nome: email, email, papel } as Usuario
}
const como = async (u: Usuario) => (await sistema((q) => q('select papel, ativo from usuarios where id = $1', [u.id])))[0]
const convites = async () => (await sistema((q) => q('select count(*) as n from convites where empresa_id = $1', [empresa])))[0].n
const mudar = (u: Usuario, papel: Papel, ativo: string, senha?: string) => alterarMembro(null, f({ usuario_id: u.id, papel, ativo, ...(senha ? { senha } : {}) }))

beforeAll(async () => { hash = await gerarHash(SENHA) })
beforeEach(async () => {
  empresa = (await sistema((q) => q(`insert into empresas (nome) values ('cs') returning id`)))[0].id
  s.u = dono = await pessoa('admin')
})

it('convidar administrador pede a senha; engenheiro e campo, não', async () => {
  const chamar = (papel: string, senha?: string) => convidar(null, f({ email: `novo${++n}@teste.com`, papel, ...(senha ? { senha } : {}) }))
  expect((await chamar('admin'))?.erro).toMatch(PEDE)
  expect((await chamar('admin', 'errada'))?.erro).toMatch(/não confere/)
  expect(await convites()).toBe(0)
  for (const p of ['engenheiro', 'campo']) expect((await chamar(p))?.link, p).toBeTruthy()
  expect((await chamar('admin', SENHA))?.link).toBeTruthy()
  expect(await sistema((q) => q(`select detalhe from auditoria where empresa_id = $1 and acao = 'login_falhou'`, [empresa]))).toEqual([{ detalhe: 'ao convidar administrador' }])
})

it('link de senha de administrador pede a senha; dos outros, não', async () => {
  const outro = await pessoa('admin'), campo = await pessoa('campo')
  const link = (u: Usuario, senha?: string) => linkDeSenha(null, f({ usuario_id: u.id, ...(senha ? { senha } : {}) }))
  expect((await link(outro))?.erro).toMatch(PEDE)
  expect(await convites()).toBe(0)
  expect((await link(outro, SENHA))?.link).toBeTruthy()
  expect((await link(campo))?.link).toBeTruthy()
})

it('promover ou desbloquear administrador pede a senha; bloquear e rebaixar são na hora', async () => {
  const campo = await pessoa('campo'), preso = await pessoa('admin', false), outro = await pessoa('admin')
  expect((await mudar(campo, 'admin', 'sim'))?.erro).toMatch(PEDE)
  expect((await mudar(preso, 'admin', 'sim'))?.erro).toMatch(PEDE)
  expect([await como(campo), await como(preso)]).toEqual([{ papel: 'campo', ativo: true }, { papel: 'admin', ativo: false }])
  // Em dois passos também não: vira administrador bloqueado, e desbloquear pede a senha.
  expect((await mudar(campo, 'admin', 'nao'))?.ok).toBeTruthy()
  expect((await mudar(campo, 'admin', 'sim'))?.erro).toMatch(PEDE)
  expect((await mudar(outro, 'admin', 'sim'))?.ok).toBeTruthy() // já era: nada muda
  expect((await mudar(outro, 'campo', 'sim'))?.ok).toBeTruthy()
  expect((await mudar(outro, 'admin', 'sim', SENHA))?.ok).toBeTruthy()
  expect(await como(outro)).toEqual({ papel: 'admin', ativo: true })
})

it('link gerado sem senha quando a pessoa era de campo cai quando ela vira administradora', async () => {
  const campo = await pessoa('campo')
  const link = (await linkDeSenha(null, f({ usuario_id: campo.id })))!.link!
  expect((await mudar(campo, 'admin', 'sim', SENHA))?.ok).toBeTruthy()
  expect((await aceitarConvite(null, f({ token: link.split('/').pop()!, senha: 'outra laje na quarta' })))?.erro).toMatch(/venceu/)
})

it('as telas somam as tentativas, e na oitava nem a senha certa passa', async () => {
  const outro = await pessoa('admin'), campo = await pessoa('campo')
  await Promise.all(Array.from({ length: 9 }, (_, i) => i % 3 === 0 ? mudar(campo, 'admin', 'sim', 'x') : i % 3 === 1 ? linkDeSenha(null, f({ usuario_id: outro.id, senha: 'x' })) : convidar(null, f({ email: 'z@teste.com', papel: 'admin', senha: 'x' }))))
  expect((await mudar(campo, 'admin', 'sim', SENHA))?.erro).toMatch(/15 minutos/)
  expect(await como(campo)).toEqual({ papel: 'campo', ativo: true })
  expect((await mudar(outro, 'admin', 'nao'))?.ok).toBeTruthy() // bloquear alguém nunca fica preso
})

it('pessoa de outra empresa não é achada, nem gasta tentativa', async () => {
  const meu = dono, alheio = await pessoa('admin')
  empresa = (await sistema((q) => q(`insert into empresas (nome) values ('cs2') returning id`)))[0].id
  s.u = await pessoa('admin')
  for (const r of [await mudar(alheio, 'admin', 'sim', SENHA), await linkDeSenha(null, f({ usuario_id: meu.id, senha: SENHA }))]) expect(r?.erro).toMatch(/não encontrada/)
})
