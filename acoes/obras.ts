'use server'
import { z } from 'zod'
import { centavos, dataISO, dataPassada, ErroUsuario, executar, id, marcado, numeroBR, texto, textoOpcional, type Estado } from '@/lib/acao'
import { calcular } from '@/lib/calculadora'
import { dias, lerNumero, plural } from '@/lib/formato'
import { chaveDoItem } from '@/lib/nota'
import { criarObraExemplo } from '@/lib/exemplo'
import { criarEtapasPadrao, registrarProgresso } from '@/lib/obra'
import { explicarVariacao, type Compra } from '@/lib/previsao'
import type { Consulta } from '@/lib/banco'

const existe = async (r: Promise<unknown[]>) => {
  if (!(await r).length) throw new ErroUsuario('Registro não encontrado. Atualize a página.')
}

// ---------- Obra ----------
const dadosObra = z.object({
  nome: texto('o nome da obra'),
  endereco: textoOpcional(200),
  tipo: z.enum(['residencial', 'comercial', 'industrial', 'reforma', 'infraestrutura'], 'Escolha o tipo.'),
  area_m2: z.string().default('').transform((s) => (s.trim() ? lerNumero(s) : null)).refine((n) => n === null || (n > 0 && n < 1e7), 'Confira a área.'),
  inicio: dataISO, fim_previsto: dataISO,
  orcamento: centavos('o orçamento'),
})
const prazoOk = (d: { inicio: string; fim_previsto: string }) => d.fim_previsto > d.inicio && dias(d.inicio, d.fim_previsto) < 7300
const PRAZO = 'A entrega precisa ser depois do início.'

