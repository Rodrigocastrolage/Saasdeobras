import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { conferirSenha, FilaCheia, gerarHash, hashToken, problemaNaSenha } from '@/lib/senha'
import { CONVITE_VALIDO } from '@/lib/convites'
import { buscarConversa, criarConversa, listarConversas, marcarFinanceira } from '@/lib/conversas'
import { gravarSenha, gravarSessao } from '@/lib/credencial'
import { lerCorpo } from '@/lib/corpo'
import { ferramentas } from '@/lib/ia'
import { comEmpresa, sistema } from '@/lib/banco'
import { criarObraExemplo } from '@/lib/exemplo'

const arquivos = (pasta: string): string[] => readdirSync(pasta, { withFileTypes: true }).flatMap((f) =>
  f.isDirectory() ? arquivos(path.join(pasta, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(pasta, f.name)] : [])
const codigo = ['app', 'acoes', 'componentes', 'lib'].flatMap(arquivos).map((f) => [f, readFileSync(f, 'utf8')] as const)

describe('senha', () => {
  it('confere certa, recusa errada e conta inexistente', async () => {
    const h = await gerarHash('uma frase bem longa')
    expect(h).not.toContain('frase')
    expect(await conferirSenha('uma frase bem longa', h)).toBe(true)
    expect(await conferirSenha('outra', h)).toBe(false)
    expect(await conferirSenha('outra', undefined)).toBe(false)
  })
  it('recusa senha fraca', () => {
    for (const s of ['curta', '1234567890', 'aaaaaaaaaaaa', 'senha12345', 'rodolfo-2026']) expect(problemaNaSenha(s, 'rodolfo@x.com'), s).not.toBeNull()
    expect(problemaNaSenha('laje batida na terça')).toBeNull()
  })
})

describe('abuso', () => {
  it('enxurrada de logins enche a fila em vez de tomar o servidor, e a fila esvazia', async () => {
    const r = await Promise.allSettled(Array.from({ length: 45 }, () => conferirSenha('x', undefined)))
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(42) // 2 calculando + 40 na fila
    expect(r.filter((x) => x.status === 'rejected' && x.reason instanceof FilaCheia)).toHaveLength(3)
    expect(await conferirSenha('x', undefined)).toBe(false)
  })
  it('login ou troca que conferiu a senha antiga não vale depois que ela mudou', async () => {
    const [e] = await sistema((q) => q(`insert into empresas (nome) values ('s') returning id`))
    const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x','corrida@teste.com','antiga','admin') returning id`, [e.id]))
    const sessoes = async () => (await sistema((q) => q('select 1 from sessoes where usuario_id = $1', [u.id]))).length
    expect(await sistema((q) => gravarSessao(q, 'c1', u.id, 'antiga', 1))).toBe(true)
    await sistema((q) => q(`insert into convites (token_hash, empresa_id, email, papel, usuario_id, criado_por, expira_em) values ('link',$1,'corrida@teste.com','admin',$2,$2, now() + interval '1 day')`, [e.id, u.id]))
    // Ao mesmo tempo: a dona troca a senha, o invasor tenta trocar e entrar com a antiga.
    const [a, b] = await Promise.all([
      sistema((q) => gravarSenha(q, u.id, 'antiga', 'da dona')), sistema((q) => gravarSenha(q, u.id, 'antiga', 'do invasor')),
      sistema((q) => gravarSessao(q, 'c2', u.id, 'antiga', 1)),
    ])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    expect(await sessoes()).toBe(0)
    expect(await sistema((q) => q('select 1 from convites where usuario_id = $1', [u.id]))).toEqual([]) // link de senha também cai
    expect(await sistema((q) => gravarSessao(q, 'c3', u.id, 'antiga', 1))).toBe(false)
    const atual = a ? 'da dona' : 'do invasor'
    await sistema((q) => q('update usuarios set ativo = false where id = $1', [u.id]))
    expect(await sistema((q) => gravarSessao(q, 'c4', u.id, atual, 1))).toBe(false)
  })
  it('conversa com valores some para quem perde o acesso ao dinheiro', async () => {
    const [e] = await sistema((q) => q(`insert into empresas (nome) values ('conv') returning id`))
    const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x','hist@teste.com','x','admin') returning id`, [e.id]))
    await comEmpresa({ id: u.id, empresa_id: e.id }, async (q) => {
      const admin = { papel: 'admin' } as const, campo = { papel: 'campo' } as const
      const cara = await criarConversa(q, admin, null, 'custo'), simples = await criarConversa(q, campo, null, 'reboco')
      expect(await buscarConversa(q, campo, cara)).toBeUndefined()
      expect((await buscarConversa(q, admin, cara)).id).toBe(cara)
      expect((await listarConversas(q, campo)).map((c) => c.id)).toEqual([simples])
      await marcarFinanceira(q, campo, simples)
      expect(await listarConversas(q, campo)).toHaveLength(1)
      await marcarFinanceira(q, admin, simples) // promovida, conversou e voltou a campo
      expect(await listarConversas(q, campo)).toEqual([])
    })
  })
  it('corpo acima do teto é cortado', async () => {
    const req = (n: number) => new Request('https://x.com', { method: 'POST', body: 'a'.repeat(n) })
    expect(await lerCorpo(req(101), 100)).toBeNull()
    expect((await lerCorpo(req(100), 100))!.length).toBe(100)
  })
  it('link gerado por administrador bloqueado ou rebaixado deixa de valer', async () => {
    const [e] = await sistema((q) => q(`insert into empresas (nome) values ('c') returning id`))
    const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x','conv@teste.com','x','admin') returning id`, [e.id]))
    await sistema((q) => q(`insert into convites (token_hash, empresa_id, email, papel, criado_por, expira_em) values ($1,$2,'n@teste.com','admin',$3, now() + interval '1 day')`, [hashToken('t'), e.id, u.id]))
    const vale = async () => (await sistema((q) => q(`select 1 from convites c where ${CONVITE_VALIDO}`, [hashToken('t')]))).length
    expect(await vale()).toBe(1)
    await sistema((q) => q('update usuarios set ativo = false where id = $1', [u.id]))
    expect(await vale()).toBe(0)
    await sistema((q) => q(`update usuarios set ativo = true, papel = 'campo' where id = $1`, [u.id]))
    expect(await vale()).toBe(0)
  })
})

describe('origem (CSRF)', () => {
  const req = (origin?: string) => new Request('https://app.com/api', { headers: { host: 'app.com', ...(origin && { origin }) } })
  it('só aceita o próprio site', () => {
    expect(mesmaOrigem(req('https://app.com'))).toBe(true)
    for (const o of [undefined, 'https://mal.com', 'https://app.com.mal.com', 'null']) expect(mesmaOrigem(req(o)), String(o)).toBe(false)
  })
  it('APP_URL manda sobre o cabeçalho host', () => {
    vi.stubEnv('APP_URL', 'https://oficial.com')
    expect(mesmaOrigem(req('https://app.com'))).toBe(false)
    vi.unstubAllEnvs()
  })
})

describe('regras do código', () => {
  it('toda ação de obra passa por executar(), com permissão', () => {
    const fonte = readFileSync('acoes/obras.ts', 'utf8') + readFileSync('acoes/gestao.ts', 'utf8') + readFileSync('acoes/ferramentas.ts', 'utf8')
    const acoes = fonte.split(/^export async function /m).slice(1)
    expect(acoes.length).toBeGreaterThan(30)
    for (const a of acoes) expect(a, a.slice(0, 30)).toMatch(/return executar\('(obras|financeiro|campo|excluirObra)'/)
  })
  it('toda rota /api confere a sessão, e POST confere a origem', () => {
    for (const [f, t] of codigo.filter(([f]) => f.endsWith('route.ts'))) {
      // Só o agendador entra sem sessão, com o segredo dele.
      if (f === path.join('app', 'api', 'avisos', 'disparar', 'route.ts')) { expect(t).toContain('timingSafeEqual('); continue }
      expect(t, f).toContain('usuarioAtual()')
      if (/function (POST|PUT|PATCH|DELETE)/.test(t)) expect(t, f).toContain('mesmaOrigem(req)')
    }
  })
  it('toda página do app exige login', () => {
    for (const [f, t] of codigo.filter(([f]) => f.startsWith('app/app') && /(page|layout)\.tsx$/.test(f))) expect(t, f).toMatch(/exigir\(|obraDaPagina\(/)
  })
  it('sem HTML cru, eval ou segredo no navegador', () => {
    for (const [f, t] of codigo) {
      expect(t, f).not.toMatch(/dangerouslySetInnerHTML|\beval\(|new Function\(|NEXT_PUBLIC_/)
      if (/^'use client'/.test(t)) expect(t, f).not.toMatch(/process\.env|@\/lib\/(banco|sessao|ia|nota-ia|uso|senha)'/)
    }
  })
  it('formulário com senha tratado no navegador é sempre POST: senão a senha iria para o endereço', () => {
    const forms = codigo.filter(([, t]) => /type="password"/.test(t)).flatMap(([f, t]) => [...t.matchAll(/<form\b[^>]*onSubmit[^>]*>/g)].map((m) => [f, m[0]]))
    expect(forms.length).toBeGreaterThan(0)
    for (const [f, tag] of forms) expect(tag, f).toContain('method="post"')
  })
  it('sistema() (acesso irrestrito) só nos arquivos conhecidos', () => {
    const usam = codigo.filter(([, t]) => /\bsistema\(/.test(t)).map(([f]) => f).sort()
    expect(usam).toEqual(['acoes/conta.ts', 'app/(conta)/convite/[token]/page.tsx', 'app/api/avisos/route.ts', 'app/api/copia/route.ts', 'app/app/equipe/page.tsx', 'lib/confirmar-senha.ts', 'lib/conta-nova.ts', 'lib/limites.ts', 'lib/push.ts', 'lib/sessao.ts', 'lib/uso.ts'])
  })
})

describe('perfil de campo e IA', () => {
  it('campo não tem acesso a dinheiro, obra ou equipe', () => {
    for (const p of ['financeiro', 'obras', 'equipe', 'excluirObra'] as const) expect(pode({ papel: 'campo' }, p)).toBe(false)
    expect(pode({ papel: 'engenheiro' }, 'equipe')).toBe(false)
  })
  it('nenhuma ferramenta da IA entrega valor em dinheiro ao perfil de campo, nem obra de outra empresa', async () => {
    const nova = (papel: 'admin' | 'campo', empresa_id: string, id: string) => ({ id, empresa_id, empresa: 'x', nome: 'x', email: 'x', papel })
    const [e] = await sistema((q) => q(`insert into empresas (nome) values ('ia') returning id`))
    const [u] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x','ia@teste.com','x','admin') returning id`, [e.id]))
    const [outra] = await sistema((q) => q(`insert into empresas (nome) values ('outra') returning id`))
    const obra_id = await comEmpresa({ id: u.id, empresa_id: e.id }, criarObraExemplo)
    const rodar = async (papel: 'admin' | 'campo', empresa: string) => {
      const r: Record<string, string> = {}
      for (const f of ferramentas(nova(papel, empresa, u.id)))
        if (f.nome !== 'calcular_material') r[f.nome] = await f.executar(JSON.stringify({ obra_id, dias: 10 }))
      return r
    }
    const admin = await rodar('admin', e.id)
    expect(admin.resumo_da_obra).toContain('custo_final_projetado')
    const campo = Object.values(await rodar('campo', e.id)).join('\n')
    expect(campo).toContain('Cimento')
    expect(campo).toContain('Betoneira 400 L')
    expect(admin.ferramentas_da_obra).toContain('custo_estimado')
    expect(campo).not.toMatch(/reais|orcamento_reais|preco|fornecedor|custo|saldo|variacao|compra_anterior|subiu|R\$|valor":/)
    const alheia = await rodar('admin', outra.id)
    expect(alheia.listar_obras).toBe('[]')
    for (const n of ['resumo_da_obra', 'materiais_da_obra', 'gastos_da_obra', 'diario_da_obra', 'ferramentas_da_obra']) expect(alheia[n]).toContain('Obra não encontrada')
  })
})
