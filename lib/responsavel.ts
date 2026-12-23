/** Versão dos textos: mudou o sentido de alguma regra, mude a data. Fica registrada em `auditoria` no aceite. */
export const VERSAO_TEXTOS = '2026-12-23'

/**
 * Quem responde pelo serviço nos termos e na privacidade. Vem do ambiente para o nome não ficar no código.
 * Sem nome ou contato, as duas páginas não existem em produção: texto legal sem responsável não vale.
 */
export function responsavel() {
  const nome = process.env.RESPONSAVEL_NOME?.trim(), contato = process.env.RESPONSAVEL_CONTATO?.trim(), documento = process.env.RESPONSAVEL_DOCUMENTO?.trim() ?? ''
  if (nome && contato) return { nome, contato, documento }
  return process.env.NODE_ENV === 'production' ? null : { nome: '[nome do responsável]', contato: '[e-mail de contato]', documento: '[CNPJ ou CPF]' }
}
export type Responsavel = NonNullable<ReturnType<typeof responsavel>>
