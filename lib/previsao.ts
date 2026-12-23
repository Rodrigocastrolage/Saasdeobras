// Motor de previsão e economia. Funções puras: mesma entrada, mesma saída, sem banco e sem IA.
import { aComprar, dias, somarDias, dinheiro, dinheiroCurto, numero, quantidade, data as fmtData, plural } from '@/lib/formato'

export type Obra = {
  id: string; nome: string; endereco: string; tipo: string; area_m2: number | null
  inicio: string; fim_previsto: string; orcamento_centavos: number; situacao: 'andamento' | 'pausada' | 'concluida'
}
export type Etapa = { id: string; nome: string; ordem: number; peso: number; inicio_previsto: string; fim_previsto: string; progresso: number }
export type Compra = { data: string; quantidade: number; total_centavos: number; fornecedor: string }
export type Material = {
  id: string; nome: string; unidade: string; etapa_id: string | null; etapa: string | null
  qtd_prevista: number; preco_previsto_centavos: number
  comprado: number; consumido: number; perdido: number; consumido_30d: number
  /** há quantos dias esse material vem sendo usado, entre 5 e 30 */
  dias_de_uso: number
  gasto_centavos: number; compras_30d: number
  /** preço unitário (centavos) da compra mais recente e da mais barata, com o fornecedor */
  ultimo_preco: number | null; ultimo_fornecedor: string | null
  menor_preco: number | null; menor_fornecedor: string | null
  /** as duas compras pagas mais recentes, da mais nova para a mais antiga */
  compras: Compra[]
}
export type Entrada = {
  obra: Obra; etapas: Etapa[]; materiais: Material[]
  historico: Marco[]
  aportes_centavos: number; gastos_centavos: number // gastos lançados, sem as compras de material
  fixo_90d_centavos: number // mão de obra, equipamento e administração dos últimos 90 dias
  dias_parados_30d: number
  hoje: string
}

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export function progressoGeral(etapas: Pick<Etapa, 'peso' | 'progresso'>[]) {
  const total = etapas.reduce((s, e) => s + e.peso, 0)
  // O arredondamento evita 99,99999999% com tudo pronto.
  return total ? Math.round((etapas.reduce((s, e) => s + e.peso * e.progresso, 0) / total) * 1e6) / 1e6 : 0
}

/** Quanto deveria estar pronto na data, se cada etapa andasse em linha reta entre início e fim previstos. */
export function progressoPlanejado(obra: Pick<Obra, 'inicio' | 'fim_previsto'>, etapas: Etapa[], em: string) {
  const reta = (ini: string, fim: string) => limitar((dias(ini, em) + 1) / (dias(ini, fim) + 1), 0, 1) * 100
  if (!etapas.length) return reta(obra.inicio, obra.fim_previsto)
  return progressoGeral(etapas.map((e) => ({ peso: e.peso, progresso: reta(e.inicio_previsto, e.fim_previsto) })))
}

export type VariacaoPreco = { pct: number; antes: number; depois: number; diferenca_centavos: number }
/** Compara o preço por unidade, porque a quantidade muda de uma compra para outra. Diferença = quanto esta compra custou a mais (ou a menos) que ao preço anterior. */
export function compararCompras(atual?: Compra, anterior?: Compra): VariacaoPreco | null {
  if (!atual?.total_centavos || !anterior?.total_centavos) return null
  const antes = anterior.total_centavos / anterior.quantidade, depois = atual.total_centavos / atual.quantidade
  return { antes, depois, pct: (depois / antes - 1) * 100, diferenca_centavos: Math.round(atual.total_centavos - antes * atual.quantidade) + 0 }
}

