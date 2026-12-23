import type { Consulta } from '@/lib/banco'
import { hoje, somarDias } from '@/lib/formato'
import { criarEtapasPadrao, registrarProgresso } from '@/lib/obra'

/** Obra fictícia, com quatro meses de história, para a pessoa ver o sistema funcionando antes de digitar a dela. */
export async function criarObraExemplo(q: Consulta) {
  const h = hoje()
  const d = (atras: number) => somarDias(h, -atras)
  const inicio = d(120)
  const [{ id }] = await q<{ id: string }>(
    `insert into obras (nome, endereco, tipo, area_m2, inicio, fim_previsto, orcamento_centavos)
     values ('Exemplo: Casa térrea 140 m²', 'Rua das Palmeiras, 210', 'residencial', 140, $1, $2, 38000000) returning id`,
    [inicio, somarDias(inicio, 240)])
  await criarEtapasPadrao(q, id, inicio, 240)
  const avanco = [100, 100, 85, 40, 0, 10, 0, 0, 0]
  for (const [i, p] of avanco.entries()) await q('update etapas set progresso = $3 where obra_id = $1 and ordem = $2', [id, i, p])
  for (const [atras, p] of [[110, 2], [95, 7], [80, 13], [65, 19], [50, 24.5], [35, 29.5], [21, 34], [9, 37.2]])
    await q('insert into progresso_diario (obra_id, data, progresso) values ($1,$2,$3)', [id, d(atras), p])
  await registrarProgresso(q, id)

  const etapas = await q<{ id: string; ordem: number }>('select id, ordem from etapas where obra_id = $1', [id])
  const etapa = (n: number) => etapas.find((e) => e.ordem === n)!.id
  // [nome, unidade, etapa, previsto, preço previsto, compras [dias atrás, qtd, preço unit., fornecedor], usos [dias atrás, qtd, tipo?]]
  type Compra = [number, number, number, string]
  type Uso = [number, number, 'perda'?]
  const itens: [string, string, number, number, number, Compra[], Uso[]][] = [
    ['Cimento 50 kg', 'saco', 2, 320, 3800, [[100, 120, 3690, 'Depósito São José'], [48, 110, 3890, 'Casa do Construtor'], [22, 90, 4250, 'Casa do Construtor']], [[80, 95], [45, 98], [20, 62], [6, 40], [30, 9, 'perda']]],
    ['Areia média', 'm³', 2, 42, 14000, [[102, 20, 13500, 'Areal do Vale'], [40, 18, 14200, 'Areal do Vale']], [[85, 14], [40, 11], [12, 7]]],
    ['Brita 1', 'm³', 2, 30, 15500, [[102, 28, 15000, 'Areal do Vale']], [[85, 15], [40, 10]]],
    ['Aço CA-50 10 mm', 'barra', 2, 260, 6200, [[96, 140, 5950, 'Aço Forte'], [44, 120, 6100, 'Aço Forte']], [[78, 128], [36, 92]]],
    ['Bloco 14×19×39', 'un', 3, 3400, 420, [[30, 900, 410, 'Blocos Real'], [22, 300, 450, 'Casa do Construtor'], [13, 250, 465, 'Casa do Construtor'], [9, 250, 465, 'Casa do Construtor']], [[24, 610], [10, 790], [4, 160], [8, 70, 'perda']]],
    ['Telha cerâmica', 'un', 4, 2600, 290, [], []],
    ['Cabo flexível 2,5 mm²', 'rolo', 5, 14, 23000, [[18, 3, 22500, 'Elétrica Central']], [[10, 1]]],
    ['Tubo PVC 100 mm', 'barra', 5, 22, 8900, [[60, 10, 8700, 'Casa do Construtor']], [[50, 3]]],
    ['Argamassa colante 20 kg', 'saco', 7, 78, 2400, [], []],
    ['Porcelanato 60×60', 'm²', 7, 155, 7900, [], []],
    ['Tinta acrílica 18 L', 'lata', 8, 11, 38900, [], []],
  ]
  for (const [nome, un, et, prev, preco, compras, usos] of itens) {
    const [m] = await q<{ id: string }>(
      `insert into materiais (obra_id, etapa_id, nome, unidade, qtd_prevista, preco_previsto_centavos) values ($1,$2,$3,$4,$5,$6) returning id`,
      [id, etapa(et), nome, un, prev, preco])
    for (const [atras, qtd, unit, forn] of compras)
      await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, fornecedor, data) values ($1,$2,'compra',$3,$4,$5,$6)`,
        [id, m.id, qtd, qtd * unit, forn, d(atras)])
    for (const [atras, qtd, tipo] of usos)
      await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, data) values ($1,$2,$3,$4,$5)`, [id, m.id, tipo ?? 'consumo', qtd, d(atras)])
  }

  const lanc: [string, string, string, number, number][] = [
    ['aporte', 'aporte', 'Entrada do cliente', 9000000, 118], ['aporte', 'aporte', '2ª parcela do cliente', 8000000, 60],
    ['gasto', 'projeto', 'Projetos, ART e alvará', 1150000, 115], ['gasto', 'servico', 'Terraplenagem', 620000, 108],
    ['gasto', 'mao_de_obra', 'Folha da equipe, mês 1', 1780000, 90], ['gasto', 'mao_de_obra', 'Folha da equipe, mês 2', 1920000, 60],
    ['gasto', 'mao_de_obra', 'Folha da equipe, mês 3', 1960000, 30], ['gasto', 'mao_de_obra', 'Folha da equipe, mês 4', 1980000, 1],
    ['gasto', 'equipamento', 'Aluguel de betoneira e andaime', 340000, 75], ['gasto', 'equipamento', 'Aluguel de andaime', 260000, 25],
    ['gasto', 'administracao', 'Água, luz e container', 145000, 40],
  ]
  for (const [tipo, cat, desc, valor, atras] of lanc)
    await q('insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,$2,$3,$4,$5,$6)', [id, tipo, cat, desc, valor, d(atras)])

  const contas: [string, string, string, string, number, number][] = [
    ['receber', 'aporte', '3ª parcela do cliente', '', 8000000, 12], ['pagar', 'equipamento', 'Aluguel de andaime', 'Loca Fácil', 260000, 2], ['pagar', 'servico', 'Caçamba de entulho', '', 48000, 9],
  ]
  for (const [tipo, cat, desc, pessoa, valor, daqui] of contas)
    await q('insert into contas (obra_id, tipo, categoria, descricao, pessoa, valor_centavos, vencimento, grupo) values ($1,$2,$3,$4,$5,$6,$7,gen_random_uuid())', [id, tipo, cat, desc, pessoa, valor, somarDias(h, daqui)])
  // Quem vem por empreita ou diária avulsa; a folha fixa está em Dinheiro.
  for (const [nome, funcao, diaria, dias] of [['Antônio', 'Pedreiro', 23000, [1, 2, 6]], ['Marcos', 'Ajudante', 14000, [1, 6]]] as [string, string, number, number[]][]) {
    const [t] = await q<{ id: string }>('insert into trabalhadores (obra_id, nome, funcao, diaria_centavos) values ($1,$2,$3,$4) returning id', [id, nome, funcao, diaria])
    for (const atras of dias) await q('insert into presencas (obra_id, trabalhador_id, data, dias, diaria_centavos) values ($1,$2,$3,1,$4)', [id, t.id, d(atras), diaria])
  }
  const [vale] = await q<{ id: string }>(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'gasto','mao_de_obra','Vale de Antônio',15000,$2) returning id`, [id, d(3)])
  await q(`insert into vales (obra_id, trabalhador_id, valor_centavos, data, lancamento_id) select obra_id, id, 15000, $2, $3 from trabalhadores where obra_id = $1 and nome = 'Antônio'`, [id, d(3), vale.id])
  await q(`insert into empreitas (obra_id, nome, servico, valor_centavos) values ($1,'Gesso Lima','Forro de gesso, 120 m²',960000)`, [id])

  // [nome, quantidade, onde, com quem] e, se alugada, [locadora, centavos, período, retirada há, devolver em]
  const ferramentas: [string, number, string, string, [string, number, string, number, number]?][] = [
    ['Andaime tubular', 20, 'Fachada', 'Antônio', ['Loca Fácil', 260000, 'mes', 25, 5]], ['Betoneira 400 L', 1, 'Pátio', 'Marcos', ['Loca Fácil', 9000, 'dia', 6, 1]],
    ['Furadeira de impacto', 1, 'Almoxarifado', 'Antônio'], ['Nível a laser', 1, 'Escritório', ''],
  ]
  for (const [nome, n, onde, quem, aluguel] of ferramentas) {
    const [e] = await q<{ id: string }>(`insert into equipamentos (obra_id, nome, quantidade, onde, responsavel, alugado, locadora, valor_centavos, periodo, inicio, devolver_em) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [id, nome, n, onde, quem, !!aluguel, aluguel?.[0] ?? '', aluguel?.[1] ?? null, aluguel?.[2] ?? null, aluguel ? d(aluguel[3]) : null, aluguel ? somarDias(h, aluguel[4]) : null])
    await q('insert into equipamento_locais (equipamento_id, obra_id, onde, responsavel) values ($1,$2,$3,$4)', [e.id, id, onde, quem])
  }

  const diario: [number, string, string, boolean, number, string, string][] = [
    [1, 'sol', 'sol', true, 8, 'Alvenaria dos quartos até a 9ª fiada. Eletroduto passado na suíte.', ''],
    [2, 'nublado', 'chuva', true, 8, 'Alvenaria da sala. À tarde, só serviço interno.', 'Chuva a partir das 14h.'],
    [3, 'chuva', 'chuva', false, 3, 'Sem condição de trabalho externo. Limpeza e organização do estoque.', 'Dia impraticável.'],
    [6, 'sol', 'sol', true, 9, 'Desforma da laje da varanda e cura.', ''],
    [8, 'sol', 'nublado', true, 8, 'Assentamento de bloco na área de serviço.', 'Quebra de 70 blocos na descarga do caminhão.'],
  ]
  for (const [atras, manha, tarde, prat, equipe, ativ, ocor] of diario)
    await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, praticavel, equipe, atividades, ocorrencias) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, d(atras), manha, tarde, prat, equipe, ativ, ocor])
  return id
}