export async function criarObra(_: Estado, fd: FormData) {
  return executar('obras', dadosObra.extend({ etapas_padrao: marcado }).refine(prazoOk, PRAZO), fd, async (q, d) => {
    const [o] = await q<{ id: string }>(
      `insert into obras (nome, endereco, tipo, area_m2, inicio, fim_previsto, orcamento_centavos) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [d.nome, d.endereco, d.tipo, d.area_m2, d.inicio, d.fim_previsto, d.orcamento])
    if (d.etapas_padrao) await criarEtapasPadrao(q, o.id, d.inicio, dias(d.inicio, d.fim_previsto))
    return { ir: `/app/obras/${o.id}` }
  })
}

export async function criarExemplo(_: Estado, fd: FormData) {
  return executar('obras', z.object({}), fd, async (q) => ({ ir: `/app/obras/${await criarObraExemplo(q)}` }))
}

export async function editarObra(_: Estado, fd: FormData) {
  const esquema = dadosObra.extend({ obra_id: id, situacao: z.enum(['andamento', 'pausada', 'concluida']), mover_etapas: marcado }).refine(prazoOk, PRAZO)
  return executar('obras', esquema, fd, async (q, d) => {
    const [antes] = await q<{ inicio: string; fim_previsto: string }>('select inicio, fim_previsto from obras where id = $1 for update', [d.obra_id])
    if (antes && d.mover_etapas && (antes.inicio !== d.inicio || antes.fim_previsto !== d.fim_previsto)) {
      // Estica ou encolhe cada etapa na mesma proporção do novo prazo.
      const movidas = await q<{ fora: boolean }>(`update etapas set inicio_previsto = $2::date + round((inicio_previsto - $3::date) * $4::numeric)::int,
                                 fim_previsto = $2::date + round((fim_previsto - $3::date) * $4::numeric)::int where obra_id = $1
                       returning inicio_previsto < '2000-01-01' or fim_previsto > '2100-12-31' as fora`,
        [d.obra_id, d.inicio, antes.inicio, dias(d.inicio, d.fim_previsto) / dias(antes.inicio, antes.fim_previsto)])
      if (movidas.some((e) => e.fora)) throw new ErroUsuario('Com esse prazo, alguma etapa cairia numa data impossível. Ajuste as etapas no cronograma ou desmarque a opção de mover.')
    }
    await existe(q(
      `update obras set nome=$2, endereco=$3, tipo=$4, area_m2=$5, inicio=$6, fim_previsto=$7, orcamento_centavos=$8, situacao=$9 where id=$1 returning id`,
      [d.obra_id, d.nome, d.endereco, d.tipo, d.area_m2, d.inicio, d.fim_previsto, d.orcamento, d.situacao]))
  })
}

export async function excluirObra(_: Estado, fd: FormData) {
  return executar('excluirObra', z.object({ obra_id: id, confirmacao: z.string() }), fd, async (q, d) => {
    const [o] = await q<{ nome: string }>('select nome from obras where id = $1', [d.obra_id])
    if (!o) throw new ErroUsuario('Obra não encontrada.')
    if (d.confirmacao.trim() !== o.nome) throw new ErroUsuario('O nome digitado não confere com o da obra.')
    await q('delete from obras where id = $1', [d.obra_id])
    return { ir: '/app' }
  })
}

// ---------- Cronograma ----------
const dadosEtapa = z.object({
  nome: texto('o nome da etapa'), peso: numeroBR('o peso', { positivo: true, max: 1000 }), inicio_previsto: dataISO, fim_previsto: dataISO,
})
const etapaOk = (d: { inicio_previsto: string; fim_previsto: string }) => d.fim_previsto >= d.inicio_previsto

export async function criarEtapa(_: Estado, fd: FormData) {
  return executar('obras', dadosEtapa.extend({ obra_id: id }).refine(etapaOk, 'O fim da etapa não pode ser antes do início.'), fd, async (q, d) => {
    await q(`insert into etapas (obra_id, nome, peso, inicio_previsto, fim_previsto, ordem)
             values ($1,$2,$3,$4,$5,(select coalesce(max(ordem),-1)+1 from etapas where obra_id = $1))`,
      [d.obra_id, d.nome, d.peso, d.inicio_previsto, d.fim_previsto])
    await registrarProgresso(q, d.obra_id, true)
    return { ok: 'Etapa adicionada.' }
  })
}

export async function editarEtapa(_: Estado, fd: FormData) {
  const esquema = dadosEtapa.extend({ etapa_id: id, progresso: numeroBR('o avanço', { max: 100 }) }).refine(etapaOk, 'O fim da etapa não pode ser antes do início.')
  return executar('obras', esquema, fd, async (q, d) => {
    const [antes] = await q<{ peso: number }>('select peso from etapas where id = $1 for update', [d.etapa_id])
    const [e] = await q<{ obra_id: string }>(
      'update etapas set nome=$2, peso=$3, inicio_previsto=$4, fim_previsto=$5, progresso=$6 where id=$1 returning obra_id',
      [d.etapa_id, d.nome, d.peso, d.inicio_previsto, d.fim_previsto, d.progresso])
    if (!e) throw new ErroUsuario('Etapa não encontrada.')
    await registrarProgresso(q, e.obra_id, antes.peso !== d.peso)
    return { ok: 'Etapa atualizada.' }
  })
}

export async function excluirEtapa(_: Estado, fd: FormData) {
  return executar('obras', z.object({ etapa_id: id }), fd, async (q, d) => {
    const [e] = await q<{ obra_id: string }>('delete from etapas where id = $1 returning obra_id', [d.etapa_id])
    if (!e) throw new ErroUsuario('Etapa não encontrada.')
    await registrarProgresso(q, e.obra_id, true)
    return { ok: 'Etapa excluída.' }
  })
}

// ---------- Materiais ----------
const etapaOpcional = z.union([z.literal(''), id]).default('').transform((v) => v || null)
const dadosMaterial = z.object({
  nome: texto('o nome do material'), unidade: texto('a unidade', 20), etapa_id: etapaOpcional,
  qtd_prevista: numeroBR('a quantidade prevista'), preco_previsto: centavos('o preço previsto'),
})

export async function criarMaterial(_: Estado, fd: FormData) {
  return executar('obras', dadosMaterial.extend({ obra_id: id }), fd, async (q, d) => {
    await q('insert into materiais (obra_id, etapa_id, nome, unidade, qtd_prevista, preco_previsto_centavos) values ($1,$2,$3,$4,$5,$6)',
      [d.obra_id, d.etapa_id, d.nome, d.unidade, d.qtd_prevista, d.preco_previsto])
    return { ok: `${d.nome} entrou na lista.` }
  })
}

export async function editarMaterial(_: Estado, fd: FormData) {
  return executar('obras', dadosMaterial.extend({ material_id: id }), fd, async (q, d) => {
    await existe(q('update materiais set nome=$2, unidade=$3, etapa_id=$4, qtd_prevista=$5, preco_previsto_centavos=$6 where id=$1 returning id',
      [d.material_id, d.nome, d.unidade, d.etapa_id, d.qtd_prevista, d.preco_previsto]))
  })
}

export async function excluirMaterial(_: Estado, fd: FormData) {
  return executar('obras', z.object({ material_id: id }), fd, async (q, d) => {
    const [m] = await q('select count(*) as n from movimentos where material_id = $1', [d.material_id])
    if (m.n) throw new ErroUsuario('Esse material já tem compra ou uso lançado. Exclua os lançamentos antes.')
    await existe(q('delete from materiais where id = $1 returning id', [d.material_id]))
    return { ok: 'Material excluído.' }
  })
}

async function obraDoMaterial(q: Consulta, materialId: string) {
  // "for update" serializa baixas simultâneas: o estoque não fica negativo.
  const [m] = await q<{ obra_id: string; nome: string; unidade: string }>('select obra_id, nome, unidade from materiais where id = $1 for update', [materialId])
  if (!m) throw new ErroUsuario('Material não encontrado.')
  const [s] = await q(`select coalesce(sum(case when tipo = 'compra' then quantidade else -quantidade end), 0) as estoque from movimentos where material_id = $1`, [materialId])
  return { ...m, estoque: s.estoque as number }
}

type DadosCompra = { quantidade: number; total: number; fornecedor: string; data: string; nota?: string; nota_itens?: string[] }
/** Grava a compra e devolve a mudança de preço em relação à compra paga anterior do mesmo material. */
async function registrarCompra(q: Consulta, materialId: string, m: { obra_id: string; unidade: string }, d: DadosCompra) {
  const [anterior] = await q<Compra>(
    `select data, quantidade, total_centavos, fornecedor from movimentos
      where material_id = $1 and tipo = 'compra' and total_centavos > 0 and data <= $2 order by data desc, criado_em desc, id limit 1`, [materialId, d.data])
  await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, fornecedor, data, nota, nota_itens) values ($1,$2,'compra',$3,$4,$5,$6,$7,$8)`,
    [m.obra_id, materialId, d.quantidade, d.total, d.fornecedor, d.data, d.nota ?? '', d.nota_itens ?? []])
  return explicarVariacao(m.unidade, { ...d, total_centavos: d.total }, anterior)
}

export async function lancarCompra(_: Estado, fd: FormData) {
  const esquema = z.object({
    material_id: id, quantidade: numeroBR('a quantidade', { min: 0.001 }), total: centavos('o valor total'),
    fornecedor: textoOpcional(), data: dataPassada,
  })
  return executar('financeiro', esquema, fd, async (q, d) => {
    const m = await obraDoMaterial(q, d.material_id)
    const preco = await registrarCompra(q, d.material_id, m, d)
    const ok = `Compra de ${m.nome} lançada.`, mudou = preco && `O preço ${preco.resumo}. ${preco.detalhe}`
    return preco && preco.pct > 0 ? { ok, alerta: mudou! } : { ok: mudou ? `${ok} ${mudou}` : ok }
  })
}

const semNulo = (max: number) => z.string().max(max).transform((s) => s.replaceAll('\0', ''))
const itemDaNota = z.object({
  material: z.union([id, z.literal('novo')], { error: 'Escolha o material de cada item, ou marque para não lançar.' }),
  descricao: semNulo(200), nome: semNulo(120), unidade: semNulo(20),
  quantidade: numeroBR('a quantidade de cada item', { min: 0.001 }), total: centavos('o valor de cada item'),
}).refine((i) => i.material !== 'novo' || (i.nome.trim() && i.unidade.trim()), 'Preencha o nome e a unidade do material novo.')

/** Lança a nota já conferida: tudo ou nada. */
export async function lancarNota(_: Estado, fd: FormData) {
  const esquema = z.object({
    obra_id: id, fornecedor: textoOpcional(), data: dataPassada, nota: textoOpcional(160), repetir: marcado,
    itens: z.string().max(400_000).transform((s, c) => { try { return JSON.parse(s) as unknown } catch { c.addIssue('Leia a nota de novo.'); return z.NEVER } })
      .pipe(z.array(itemDaNota).min(1, 'Marque pelo menos um item para lançar.').max(300, 'A nota tem itens demais.')),
  })
  return executar('financeiro', esquema, fd, async (q, d) => {
    // Trava a obra: dois toques em "Lançar" não gravam a mesma nota duas vezes.
    await existe(q('select id from obras where id = $1 for update', [d.obra_id]))
    if (d.nota && !d.repetir) {
      const [ja] = await q<{ data: string }>('select data from movimentos where obra_id = $1 and nota = $2 limit 1', [d.obra_id, d.nota])
      if (ja) throw new ErroUsuario('Essa nota já foi lançada nesta obra. Para lançar de novo, leia a nota outra vez e marque a confirmação.')
    }
    // Linhas do mesmo material viram uma compra só; senão uma seria comparada com a outra como se fosse aumento.
    const compras = new Map<string, { quantidade: number; total: number; nota_itens: string[] }>()
    for (const i of d.itens) {
      let material = i.material
      if (material === 'novo') {
        const nome = i.nome.trim(), unidade = i.unidade.trim()
        const [mesmo] = await q<{ id: string }>('select id from materiais where obra_id = $1 and lower(nome) = lower($2) and lower(unidade) = lower($3) order by criado_em limit 1', [d.obra_id, nome, unidade])
        material = (mesmo ?? (await q<{ id: string }>('insert into materiais (obra_id, nome, unidade) values ($1,$2,$3) returning id', [d.obra_id, nome, unidade]))[0]).id
      }
      const c = compras.get(material) ?? { quantidade: 0, total: 0, nota_itens: [] }
      c.quantidade = Math.round((c.quantidade + i.quantidade) * 1000) / 1000; c.total += i.total
      if (c.quantidade > 1e9 || c.total > 1e11) throw new ErroUsuario('A soma dos itens do mesmo material passou do limite. Confira as quantidades e os valores.')
      const chave = chaveDoItem(i.descricao)
      if (chave && !c.nota_itens.includes(chave)) c.nota_itens.push(chave)
      compras.set(material, c)
    }
    const aumentos: { texto: string; valor: number }[] = []
    for (const [material, c] of [...compras].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const m = await obraDoMaterial(q, material)
      if (m.obra_id !== d.obra_id) throw new ErroUsuario('Material não encontrado.')
      const preco = await registrarCompra(q, material, m, { ...c, fornecedor: d.fornecedor, data: d.data, nota: d.nota })
      if (preco && preco.pct > 0) aumentos.push({ texto: `${m.nome} ${preco.resumo}. ${preco.detalhe}`, valor: preco.diferenca_centavos })
    }
    aumentos.sort((a, b) => b.valor - a.valor)
    const mostrar = aumentos.slice(0, 5).map((a) => a.texto)
    if (aumentos.length > 5) mostrar.push(`E mais ${aumentos.length - 5} com aumento. Veja o Comparativo de preços em Materiais.`)
    return { ok: `Nota lançada: ${plural(compras.size, 'compra', 'compras')}.`, alerta: mostrar.join('\n') || undefined }
  })
}

export async function lancarUso(_: Estado, fd: FormData) {
  const esquema = z.object({
    material_id: id, tipo: z.enum(['consumo', 'perda']), quantidade: numeroBR('a quantidade', { min: 0.001 }), data: dataPassada,
  })
  return executar('campo', esquema, fd, async (q, d) => {
    const m = await obraDoMaterial(q, d.material_id)
    if (d.quantidade > m.estoque + 1e-9)
      throw new ErroUsuario(`Só há ${m.estoque.toLocaleString('pt-BR')} ${m.unidade} de ${m.nome} no estoque. Lance a compra antes.`)
    await q('insert into movimentos (obra_id, material_id, tipo, quantidade, data) values ($1,$2,$3,$4,$5)',
      [m.obra_id, d.material_id, d.tipo, d.quantidade, d.data])
    return { ok: d.tipo === 'consumo' ? 'Uso lançado.' : 'Perda lançada.' }
  })
}

export async function excluirMovimento(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ movimento_id: id }), fd, async (q, d) => {
    const [m] = await q('select material_id, tipo, quantidade from movimentos where id = $1', [d.movimento_id])
    if (!m) throw new ErroUsuario('Lançamento não encontrado.')
    const { estoque } = await obraDoMaterial(q, m.material_id)
    if (m.tipo === 'compra' && estoque - m.quantidade < -1e-9)
      throw new ErroUsuario('Parte dessa compra já foi usada. Exclua os usos antes.')
    await q('delete from movimentos where id = $1', [d.movimento_id])
    return { ok: 'Lançamento excluído.' }
  })
}