/** A comparação em palavras; null quando o preço ficou praticamente igual (menos de 1%). */
export function explicarVariacao(unidade: string, atual?: Compra, anterior?: Compra) {
  const v = compararCompras(atual, anterior)
  if (!v || !atual || !anterior || Math.abs(v.pct) < 1) return null
  const subiu = v.pct > 0
  return {
    ...v,
    resumo: `${subiu ? 'subiu' : 'baixou'} ${numero(Math.round(Math.abs(v.pct) * 10) / 10)}%`,
    detalhe: `Foi de ${dinheiro(v.antes)} para ${dinheiro(v.depois)} por ${unidade}, comparando com a compra de ${fmtData(anterior.data)}${anterior.fornecedor && anterior.fornecedor !== atual.fornecedor ? ` (${anterior.fornecedor})` : ''}. `
      + `Nesta compra, são ${dinheiro(Math.abs(v.diferenca_centavos))} a ${subiu ? 'mais' : 'menos'}.`
      + (v.pct > 100 || v.pct < -50 ? ' A diferença é muito grande: confira se a quantidade e o valor foram digitados certo.'
        : subiu && atual.quantidade < anterior.quantidade / 2 ? ' A quantidade foi bem menor, e isso costuma encarecer.' : ''),
  }
}

export type AnaliseMaterial = Material & {
  estoque: number
  /** consumo real ÷ consumo esperado para o avanço da etapa; null sem etapa ou com pouco dado */
  fator: number | null
  /** comprou, a obra andou e ninguém deu baixa: o estoque mostrado não é confiável */
  uso_nao_lancado: boolean
  necessidade_total: number
  falta_usar: number
  falta_comprar: number
  preco: number
  custo_falta_centavos: number
  dias_de_estoque: number | null
  /** valor comprado que ainda não virou obra, e a parte dele que deve sobrar no fim */
  parado_centavos: number; sobra_centavos: number
}

/**
 * `etapa` = avanço da etapa em que o material é usado, ou null se ele não tem etapa.
 * O avanço geral da obra NÃO diz quanto de um material já foi usado (piso só entra no fim), então
 * sem etapa vale a quantidade prevista. E gastar menos que o previsto não reduz a compra: só gastar mais aumenta.
 */
export function analisarMaterial(m: Material, etapa: number | null, geral: number, pronta = false): AnaliseMaterial {
  const usado = m.consumido + m.perdido
  const p = pronta ? 1 : etapa === null ? null : etapa / 100
  const esperado = m.qtd_prevista * (p ?? 0)
  // Abaixo de 20% de avanço qualquer desvio é ruído, a não ser que já tenha passado do total previsto.
  const fator = p !== null && !pronta && esperado > 0 && usado > 0 && (p >= 0.2 || usado > m.qtd_prevista) ? usado / esperado : null
  const necessidade_total = p !== null && p >= 1 ? usado
    : p !== null && fator !== null && fator > 1 ? usado + m.qtd_prevista * (1 - p) * Math.min(fator, 1.6)
    : Math.max(m.qtd_prevista, usado)
  const estoque = Math.max(0, m.comprado - usado)
  const falta_usar = Math.max(0, necessidade_total - usado)
  const falta_comprar = Math.max(0, falta_usar - estoque)
  const preco = m.ultimo_preco || m.preco_previsto_centavos
  const porDia = m.consumido_30d / m.dias_de_uso

  const avanco = pronta ? 1 : (etapa ?? geral) / 100
  const uso_nao_lancado = usado === 0 && m.comprado > 0 && avanco >= 0.2
  // Sem baixa nenhuma, supõe o consumo previsto para o avanço; senão toda compra pareceria estoque e o custo final sairia baixo demais.
  const suposto = !uso_nao_lancado ? 0 : avanco >= 1 || !m.qtd_prevista ? m.comprado : Math.min(m.comprado, m.qtd_prevista * avanco)
  return {
    ...m, estoque, fator, uso_nao_lancado, necessidade_total, falta_usar, falta_comprar, preco,
    custo_falta_centavos: Math.round(falta_comprar * preco),
    dias_de_estoque: porDia > 0 && falta_usar > 0 ? Math.floor(estoque / porDia) : null,
    parado_centavos: Math.round((estoque - suposto) * preco),
    sobra_centavos: uso_nao_lancado || !m.qtd_prevista ? 0 : Math.round(Math.max(0, estoque - falta_usar) * preco),
  }
}

export const estoqueEmAlerta = (m: { dias_de_estoque: number | null; falta_comprar: number }) => m.dias_de_estoque !== null && m.dias_de_estoque <= 7 && m.falta_comprar > 0

