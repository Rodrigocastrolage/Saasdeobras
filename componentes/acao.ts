'use client'
import { unstable_isUnrecognizedActionError as paginaVelha } from 'next/navigation'
import { useActionState } from 'react'
import type { Estado } from '@/lib/acao'

export type Acao = (s: Estado, fd: FormData) => Promise<Estado>
export type EstadoNaTela = (NonNullable<Estado> & { atualizar?: boolean }) | null

/** useActionState que aguenta publicação de versão nova: a página aberta antes dela avisa, sem apagar o que foi digitado. */
export const useAcao = (acao: Acao) => useActionState<EstadoNaTela, FormData>(async (s, fd) => {
  try { return await acao(s, fd) } catch (e) {
    if (!paginaVelha(e)) throw e // inclui o redirecionamento do Next
    return { erro: 'O sistema foi atualizado enquanto esta página estava aberta, e nada foi salvo. Copie o que digitou, se precisar, e atualize a página.', atualizar: true }
  }
}, null)