export async function adicionarCalculados(_: Estado, fd: FormData) {
  const esquema = z.object({ obra_id: id, servico: z.string().max(30), valores: z.string().max(500) })
  return executar('obras', esquema, fd, async (q, d) => {
    // Recalcula no servidor: a quantidade que vem do navegador não é confiável.
    let valores: Record<string, number>
    try { valores = z.record(z.string().max(30), z.number()).parse(JSON.parse(d.valores)) } catch { throw new ErroUsuario('Confira as medidas.') }
    const itens = calcular(d.servico, valores)
    if (!itens) throw new ErroUsuario('Confira as medidas.')
    for (const i of itens) {
      const mesmos = await q('update materiais set qtd_prevista = qtd_prevista + $4 where id = (select id from materiais where obra_id = $1 and etapa_id is null and lower(nome) = lower($2) and unidade = $3 limit 1) returning id',
        [d.obra_id, i.nome, i.unidade, i.quantidade])
      if (!mesmos.length) await q('insert into materiais (obra_id, nome, unidade, qtd_prevista) values ($1,$2,$3,$4)', [d.obra_id, i.nome, i.unidade, i.quantidade])
    }
    return { ok: 'Quantidades somadas à lista da obra. Em Materiais, informe a etapa e o preço de cada item.' }
  })
}