export type Marco = { data: string; progresso: number; base: boolean }

/** Pontos percentuais por dia nas últimas ~4 semanas, e se a obra está parada. Só compara dias medidos com o mesmo cronograma. */
export function ritmoRecente(historico: Marco[], progresso: number, hoje: string) {
  const inicio = historico.findLastIndex((h) => h.base)
  let marcos = historico.slice(Math.max(0, inicio))
  if (!marcos.length) return { ritmo: null, parada: false }
  // Na primeira semana a pessoa está cadastrando o que já existia, não produzindo.
  const carga = marcos.findLastIndex((h) => dias(marcos[0].data, h.data) <= 7)
  marcos = marcos.slice(carga)
  if (dias(marcos[0].data, hoje) < 14) return { ritmo: null, parada: false }

  const parada = marcos.filter((h) => dias(h.data, hoje) >= 14).at(-1)!.progresso >= progresso - 0.01
  const alvo = marcos[0].data > somarDias(hoje, -30) ? marcos[0].data : somarDias(hoje, -30)
  const i = marcos.findLastIndex((h) => h.data <= alvo)
  const de = marcos[i], ate = marcos[i + 1] ?? { data: hoje, progresso }
  const vao = dias(de.data, ate.data)
  const antes = vao > 0 ? de.progresso + ((ate.progresso - de.progresso) * dias(de.data, alvo)) / vao : de.progresso
  return { ritmo: (progresso - antes) / dias(alvo, hoje), parada }
}

export type Dica = {
  /** identifica o assunto, para o mesmo aviso não ser enviado todo dia */
  chave: string
  nivel: 'urgente' | 'atencao' | 'oportunidade'
  titulo: string; detalhe: string
  /** ganho estimado; só existe quando dá para calcular com os dados lançados */
  economia_centavos?: number
}

export type Analise = {
  progresso: number; planejado: number
  /** pontos percentuais por dia */
  ritmo: number | null; ritmo_necessario: number | null
  parada: boolean
  fim_estimado: string | null; dias_restantes: number | null; atraso_dias: number | null
  confianca: 'baixa' | 'media' | 'boa'
  gasto_centavos: number; gasto_material_centavos: number; saldo_centavos: number
  estoque_centavos: number
  custo_final_centavos: number; desvio_centavos: number
  custo_material_falta_centavos: number
  materiais: AnaliseMaterial[]
  dicas: Dica[]
}

