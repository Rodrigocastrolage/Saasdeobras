export type Papel = 'admin' | 'engenheiro' | 'campo'
export type Usuario = { id: string; empresa_id: string; empresa: string; nome: string; email: string; papel: Papel }

export const PAPEIS: Record<Papel, { nome: string; descricao: string }> = {
  admin: { nome: 'Administrador', descricao: 'Vê e edita tudo, gerencia a equipe e pode excluir obras.' },
  engenheiro: { nome: 'Engenheiro', descricao: 'Cuida das obras, dos materiais e do dinheiro. Não mexe na equipe.' },
  campo: { nome: 'Campo', descricao: 'Preenche o diário e dá baixa em material. Não vê valores em dinheiro.' },
}

const REGRAS = {
  equipe: ['admin'],
  excluirObra: ['admin'],
  obras: ['admin', 'engenheiro'], // criar e editar obra, cronograma e lista de materiais
  financeiro: ['admin', 'engenheiro'], // ver ou lançar qualquer valor em dinheiro
  campo: ['admin', 'engenheiro', 'campo'], // diário, consumo e perda
} as const satisfies Record<string, readonly Papel[]>

export type Permissao = keyof typeof REGRAS
export const pode = (u: { papel: Papel }, p: Permissao) => (REGRAS[p] as readonly Papel[]).includes(u.papel)