// ---------- Dinheiro ----------
export async function criarLancamento(_: Estado, fd: FormData) {
  const esquema = z.object({
    obra_id: id, tipo: z.enum(['aporte', 'gasto']),
    categoria: z.enum(['mao_de_obra', 'material', 'equipamento', 'servico', 'projeto', 'administracao', 'outros']).default('outros'),
    descricao: texto('a descrição', 200), valor: centavos('o valor', true), data: dataPassada,
  })
  return executar('financeiro', esquema, fd, async (q, d) => {
    await q('insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,$2,$3,$4,$5,$6)',
      [d.obra_id, d.tipo, d.tipo === 'aporte' ? 'aporte' : d.categoria, d.descricao, d.valor, d.data])
    return { ok: d.tipo === 'aporte' ? 'Entrada lançada.' : 'Gasto lançado.' }
  })
}

export async function excluirLancamento(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ lancamento_id: id }), fd, async (q, d) => {
    await existe(q('delete from lancamentos where id = $1 returning id', [d.lancamento_id]))
    return { ok: 'Lançamento excluído.' }
  })
}

// ---------- Diário ----------
export async function salvarDiario(_: Estado, fd: FormData) {
  const clima = z.enum(['sol', 'nublado', 'chuva'], 'Escolha o tempo.')
  const esquema = z.object({
    obra_id: id, data: dataPassada, clima_manha: clima, clima_tarde: clima, parado: marcado,
    equipe: numeroBR('o número de pessoas', { max: 5000 }).refine(Number.isInteger, 'Número de pessoas precisa ser inteiro.'),
    atividades: texto('o que foi feito', 4000), ocorrencias: textoOpcional(4000),
  })
  return executar('campo', esquema, fd, async (q, d) => {
    const [ja] = await q('select 1 from diarios where obra_id = $1 and data = $2', [d.obra_id, d.data])
    if (ja) throw new ErroUsuario('Já existe diário desse dia. Exclua o antigo ou escolha outra data.')
    await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, praticavel, equipe, atividades, ocorrencias) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [d.obra_id, d.data, d.clima_manha, d.clima_tarde, !d.parado, d.equipe, d.atividades, d.ocorrencias])
    return { ok: 'Diário salvo. Agora adicione as fotos no registro do dia.' }
  })
}

export async function excluirDiario(_: Estado, fd: FormData) {
  return executar('campo', z.object({ diario_id: id }), fd, async (q, d, u) => {
    // Quem é de campo só apaga o que escreveu; o diário é documento da obra.
    await existe(q('delete from diarios where id = $1 and ($2 or autor_id = $3) returning id', [d.diario_id, u.papel !== 'campo', u.id]))
    return { ok: 'Diário excluído.' }
  })
}
