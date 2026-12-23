import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import Privacidade from '@/app/(textos)/privacidade/page'
import Termos from '@/app/(textos)/termos/page'
import { Aceite, LinksTextos } from '@/componentes/textos'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') } }))
afterEach(() => { vi.unstubAllEnvs() })
const paginas = [Termos, Privacidade]

it('sem responsável e contato, em produção não há página, link nem frase de aceite', () => {
  vi.stubEnv('NODE_ENV', 'production')
  for (const [nome, contato] of [['', ''], ['Fulano', ''], ['', 'a@b.com'], ['  ', 'a@b.com']]) {
    vi.stubEnv('RESPONSAVEL_NOME', nome); vi.stubEnv('RESPONSAVEL_CONTATO', contato)
    for (const p of paginas) expect(() => p()).toThrow('404')
    expect(LinksTextos()).toBeNull(); expect(Aceite({ botao: 'x' })).toBeNull()
  }
})

it('com responsável, as duas páginas dizem quem é e como falar, sem espaço em branco', () => {
  vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('RESPONSAVEL_NOME', 'Obras <b>Ltda'); vi.stubEnv('RESPONSAVEL_CONTATO', 'oi@exemplo.com')
  for (const p of paginas) {
    const h = renderToStaticMarkup(p())
    expect(h).toContain('Obras &lt;b&gt;Ltda'); expect(h).toContain('mailto:oi@exemplo.com'); expect(h).not.toMatch(/\[nome|\[e-mail|\[CNPJ/)
  }
})

it('a privacidade cita todo fornecedor que recebe dado, e o prazo da sessão é o do código', () => {
  const t = readFileSync('app/(textos)/privacidade/page.tsx', 'utf8')
  for (const f of ['Vercel', 'Supabase', 'OpenAI', 'Estados Unidos']) expect(t).toContain(f)
  expect(t).toContain(`vence em ${/const DIAS = (\d+)/.exec(readFileSync('lib/sessao.ts', 'utf8'))![1]} dias`)
  expect(t).toContain('cerca de 30 dias'); expect(readFileSync('lib/limites.ts', 'utf8')).toContain("interval '30 days'")
})
