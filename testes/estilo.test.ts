import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

it('nada fica preso com position: fixed: no iPhone a barra de baixo se solta e para no meio da tela', () => {
  expect(css).not.toMatch(/position:\s*fixed/)
})
it('impressão solta a altura da tela, senão só sai a primeira página', () => {
  const papel = css.slice(css.lastIndexOf('@media print'))
  expect(papel).toMatch(/\.casca \{[^}]*height: auto; overflow: visible/)
  expect(papel).toMatch(/\.conteudo \{[^}]*overflow: visible/)
})
it('no celular, cada bloco da tela tem a altura do conteúdo: sem isto a tabela de materiais fica espremida', () => {
  expect(css).toMatch(/\.conteudo \{[^}]*grid-auto-rows: max-content;[^}]*overflow-y: auto/)
})
