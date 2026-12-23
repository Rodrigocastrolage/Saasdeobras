import type { Consulta, Linha } from '@/lib/banco'
import { APP, data, hoje } from '@/lib/formato'
import { CATEGORIAS, CLIMAS, SITUACOES } from '@/lib/obra'
import type { Aba, Coluna } from '@/lib/planilha'

const de = (mapa: Record<string, string>, v: string) => mapa[v] ?? v
const simNao = (v: boolean) => (v ? 'Sim' : 'Não')
const OBRA: Coluna = ['Obra', 'texto', 28]

/** Cada assunto vira uma aba: colunas, consulta e como a linha é escrita. A ordem do `select` não importa; a da lista, sim. */
const ABAS: { nome: string; explica: string; colunas: Coluna[]; sql: string; linha: (l: Linha) => unknown[] }[] = [
  { nome: 'Obras', explica: 'Uma linha por obra. "Gasto" soma as abas Dinheiro e Compras e uso.',
    colunas: [OBRA, ['Endereço', 'texto', 32], ['Tipo', 'texto'], ['Área (m²)', 'numero'], ['Início', 'data'], ['Entrega prevista', 'data'], ['Situação', 'texto'], ['Orçamento', 'dinheiro', 18], ['Recebido', 'dinheiro', 18], ['Gasto', 'dinheiro', 18]],
    sql: `select o.*, (select sum(valor_centavos) from lancamentos where obra_id = o.id and tipo = 'aporte') as recebido,
                 coalesce((select sum(valor_centavos) from lancamentos where obra_id = o.id and tipo = 'gasto'), 0) + coalesce((select sum(total_centavos) from movimentos where obra_id = o.id), 0) as gasto
            from obras o order by o.nome, o.id`,
    linha: (l) => [l.nome, l.endereco, l.tipo, l.area_m2, l.inicio, l.fim_previsto, de(SITUACOES, l.situacao), l.orcamento_centavos, l.recebido ?? 0, l.gasto] },
  { nome: 'Etapas', explica: 'O cronograma. Peso é a fatia da etapa no trabalho total.',
    colunas: [OBRA, ['Etapa', 'texto', 32], ['Peso', 'numero'], ['Início previsto', 'data'], ['Fim previsto', 'data'], ['Pronto (%)', 'numero']],
    sql: 'select o.nome as obra, e.* from etapas e join obras o on o.id = e.obra_id order by o.nome, o.id, e.ordem, e.inicio_previsto',
    linha: (l) => [l.obra, l.nome, l.peso, l.inicio_previsto, l.fim_previsto, l.progresso] },
  { nome: 'Avanço', explica: 'Quanto da obra estava pronto em cada dia.',
    colunas: [OBRA, ['Data', 'data'], ['Pronto (%)', 'numero']],
    sql: 'select o.nome as obra, p.* from progresso_diario p join obras o on o.id = p.obra_id order by o.nome, o.id, p.data',
    linha: (l) => [l.obra, l.data, l.progresso] },
  { nome: 'Materiais', explica: 'A lista de materiais, com o que foi previsto, comprado, usado e perdido.',
    colunas: [OBRA, ['Material', 'texto', 28], ['Etapa', 'texto', 28], ['Unidade', 'texto', 12], ['Previsto', 'numero'], ['Preço previsto', 'dinheiro', 18], ['Comprado', 'numero'], ['Usado', 'numero'], ['Perdido', 'numero'], ['Em estoque', 'numero'], ['Gasto', 'dinheiro', 18]],
    sql: `select o.nome as obra, m.*, e.nome as etapa, s.* from materiais m join obras o on o.id = m.obra_id left join etapas e on e.id = m.etapa_id
            left join lateral (select coalesce(sum(quantidade) filter (where tipo = 'compra'), 0) as comprado, coalesce(sum(quantidade) filter (where tipo = 'consumo'), 0) as usado,
                                      coalesce(sum(quantidade) filter (where tipo = 'perda'), 0) as perdido, coalesce(sum(case tipo when 'compra' then quantidade else -quantidade end), 0) as estoque,
                                      coalesce(sum(total_centavos), 0) as gasto from movimentos where material_id = m.id) s on true
           order by o.nome, o.id, e.ordem nulls last, m.nome`,
    linha: (l) => [l.obra, l.nome, l.etapa, l.unidade, l.qtd_prevista, l.preco_previsto_centavos, l.comprado, l.usado, l.perdido, l.estoque, l.gasto] },
  { nome: 'Compras e uso', explica: 'Toda compra, uso e perda de material.',
    colunas: [OBRA, ['Data', 'data'], ['O que foi', 'texto', 12], ['Material', 'texto', 28], ['Quantidade', 'numero'], ['Unidade', 'texto', 12], ['Valor total', 'dinheiro', 18], ['Fornecedor', 'texto', 28], ['Nota', 'texto', 28]],
    sql: 'select o.nome as obra, v.*, m.nome as material, m.unidade from movimentos v join materiais m on m.id = v.material_id join obras o on o.id = v.obra_id order by o.nome, o.id, v.data, v.criado_em, v.id',
    linha: (l) => [l.obra, l.data, de({ compra: 'Compra', consumo: 'Uso', perda: 'Perda' }, l.tipo), l.material, l.quantidade, l.unidade, l.total_centavos, l.fornecedor, l.nota] },
  { nome: 'Dinheiro', explica: 'Entradas e gastos, com diárias, vales e empreitas pagas. As compras de material estão na aba Compras e uso.',
    colunas: [OBRA, ['Data', 'data'], ['Tipo', 'texto', 12], ['Categoria', 'texto', 24], ['Descrição', 'texto', 44], ['Valor', 'dinheiro', 18]],
    sql: 'select o.nome as obra, l.* from lancamentos l join obras o on o.id = l.obra_id order by o.nome, o.id, l.data, l.criado_em, l.id',
    linha: (l) => [l.obra, l.data, l.tipo === 'aporte' ? 'Entrada' : 'Gasto', l.tipo === 'aporte' ? '' : de(CATEGORIAS, l.categoria), l.descricao, l.valor_centavos] },
  { nome: 'Contas', explica: 'Contas a pagar e a receber. Sem data em "Pago em", está em aberto. As pagas já estão em Dinheiro ou em Compras e uso: não some de novo.',
    colunas: [OBRA, ['Vencimento', 'data'], ['Tipo', 'texto', 12], ['Descrição', 'texto', 36], ['Pessoa ou empresa', 'texto', 28], ['Categoria', 'texto', 24], ['Parcela', 'texto', 12], ['Valor', 'dinheiro', 18], ['Pago em', 'data']],
    sql: 'select o.nome as obra, c.* from contas c join obras o on o.id = c.obra_id order by o.nome, o.id, c.vencimento, c.criado_em, c.parcela, c.id',
    linha: (l) => [l.obra, l.vencimento, l.tipo === 'pagar' ? 'A pagar' : 'A receber', l.descricao, l.pessoa, l.tipo === 'pagar' ? de(CATEGORIAS, l.categoria) : '', l.parcelas > 1 ? `${l.parcela} de ${l.parcelas}` : '', l.valor_centavos, l.pago_em] },
  { nome: 'Pessoas da obra', explica: 'Quem trabalha por diária.',
    colunas: [OBRA, ['Nome', 'texto', 28], ['Função', 'texto', 20], ['Telefone', 'texto', 20], ['Diária', 'dinheiro'], ['Trabalha hoje', 'texto', 16]],
    sql: 'select o.nome as obra, t.* from trabalhadores t join obras o on o.id = t.obra_id order by o.nome, o.id, t.nome, t.id',
    linha: (l) => [l.obra, l.nome, l.funcao, l.telefone, l.diaria_centavos, simNao(l.ativo)] },
  { nome: 'Presenças', explica: 'Os dias trabalhados e se a diária já foi paga.',
    colunas: [OBRA, ['Data', 'data'], ['Nome', 'texto', 28], ['Dias', 'numero'], ['Diária do dia', 'dinheiro'], ['Paga', 'texto', 10]],
    sql: 'select o.nome as obra, t.nome, p.* from presencas p join trabalhadores t on t.id = p.trabalhador_id join obras o on o.id = p.obra_id order by o.nome, o.id, p.data, t.nome, t.id',
    linha: (l) => [l.obra, l.data, l.nome, l.dias, l.diaria_centavos, simNao(!!l.lancamento_id)] },
  { nome: 'Vales', explica: 'Adiantamentos. Já estão em Dinheiro: não some de novo.',
    colunas: [OBRA, ['Data', 'data'], ['Nome', 'texto', 28], ['Valor', 'dinheiro'], ['Descontado', 'texto', 14]],
    sql: 'select o.nome as obra, t.nome, v.* from vales v join trabalhadores t on t.id = v.trabalhador_id join obras o on o.id = v.obra_id order by o.nome, o.id, v.data, t.nome, v.id',
    linha: (l) => [l.obra, l.data, l.nome, l.valor_centavos, simNao(!!l.acerto_id)] },
  { nome: 'Empreitas', explica: 'Serviços contratados por preço fechado e quanto já foi pago.',
    colunas: [OBRA, ['Quem faz', 'texto', 28], ['Serviço', 'texto', 36], ['Combinado', 'dinheiro', 18], ['Pago', 'dinheiro', 18]],
    sql: 'select o.nome as obra, e.*, coalesce((select sum(valor_centavos) from lancamentos where empreita_id = e.id), 0) as pago from empreitas e join obras o on o.id = e.obra_id order by o.nome, o.id, e.nome, e.id',
    linha: (l) => [l.obra, l.nome, l.servico, l.valor_centavos, l.pago] },
  { nome: 'Cotações', explica: 'O preço que cada fornecedor passou para cada item. O frete é da proposta inteira e se repete nas linhas dela.',
    colunas: [OBRA, ['Data', 'data'], ['Cotação', 'texto', 28], ['Material', 'texto', 28], ['Quantidade', 'numero'], ['Unidade', 'texto', 12], ['Fornecedor', 'texto', 28], ['Preço do item', 'dinheiro', 18], ['Frete da proposta', 'dinheiro', 20], ['Condição', 'texto', 24], ['Comprado de', 'texto', 28]],
    sql: `select o.nome as obra, c.titulo, to_char(c.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia, m.nome as material, m.unidade, i.quantidade, p.fornecedor, p.frete_centavos, p.condicao, pp.total_centavos, v.id is not null as comprado, v.fornecedor as de_quem
            from cotacoes c join obras o on o.id = c.obra_id join cotacao_itens i on i.cotacao_id = c.id join materiais m on m.id = i.material_id
            left join movimentos v on v.id = i.movimento_id left join propostas p on p.cotacao_id = c.id left join proposta_precos pp on pp.proposta_id = p.id and pp.item_id = i.id
           order by o.nome, o.id, c.criado_em, c.id, m.nome, i.id, p.criado_em, p.id`,
    linha: (l) => [l.obra, l.dia, l.titulo, l.material, l.quantidade, l.unidade, l.fornecedor, l.total_centavos, l.frete_centavos, l.condicao, l.comprado ? l.de_quem || 'Sim' : ''] },
  { nome: 'Ferramentas', explica: 'Onde está cada ferramenta e os aluguéis.',
    colunas: [OBRA, ['Ferramenta', 'texto', 28], ['Identificação', 'texto', 20], ['Quantidade', 'numero'], ['Lugar', 'texto', 24], ['Com quem', 'texto', 24], ['De quem é', 'texto', 14], ['Locadora', 'texto', 24], ['Valor do aluguel', 'dinheiro', 20], ['Por', 'texto', 12], ['Alugada em', 'data'], ['Devolver em', 'data'], ['Devolvida em', 'data'], ['Cobrado no acerto', 'dinheiro', 20]],
    sql: 'select o.nome as obra, e.* from equipamentos e join obras o on o.id = e.obra_id order by o.nome, o.id, e.nome, e.id',
    linha: (l) => [l.obra, l.nome, l.identificacao, l.quantidade, l.onde, l.responsavel, l.alugado ? 'Alugada' : 'Da empresa', l.locadora, l.valor_centavos, l.periodo && de({ mes: 'mês' }, l.periodo), l.inicio, l.devolver_em, l.devolvido_em, l.custo_centavos] },
  { nome: 'Caminho das ferramentas', explica: 'Por onde cada ferramenta passou.',
    colunas: [['Ferramenta', 'texto', 28], ['Data', 'data'], OBRA, ['Lugar', 'texto', 24], ['Com quem', 'texto', 24]],
    sql: `select e.nome, to_char(l.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia, o.nome as obra, l.onde, l.responsavel
            from equipamento_locais l join equipamentos e on e.id = l.equipamento_id join obras o on o.id = l.obra_id order by e.nome, e.id, l.criado_em, l.id`,
    linha: (l) => [l.nome, l.dia, l.obra, l.onde, l.responsavel] },
  { nome: 'Diário', explica: 'O diário de obra. As fotos não cabem na planilha: aqui vai só quantas são.',
    colunas: [OBRA, ['Data', 'data'], ['Manhã', 'texto', 12], ['Tarde', 'texto', 12], ['Deu para trabalhar', 'texto', 20], ['Pessoas', 'numero'], ['Atividades', 'texto', 70], ['Ocorrências', 'texto', 50], ['Fotos', 'numero']],
    sql: 'select o.nome as obra, d.*, (select count(*) from fotos f where f.diario_id = d.id) as fotos from diarios d join obras o on o.id = d.obra_id order by o.nome, o.id, d.data',
    linha: (l) => [l.obra, l.data, de(CLIMAS, l.clima_manha), de(CLIMAS, l.clima_tarde), simNao(l.praticavel), l.equipe, l.atividades, l.ocorrencias, l.fotos] },
]

/** Tudo o que a empresa lançou, uma aba por assunto. Tabela nova? O teste de `copia` cobra que ela entre aqui ou na lista do que fica de fora. */
export async function dadosDaCopia(q: Consulta, empresa: string): Promise<Aba[]> {
  const abas: Aba[] = []
  for (const { nome, colunas, sql, linha } of ABAS) abas.push({ nome, colunas, linhas: (await q(sql)).map(linha) })
  const inicio: Aba = { nome: 'Comece aqui', colunas: [['Aba', 'texto', 30], ['Linhas', 'numero', 12], ['O que tem', 'texto', 90]], linhas: [
    ...ABAS.map((a, i) => [a.nome, abas[i].linhas.length, a.explica]),
    ['', '', ''],
    [APP, '', `Cópia dos dados de ${empresa}, tirada em ${data(hoje())}.`],
    ['Não vai na cópia', '', 'Fotos do diário, conversas com o assistente e os acessos da equipe. Continuam no sistema.'],
    ['Cuidado', '', 'Tem valores, nomes e telefones. Guarde em lugar seguro e mande só para quem pode ver.'],
  ] }
  return [inicio, ...abas]
}
