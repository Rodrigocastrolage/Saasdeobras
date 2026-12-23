'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { Icone, type NomeIcone } from './icones'

type Item = { href: string; nome: string; icone: NomeIcone; curto?: string }
const UUID = /^[0-9a-f-]{36}$/

/** Dentro de uma obra o menu é o dela; Calculadora e Assistente guardam a obra em ?obra= para não perder o lugar. */
export function Navegacao({ lugar, financeiro, edita, equipe }: { lugar: 'lateral' | 'inferior'; financeiro: boolean; edita: boolean; equipe: boolean }) {
  const caminho = usePathname(), busca = useSearchParams(), barra = useRef<HTMLElement>(null)
  // Tocar fora fecha o "Mais".
  useEffect(() => {
    const fora = (e: PointerEvent) => { const d = barra.current?.querySelector('details[open]'); if (d && !d.contains(e.target as Node)) d.removeAttribute('open') }
    document.addEventListener('pointerdown', fora)
    return () => document.removeEventListener('pointerdown', fora)
  }, [])
  const daUrl = caminho.match(/^\/app\/obras\/([^/]+)/)?.[1] ?? busca.get('obra') ?? ''
  const obra = UUID.test(daUrl) ? daUrl : null
  const b = `/app/obras/${obra}`, q = obra ? `?obra=${obra}` : ''

  const calculadora: Item = { href: `/app/calculadora${q}`, nome: 'Calculadora', icone: 'calculadora' }
  const assistente: Item = { href: `/app/assistente${q}`, nome: 'Assistente', icone: 'assistente' }
  const materiais: Item = { href: `${b}/materiais`, nome: 'Materiais', icone: 'materiais' }
  const diario: Item = { href: `${b}/diario`, nome: 'Diário de obra', curto: 'Diário', icone: 'diario' }
  const geral: Item = { href: b, nome: 'Visão geral', curto: 'Início', icone: 'geral' }
  const cronograma: Item = { href: `${b}/cronograma`, nome: 'Cronograma', icone: 'cronograma' }
  const historico: Item = { href: `${b}/historico`, nome: 'Linha do tempo', icone: 'historico' }
  const cotacoes: Item[] = financeiro ? [{ href: `${b}/cotacoes`, nome: 'Cotações', icone: 'cotacoes' }] : []
  const dinheiro: Item[] = financeiro ? [{ href: `${b}/dinheiro`, nome: 'Dinheiro', icone: 'dinheiro' }, { href: `${b}/contas`, nome: 'Contas', icone: 'contas' }] : []
  const pessoal: Item = { href: `${b}/mao-de-obra`, nome: 'Mão de obra', icone: 'maodeobra' }
  const ferramentas: Item = { href: `${b}/ferramentas`, nome: 'Ferramentas', icone: 'ferramentas' }
  const relatorio: Item[] = edita ? [{ href: `${b}/relatorio`, nome: 'Relatório', icone: 'relatorio' }] : []
  const obras: Item = { href: '/app', nome: obra ? 'Todas as obras' : 'Obras', icone: 'obras' }
  const ajustes: Item[] = obra && edita ? [{ href: `${b}/ajustes`, nome: 'Ajustes da obra', icone: 'ajustes' }] : []
  const pessoas: Item[] = equipe ? [{ href: '/app/equipe', nome: 'Equipe', icone: 'equipe' }] : []
  const conta: Item = { href: '/app/conta', nome: 'Conta', icone: 'conta' }

  const cima = obra ? [geral, historico, cronograma, diario, pessoal, materiais, ferramentas, ...cotacoes, ...dinheiro, ...relatorio, calculadora, assistente] : [obras, calculadora, assistente]
  const baixo = obra ? [obras, ...ajustes, ...pessoas] : pessoas
  const celular = obra ? [geral, materiais, diario, assistente] : [obras, calculadora, assistente, ...pessoas, conta]
  const resto = obra ? [historico, cronograma, pessoal, ferramentas, ...cotacoes, ...dinheiro, ...relatorio, calculadora, ...baixo, conta] : []

  const ativo = (i: Item) => i.href.split('?')[0] === caminho || ((i.icone === 'cotacoes' || i.icone === 'maodeobra') && caminho.startsWith(`${i.href}/`))
  const link = (i: Item, curto = false) => (
    <Link key={i.href} href={i.href} aria-current={ativo(i) ? 'page' : undefined}><Icone nome={i.icone} tamanho={curto ? 22 : 18} />{curto ? i.curto ?? i.nome : i.nome}</Link>
  )
  if (lugar === 'lateral') return (
    <nav className="menu" aria-label="Principal">{cima.map((i) => link(i))}{baixo.length > 0 && <hr />}{baixo.map((i) => link(i))}</nav>
  )
  return (
    <nav className="barra-inferior" ref={barra} aria-label="Principal">
      {celular.map((i) => link(i, true))}
      {resto.length > 0 && <details key={caminho} className={resto.some(ativo) ? 'ativa' : ''}>
        <summary><Icone nome="mais" tamanho={22} />Mais</summary><div className="menu">{resto.map((i) => link(i))}</div>
      </details>}
    </nav>
  )
}