export function analisar(e: Entrada): Analise {
  const { obra, etapas, hoje } = e
  const progresso = progressoGeral(etapas)
  const planejado = progressoPlanejado(obra, etapas, hoje)
  const decorridos = Math.max(0, dias(obra.inicio, hoje))

  // ---- Prazo: usa o ritmo das últimas ~4 semanas; sem isso, a média desde o início.
  const pronta = progresso >= 100 || obra.situacao === 'concluida'
  const andando = obra.situacao === 'andamento' && !pronta
  const recente = ritmoRecente(e.historico, progresso, hoje)
  const media = decorridos > 0 && progresso > 0 ? progresso / decorridos : null
  const parada = andando && decorridos >= 14 && recente.parada
  const medido = !recente.parada && recente.ritmo !== null && recente.ritmo > 0
  const ritmo = medido ? recente.ritmo : media

  let fim_estimado: string | null
  if (!andando) fim_estimado = null
  else if (ritmo) {
    const faltam = Math.ceil((100 - progresso) / ritmo)
    fim_estimado = faltam > 3650 ? null : somarDias(hoje, faltam)
  } else {
    // Nada executado ainda: mantém a duração planejada, a partir de hoje se já passou do início.
    const inicio = obra.inicio > hoje ? obra.inicio : hoje
    fim_estimado = somarDias(inicio, dias(obra.inicio, obra.fim_previsto))
  }
  const dias_restantes = fim_estimado ? dias(hoje, fim_estimado) : null
  const atraso_dias = fim_estimado ? dias(obra.fim_previsto, fim_estimado) : null
  const ate_prazo = dias(hoje, obra.fim_previsto)
  const ritmo_necessario = progresso < 100 && ate_prazo > 0 ? (100 - progresso) / ate_prazo : null
  const confianca = progresso < 10 || decorridos < 21 ? 'baixa' : medido && progresso >= 30 ? 'boa' : 'media'

  // ---- Materiais
  const porEtapa = new Map(etapas.map((x) => [x.id, x.progresso]))
  const materiais = e.materiais.map((m) => analisarMaterial(m, (m.etapa_id === null ? null : porEtapa.get(m.etapa_id)) ?? null, progresso, pronta))
  const gasto_material_centavos = materiais.reduce((s, m) => s + m.gasto_centavos, 0)
  const estoque_centavos = materiais.reduce((s, m) => s + m.parado_centavos, 0)
  const sobra = materiais.reduce((s, m) => s + m.sobra_centavos, 0)
  const custo_material_falta_centavos = materiais.reduce((s, m) => s + m.custo_falta_centavos, 0)

  // ---- Custo final: o que já foi consumido, projetado pelo avanço físico. Estoque não conta como executado; a sobra provável entra inteira.
  const gasto_centavos = gasto_material_centavos + e.gastos_centavos
  const incorrido = Math.max(0, gasto_centavos - estoque_centavos)
  const custo_final_centavos = pronta ? gasto_centavos
    : progresso >= 10 && incorrido > 0 ? Math.max(gasto_centavos, Math.round(incorrido / (progresso / 100)) + sobra)
    : Math.max(obra.orcamento_centavos, gasto_centavos + custo_material_falta_centavos)

  const a = {
    progresso, planejado, ritmo, ritmo_necessario, parada, fim_estimado, dias_restantes, atraso_dias, confianca,
    gasto_centavos, gasto_material_centavos, saldo_centavos: e.aportes_centavos - gasto_centavos, estoque_centavos,
    custo_final_centavos, desvio_centavos: custo_final_centavos - obra.orcamento_centavos,
    custo_material_falta_centavos, materiais,
  } satisfies Omit<Analise, 'dicas'>
  return { ...a, dicas: pronta ? [] : gerarDicas(e, a) }
}

/** Etapa que já devia estar pronta. Não cita valor: vale para qualquer perfil. */
export function etapasAtrasadas(etapas: Etapa[], hoje: string): Dica | null {
  const l = etapas.filter((x) => x.progresso < 100 && x.fim_previsto < hoje).sort((a, b) => (a.fim_previsto < b.fim_previsto ? -1 : 1))
  if (!l.length) return null
  return {
    chave: `etapas:${l.map((x) => x.id).sort().join()}`, nivel: 'atencao',
    titulo: l.length === 1 ? `${l[0].nome} passou do prazo` : `${l.length} etapas passaram do prazo`,
    detalhe: `${l.slice(0, 4).map((x) => `${x.nome}: ${numero(Math.floor(x.progresso))}% pronta, era para ${fmtData(x.fim_previsto)}`).join('. ')}.${l.length > 4 ? ` E mais ${l.length - 4}.` : ''} Se já terminou, atualize o cronograma.`,
  }
}

