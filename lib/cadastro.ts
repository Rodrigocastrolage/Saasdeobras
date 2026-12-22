/** Empresa nova pelo site. Em produção fica fechado até definir CADASTRO_ABERTO=sim; convite para a equipe não depende disto. */
export const cadastroAberto = () => process.env.NODE_ENV !== 'production' || process.env.CADASTRO_ABERTO === 'sim'
export const CADASTRO_FECHADO = 'O cadastro está fechado no momento. Para entrar numa empresa que já usa o Obra Certa, peça um convite a quem administra a conta.'