function gerarDicas(e: Entrada, a: Omit<Analise, 'dicas'>): Dica[] {
  const d: Dica[] = []
  const pausada = e.obra.situacao === 'pausada'
  const comprar = (m: AnaliseMaterial) => aComprar(m.falta_comprar, m.unidade)
  const qtd = (n: number, m: Material) => quantidade(n, m.unidade)

  const aumentos: { d: Dica; valor: number }[] = []
  for (const m of a.materiais) {
    if (!pausada && estoqueEmAlerta(m))
      d.push({
        chave: `estoque:${m.id}`,
        nivel: 'urgente',
        titulo: m.estoque > 0 ? `${m.nome} acaba em ${plural(m.dias_de_estoque!, 'dia', 'dias')}` : `${m.nome} acabou`,
        detalhe: `Tem ${qtd(m.estoque, m)} no estoque e ainda faltam comprar ${comprar(m)}. Compra de última hora sai mais cara e para a equipe.`,
      })

    if (m.fator !== null && m.fator > 1.1) {
      const extra = Math.max(0, m.falta_usar - (m.falta_usar / Math.min(m.fator, 1.6))) * m.preco
      d.push({
        chave: `consumo:${m.id}`,
        nivel: 'atencao',
        titulo: `${m.nome} está gastando ${numero(Math.round((m.fator - 1) * 100))}% além do previsto`,
        detalhe: m.perdido > (m.consumido + m.perdido) * 0.05
          ? `Só em perda foram ${qtd(m.perdido, m)}. Confira armazenamento, corte e transporte dentro da obra.`
          : 'Confira traço, espessura e sobra no fim do dia. Pode ser também que a quantidade prevista esteja baixa.',
        economia_centavos: Math.round(extra) || undefined,
      })
    } else if (m.perdido > 0 && m.perdido > (m.consumido + m.perdido) * 0.08) {
      d.push({
        chave: `perda:${m.id}`,
        nivel: 'atencao', titulo: `Perda alta de ${m.nome}`,
        detalhe: `Foram ${qtd(m.perdido, m)} perdidos, cerca de ${dinheiroCurto(m.perdido * m.preco)}. Veja onde está quebrando ou estragando.`,
      })
    }

    const preco = explicarVariacao(m.unidade, ...m.compras)
    // 5% separa aumento de arredondamento e frete. Depois de 60 dias sem comprar, o aviso já não ajuda.
    if (preco && preco.pct >= 5 && dias(m.compras[0].data, e.hoje) <= 60)
      aumentos.push({ valor: preco.diferenca_centavos, d: {
        chave: `preco:${m.id}:${m.compras[0].data}`,
        nivel: 'atencao', titulo: `${m.nome} ${preco.resumo} na última compra`,
        detalhe: `${preco.detalhe}${m.falta_comprar > 0 ? ` Ainda faltam ${comprar(m)}: peça outra cotação antes de fechar.` : ''}`,
      } })

    if (m.ultimo_preco && m.menor_preco && m.falta_comprar > 0 && m.ultimo_preco > m.menor_preco * 1.05)
      d.push({
        chave: `menor:${m.id}`,
        nivel: 'oportunidade',
        titulo: `Você já pagou menos em ${m.nome}`,
        detalhe: `A última compra saiu a ${dinheiro(m.ultimo_preco)} por ${m.unidade}. ${m.menor_fornecedor || 'Outro fornecedor'} já fez a ${dinheiro(m.menor_preco)}. Use esse preço para negociar o que falta (${comprar(m)}).`,
        economia_centavos: Math.round((m.ultimo_preco - m.menor_preco) * m.falta_comprar),
      })

    if (m.sobra_centavos > 20_000 && m.estoque > m.falta_usar * 1.1)
      d.push({
        chave: `sobra:${m.id}`,
        nivel: 'oportunidade',
        titulo: `Sobrando ${m.nome}`,
        detalhe: `Tem ${qtd(m.estoque, m)} em estoque e a obra só deve usar mais ${aComprar(m.falta_usar, m.unidade)}. Não compre mais; devolva, venda ou leve a sobra para outra obra.`,
        economia_centavos: m.sobra_centavos,
      })

    if (m.compras_30d >= 4 && m.falta_comprar > 0)
      d.push({
        chave: `juntar:${m.id}`,
        nivel: 'oportunidade', titulo: `Junte as compras de ${m.nome}`,
        detalhe: `Foram ${m.compras_30d} compras em 30 dias. Um pedido maior com entrega programada corta frete e dá força para pedir desconto.`,
      })
  }

  // Maior aumento em reais primeiro. É dinheiro já gasto, por isso não vai em economia_centavos.
  d.push(...aumentos.sort((x, y) => y.valor - x.valor).map((x) => x.d))

  const semBaixa = a.materiais.filter((m) => m.uso_nao_lancado).map((m) => m.nome)
  if (semBaixa.length)
    d.push({
      chave: 'sem-baixa',
      nivel: 'atencao', titulo: 'Falta lançar o uso de material',
      detalhe: `${semBaixa.slice(0, 4).join(', ')}${semBaixa.length > 4 ? ` e mais ${semBaixa.length - 4}` : ''}: tem compra e nenhuma baixa. Por enquanto o custo final supõe o consumo previsto; lance o uso em Materiais para ver o estoque e o desperdício de verdade.`,
    })

  if (a.parada)
    d.push({ chave: 'parada', nivel: 'urgente', titulo: 'O avanço da obra não muda há semanas', detalhe: 'Se a obra andou, atualize o cronograma. Se parou mesmo, a data de entrega está otimista.' })

  const etapa = pausada ? null : etapasAtrasadas(e.etapas, e.hoje)
  if (etapa) d.push(etapa)

  if (a.atraso_dias !== null && a.atraso_dias > 7 && a.progresso > 0) {
    const porDia = e.fixo_90d_centavos / Math.max(30, Math.min(90, dias(e.obra.inicio, e.hoje)))
    d.push({
      chave: 'prazo',
      nivel: a.atraso_dias > 30 ? 'urgente' : 'atencao',
      titulo: `No ritmo atual, a obra atrasa ${plural(a.atraso_dias, 'dia', 'dias')}`,
      detalhe: (a.ritmo_necessario && a.ritmo
        ? `Para entregar em ${fmtData(e.obra.fim_previsto)}, o avanço precisa ir de ${numero(a.ritmo * 7)}% para ${numero(a.ritmo_necessario * 7)}% por semana. `
        : '') + (porDia > 0 ? `Cada dia a mais custa perto de ${dinheiroCurto(porDia)} em mão de obra, equipamento e administração.` : 'Veja quais etapas podem andar em paralelo.'),
      economia_centavos: porDia > 0 ? Math.round(porDia * a.atraso_dias) : undefined,
    })
  }

  if (a.progresso >= 10 && a.desvio_centavos > e.obra.orcamento_centavos * 0.05 && e.obra.orcamento_centavos > 0)
    d.push({
      chave: 'orcamento',
      nivel: a.desvio_centavos > e.obra.orcamento_centavos * 0.15 ? 'urgente' : 'atencao',
      titulo: 'A obra caminha para passar do orçamento',
      detalhe: `Deve passar ${dinheiroCurto(a.desvio_centavos)}. Com ${numero(Math.round(a.progresso))}% pronto, já foram ${dinheiroCurto(a.gasto_centavos)}. Reveja as etapas que faltam antes de fechar novos contratos.`,
    })

  if (e.aportes_centavos > 0 && a.saldo_centavos < 0)
    d.push({ chave: 'caixa', nivel: 'urgente', titulo: 'O caixa da obra está negativo', detalhe: `Saiu ${dinheiroCurto(-a.saldo_centavos)} a mais do que entrou. Combine o próximo aporte antes de comprar.` })

  if (e.dias_parados_30d >= 4)
    d.push({ chave: 'chuva', nivel: 'atencao', titulo: `${e.dias_parados_30d} dias sem condição de trabalho no último mês`, detalhe: 'Adiante serviços internos nos dias de chuva e guarde o diário: ele justifica prazo com o cliente.' })

  // Curva ABC: poucos itens concentram quase todo o dinheiro que falta gastar.
  const falta = a.materiais.filter((m) => m.custo_falta_centavos > 0).sort((x, y) => y.custo_falta_centavos - x.custo_falta_centavos)
  if (falta.length >= 4) {
    const top: AnaliseMaterial[] = []
    let soma = 0
    for (const m of falta) {
      if (soma >= a.custo_material_falta_centavos * 0.7) break
      top.push(m); soma += m.custo_falta_centavos
    }
    if (top.length <= falta.length / 2)
      d.push({
        chave: 'abc',
        nivel: 'oportunidade', titulo: 'Concentre a negociação em poucos itens',
        detalhe: `${top.map((m) => m.nome).join(', ')} ${top.length > 1 ? 'são' : 'é'} ${Math.round((soma / a.custo_material_falta_centavos) * 100)}% do que falta comprar (${dinheiroCurto(soma)}). Peça três cotações e feche em lote.`,
      })
  }

  const ordem = { urgente: 0, atencao: 1, oportunidade: 2 }
  return d.sort((x, y) => ordem[x.nivel] - ordem[y.nivel] || (y.economia_centavos ?? 0) - (x.economia_centavos ?? 0))
}
