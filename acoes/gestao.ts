'use server'
import { z } from 'zod'
import { centavos, dataISO, dataOpcional, dataPassada, ErroUsuario, executar, id, marcado, numeroBR, texto, textoOpcional, type Estado } from '@/lib/acao'
import { MAX_CONTAS } from '@/lib/avisos'
import type { Consulta } from '@/lib/banco'
import { conferirTeto, criarBoleto, existe, obraDoMaterial, registrarCompra } from '@/lib/compras'
import { INTERVALOS, vencimentos } from '@/lib/contas'
import { CONTA_NOVA, contaNova } from '@/lib/conta-nova'
import { MAX_PROPOSTAS } from '@/lib/cotacao'
import { abertosPorPessoa } from '@/lib/equipe-obra'
import { data as fmtData, dinheiro, lerNumero, numero, plural } from '@/lib/formato'
import { ratear } from '@/lib/nota'

const CATEGORIAS = z.enum(['mao_de_obra', 'material', 'equipamento', 'servico', 'projeto', 'administracao', 'outros']).default('outros')
const lancar = async (q: Consulta, l: { obra: string; tipo: 'aporte' | 'gasto'; categoria: string; descricao: string; valor: number; data: string; empreita?: string }) =>
  (await q<{ id: string }>('insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data, empreita_id) values ($1,$2,$3,$4,$5,$6,$7) returning id',
    [l.obra, l.tipo, l.categoria, l.descricao.slice(0, 200), l.valor, l.data, l.empreita ?? null]))[0].id

// ---------- Contas a pagar e a receber ----------
export async function criarConta(_: Estado, fd: FormData) {
  const esquema = z.object({
    obra_id: id, tipo: z.enum(['pagar', 'receber']), categoria: CATEGORIAS, descricao: texto('a descrição', 160), pessoa: textoOpcional(),
    valor: centavos('o valor', true), vencimento: dataISO, ja_lancado: marcado,
    parcelas: numeroBR('as parcelas', { min: 1, max: 60 }).refine(Number.isInteger, 'O número de parcelas precisa ser inteiro.'),
    intervalo: z.enum(Object.keys(INTERVALOS) as [keyof typeof INTERVALOS]),
  })
  return executar('financeiro', esquema, fd, async (q, d) => {
    if (d.ja_lancado && d.tipo === 'receber') throw new ErroUsuario('“Já lancei essa compra” só vale para conta a pagar.')
    const datas = vencimentos(d.vencimento, d.parcelas, d.intervalo)
    if (datas.at(-1)! > '2100-12-31') throw new ErroUsuario('Confira a data.')
    await conferirTeto(q, 'contas', d.obra_id, MAX_CONTAS, d.parcelas)
    await q(`insert into contas (obra_id, tipo, categoria, descricao, pessoa, valor_centavos, ja_lancado, grupo, parcelas, parcela, vencimento)
             select $1,$2,$3,$4,$5,$6,$7,g.id,$8,v.n,v.data from (select gen_random_uuid() as id) g, unnest($9::date[]) with ordinality as v(data, n)`,
      [d.obra_id, d.tipo, d.tipo === 'receber' ? 'aporte' : d.categoria, d.descricao, d.pessoa, d.valor, d.ja_lancado, d.parcelas, datas])
    return { ok: d.parcelas > 1 ? `${d.parcelas} parcelas de ${dinheiro(d.valor)} lançadas, a última em ${fmtData(datas.at(-1)!)}.` : 'Conta lançada.' }
  })
}

const contaAberta = async (q: Consulta, contaId: string, aberta: boolean) => {
  const [c] = await q('select * from contas where id = $1 for update', [contaId])
  if (!c) throw new ErroUsuario('Conta não encontrada. Atualize a página.')
  if ((c.pago_em === null) !== aberta) throw new ErroUsuario(aberta ? 'Essa conta já foi quitada.' : 'Essa conta já está em aberto.')
  return c
}

export async function quitarConta(_: Estado, fd: FormData) {
  const esquema = z.object({ conta_id: id, data: dataPassada, valor: z.string().optional().transform((s) => (s === undefined ? null : Math.round(lerNumero(s) * 100))).refine((n) => n === null || (n > 0 && n <= 1e11), 'Confira o valor.') })
  return executar('financeiro', esquema, fd, async (q, d) => {
    const c = await contaAberta(q, d.conta_id, true)
    // Boleto de compra já lançada só muda de situação: o gasto já existe como compra de material.
    const lancamento = c.ja_lancado ? null : await lancar(q, {
      obra: c.obra_id, tipo: c.tipo === 'pagar' ? 'gasto' : 'aporte', categoria: c.categoria, valor: d.valor ?? c.valor_centavos, data: d.data,
      descricao: [c.descricao, c.parcelas > 1 && `(${c.parcela}/${c.parcelas})`, c.pessoa && `- ${c.pessoa}`].filter(Boolean).join(' '),
    })
    await q('update contas set pago_em = $2, lancamento_id = $3 where id = $1', [c.id, d.data, lancamento])
    return { ok: c.tipo === 'pagar' ? (c.ja_lancado ? 'Boleto pago. O gasto já estava lançado como compra.' : 'Conta paga e lançada em Dinheiro.') : 'Recebimento lançado em Dinheiro.' }
  })
}

export async function reabrirConta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ conta_id: id }), fd, async (q, d) => {
    const c = await contaAberta(q, d.conta_id, false)
    await q('update contas set pago_em = null, lancamento_id = null where id = $1', [c.id])
    if (c.lancamento_id) await q('delete from lancamentos where id = $1', [c.lancamento_id])
    return { ok: 'A conta voltou a ficar em aberto.' }
  })
}

export async function excluirConta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ conta_id: id, seguintes: z.enum(['sim', 'nao']) }), fd, async (q, d) => {
    const c = await contaAberta(q, d.conta_id, true)
    const l = await q('delete from contas where obra_id = $1 and pago_em is null and (id = $2 or ($3 and grupo = $4 and parcela > $5)) returning id', [c.obra_id, c.id, d.seguintes === 'sim', c.grupo, c.parcela])
    return { ok: `${plural(l.length, 'conta excluída', 'contas excluídas')}.` }
  }, { apaga: true })
}

// ---------- Mão de obra ----------
const dadosTrabalhador = { nome: texto('o nome'), funcao: textoOpcional(60), diaria: centavos('a diária'), telefone: textoOpcional(20).refine((t) => /^[\d\s()+-]*$/.test(t), 'Confira o telefone: use só números.') }
const DIARIA_MAX = 100_000_00

export async function criarTrabalhador(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ obra_id: id, ...dadosTrabalhador }).refine((d) => d.diaria <= DIARIA_MAX, 'Confira a diária.'), fd, async (q, d) => {
    await conferirTeto(q, 'trabalhadores', d.obra_id, 300)
    await q('insert into trabalhadores (obra_id, nome, funcao, diaria_centavos, telefone) values ($1,$2,$3,$4,$5)', [d.obra_id, d.nome, d.funcao, d.diaria, d.telefone])
    return { ok: `${d.nome} entrou na equipe da obra.` }
  })
}

export async function editarTrabalhador(_: Estado, fd: FormData) {
  const esquema = z.object({ trabalhador_id: id, ...dadosTrabalhador, ativo: marcado, corrigir: marcado }).refine((d) => d.diaria <= DIARIA_MAX, 'Confira a diária.')
  return executar('financeiro', esquema, fd, async (q, d) => {
    await existe(q('update trabalhadores set nome=$2, funcao=$3, diaria_centavos=$4, ativo=$5, telefone=$6 where id=$1 returning id', [d.trabalhador_id, d.nome, d.funcao, d.diaria, d.ativo, d.ativo ? d.telefone : '']))
    if (d.corrigir) await q('update presencas set diaria_centavos = $2 where trabalhador_id = $1 and lancamento_id is null', [d.trabalhador_id, d.diaria])
  })
}

export async function excluirTrabalhador(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ trabalhador_id: id }), fd, async (q, d) => {
    await existe(q('select id from trabalhadores where id = $1 for update', [d.trabalhador_id]))
    const [p] = await q('select 1 from presencas where trabalhador_id = $1 union all select 1 from vales where trabalhador_id = $1 limit 1', [d.trabalhador_id])
    if (p) throw new ErroUsuario('Essa pessoa já tem presença ou vale lançado. Desmarque “Trabalha nesta obra” para ela sair da lista.')
    await q('delete from trabalhadores where id = $1', [d.trabalhador_id])
    return { ok: 'Pessoa excluída.' }
  }, { apaga: true })
}

/** Campos t_<id da pessoa>: '' (faltou), '0.5' ou '1'. Quem é de campo marca, mas não vê a diária. */
export async function marcarPresenca(_: Estado, fd: FormData) {
  return executar('campo', z.object({ obra_id: id, data: dataPassada }).catchall(z.string().max(100)), fd, async (q, d) => {
    const pessoas = await q<{ id: string; nome: string; diaria_centavos: number }>('select id, nome, diaria_centavos from trabalhadores where obra_id = $1 order by id for update', [d.obra_id])
    if (await contaNova(q)) {
      const [{ n }] = await q('select count(*) as n from presencas')
      if (n + pessoas.length > CONTA_NOVA.presencas) throw new ErroUsuario(`Conta nova guarda até ${numero(CONTA_NOVA.presencas)} presenças. Exclua uma obra que não usa mais.`)
    }
    const antes = await q<{ trabalhador_id: string; dias: number; lancamento_id: string | null }>('select trabalhador_id, dias, lancamento_id from presencas where obra_id = $1 and data = $2', [d.obra_id, d.data])
    let presentes = 0
    for (const p of pessoas) {
      const v = (d as Record<string, string>)[`t_${p.id}`]
      if (v === undefined) continue
      if (!['', '0.5', '1'].includes(v)) throw new ErroUsuario('Marque a presença de novo.')
      const era = antes.find((a) => a.trabalhador_id === p.id)
      if (v) presentes++
      if ((era?.dias ?? 0) === Number(v)) continue
      if (era?.lancamento_id) throw new ErroUsuario(`O dia de ${p.nome} já foi pago. Para mudar, exclua o pagamento em Dinheiro.`)
      if (!v) await q('delete from presencas where trabalhador_id = $1 and data = $2', [p.id, d.data])
      else await q(`insert into presencas (obra_id, trabalhador_id, data, dias, diaria_centavos) values ($1,$2,$3,$4,$5) on conflict (trabalhador_id, data) do update set dias = excluded.dias`,
        [d.obra_id, p.id, d.data, v, p.diaria_centavos])
    }
    return { ok: `Presença de ${fmtData(d.data)} salva: ${plural(presentes, 'pessoa', 'pessoas')}.` }
  })
}

export async function pagarDiarias(_: Estado, fd: FormData) {
  const esquema = z.object({ obra_id: id, trabalhador_id: z.union([id, z.literal('todos')]), ate: dataPassada, data: dataPassada })
  return executar('financeiro', esquema, fd, async (q, d) => {
    // Trava as pessoas: dois toques em "Pagar" não pagam duas vezes.
    const pessoas = await q<{ id: string; nome: string }>(`select id, nome from trabalhadores where obra_id = $1 and ($2 = 'todos' or id::text = $2) order by id for update`, [d.obra_id, d.trabalhador_id])
    let total = 0, n = 0, descontado = 0
    const esperam: string[] = []
    for (const p of pessoas) {
      const [s] = await q(`select coalesce(sum(round(dias * diaria_centavos)), 0)::bigint as total, coalesce(sum(dias), 0) as dias, min(data) as de, max(data) as ate
                             from presencas where trabalhador_id = $1 and lancamento_id is null and data <= $2`, [p.id, d.ate])
      if (!s.total) continue
      // Travados: um vale excluído neste instante não pode ser descontado.
      const vales = await q<{ id: string; valor_centavos: number; lancamento_id: string }>('select id, valor_centavos, lancamento_id from vales where trabalhador_id = $1 and acerto_id is null order by data, criado_em, id for update', [p.id])
      const desconto = vales.reduce((v, x) => v + x.valor_centavos, 0), liquido = s.total - desconto
      if (liquido < 0) { esperam.push(p.nome); continue }
      // O vale já saiu do caixa: só a diferença é gasto novo. Sem diferença, o último vale é quem quita os dias.
      const l = liquido === 0 ? vales.at(-1)!.lancamento_id : await lancar(q, { obra: d.obra_id, tipo: 'gasto', categoria: 'mao_de_obra', valor: liquido, data: d.data,
        descricao: `Diárias de ${p.nome}, ${s.de === s.ate ? fmtData(s.de) : `${fmtData(s.de)} a ${fmtData(s.ate)}`} (${plural(s.dias, 'dia', 'dias')}${desconto ? `, menos ${dinheiro(desconto)} de vale` : ''})` })
      await q('update presencas set lancamento_id = $2 where trabalhador_id = $1 and lancamento_id is null and data <= $3', [p.id, l, d.ate])
      await q('update vales set acerto_id = $2, acertado_em = $3 where id = any($1::uuid[])', [vales.map((v) => v.id), l, d.data])
      total += liquido; descontado += desconto; n++
    }
    const maior = esperam.length ? `O vale é maior que as diárias até essa data: ${esperam.slice(0, 5).join(', ')}${esperam.length > 5 ? ` e mais ${esperam.length - 5}` : ''}. Fica para o próximo pagamento.` : undefined
    if (!n) throw new ErroUsuario(maior ?? 'Não há diária em aberto até essa data.')
    return { ok: `${total ? `${dinheiro(total)} lançados em Dinheiro` : 'Diárias quitadas'}, para ${plural(n, 'pessoa', 'pessoas')}.${descontado ? ` Vales descontados: ${dinheiro(descontado)}.` : ''}`, alerta: maior }
  }, { pesoKB: fd.get('trabalhador_id') === 'todos' ? 200 : 40 }) // regrava cada dia em aberto
}

/** Adiantamento: sai do caixa hoje e é descontado no próximo pagamento de diárias. */
export async function criarVale(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ trabalhador_id: id, valor: centavos('o valor do vale', true).refine((n) => n <= DIARIA_MAX, 'Confira o valor do vale.'), data: dataPassada }), fd, async (q, d) => {
    const [t] = await q<{ obra_id: string; nome: string }>('select obra_id, nome from trabalhadores where id = $1 for update', [d.trabalhador_id])
    if (!t) throw new ErroUsuario('Pessoa não encontrada. Atualize a página.')
    await conferirTeto(q, 'vales', t.obra_id, 20_000) // conta também os já descontados
    const l = await lancar(q, { obra: t.obra_id, tipo: 'gasto', categoria: 'mao_de_obra', valor: d.valor, data: d.data, descricao: `Vale de ${t.nome}` })
    await q('insert into vales (obra_id, trabalhador_id, valor_centavos, data, lancamento_id) values ($1,$2,$3,$4,$5)', [t.obra_id, d.trabalhador_id, d.valor, d.data, l])
    const a = (await abertosPorPessoa(q, t.obra_id)).find((x) => x.trabalhador_id === d.trabalhador_id)!
    return { ok: 'Vale lançado em Dinheiro. Ele sai do próximo pagamento.', alerta: a.vales > a.diarias ? `Os vales passam ${dinheiro(a.vales - a.diarias)} do que ${t.nome} já trabalhou e ainda não recebeu.` : undefined }
  })
}

/** Reabre os dias e os vales de um pagamento. Se quem quitou foi um vale, ele continua lançado. */
export async function desfazerPagamento(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ lancamento_id: id }), fd, async (q, d) => {
    const [p] = await q<{ trabalhador_id: string }>('select trabalhador_id from presencas where lancamento_id = $1 limit 1', [d.lancamento_id])
    if (!p) throw new ErroUsuario('Pagamento não encontrado. Atualize a página.')
    await q('select id from trabalhadores where id = $1 for update', [p.trabalhador_id])
    const [vale] = await q('select 1 from vales where lancamento_id = $1', [d.lancamento_id])
    if (vale) {
      await q('update presencas set lancamento_id = null where lancamento_id = $1', [d.lancamento_id])
      await q('update vales set acerto_id = null where acerto_id = $1', [d.lancamento_id])
    } else await existe(q('delete from lancamentos where id = $1 returning id', [d.lancamento_id]))
    return { ok: 'Pagamento desfeito. Os dias e os vales voltaram a ficar em aberto.' }
  }, { apaga: true })
}

export async function criarEmpreita(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ obra_id: id, nome: texto('o nome'), servico: texto('o serviço', 200), valor: centavos('o valor combinado', true) }), fd, async (q, d) => {
    await conferirTeto(q, 'empreitas', d.obra_id, 300)
    await q('insert into empreitas (obra_id, nome, servico, valor_centavos) values ($1,$2,$3,$4)', [d.obra_id, d.nome, d.servico, d.valor])
    return { ok: 'Empreita lançada.' }
  })
}

export async function pagarEmpreita(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ empreita_id: id, valor: centavos('o valor', true), data: dataPassada }), fd, async (q, d) => {
    const [e] = await q('select * from empreitas where id = $1 for update', [d.empreita_id])
    if (!e) throw new ErroUsuario('Empreita não encontrada.')
    await lancar(q, { obra: e.obra_id, tipo: 'gasto', categoria: 'mao_de_obra', valor: d.valor, data: d.data, descricao: `Empreita de ${e.nome}: ${e.servico}`, empreita: e.id })
    const [{ pago }] = await q('select sum(valor_centavos)::bigint as pago from lancamentos where empreita_id = $1', [e.id])
    const passou = pago - e.valor_centavos
    return { ok: `Pagamento lançado em Dinheiro. ${passou < 0 ? `Falta pagar ${dinheiro(-passou)}.` : passou === 0 ? 'Empreita quitada.' : ''}`.trim(), alerta: passou > 0 ? `Os pagamentos passaram ${dinheiro(passou)} do valor combinado.` : undefined }
  })
}

export async function excluirEmpreita(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ empreita_id: id }), fd, async (q, d) => {
    await existe(q('delete from empreitas where id = $1 returning id', [d.empreita_id]))
    return { ok: 'Empreita excluída. Os pagamentos feitos continuam em Dinheiro.' }
  }, { apaga: true })
}

// ---------- Cotações ----------
/** Lê campos numéricos com prefixo (q_<id>, p_<id>); em branco = não incluído. */
function lerCampos(d: Record<string, unknown>, prefixo: string, nome: string) {
  const r = new Map<string, number>()
  for (const [k, v] of Object.entries(d)) {
    if (!k.startsWith(prefixo) || typeof v !== 'string' || !v.trim()) continue
    const n = lerNumero(v)
    if (!id.safeParse(k.slice(prefixo.length)).success || !Number.isFinite(n) || n > 1e9) throw new ErroUsuario(`Confira ${nome}: use só números, como 1.250,50.`)
    if (n > 0) r.set(k.slice(prefixo.length), n)
  }
  return r
}

export async function criarCotacao(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ obra_id: id, titulo: textoOpcional() }).catchall(z.string().max(100)), fd, async (q, d) => {
    const itens = lerCampos(d, 'q_', 'as quantidades')
    if (!itens.size) throw new ErroUsuario('Preencha a quantidade de pelo menos um material.')
    if (itens.size > 100) throw new ErroUsuario('Cada cotação aceita até 100 materiais.')
    await conferirTeto(q, 'cotacoes', d.obra_id, 500)
    const [c] = await q<{ id: string }>('insert into cotacoes (obra_id, titulo) values ($1,$2) returning id', [d.obra_id, d.titulo || plural(itens.size, 'material', 'materiais')])
    for (const [material, quantidade] of itens) {
      if (quantidade < 0.001) throw new ErroUsuario('Confira as quantidades.')
      await q('insert into cotacao_itens (obra_id, cotacao_id, material_id, quantidade) values ($1,$2,$3,$4)', [d.obra_id, c.id, material, quantidade])
    }
    return { ir: `/app/obras/${d.obra_id}/cotacoes/${c.id}` }
  })
}

export async function salvarProposta(_: Estado, fd: FormData) {
  const esquema = z.object({
    cotacao_id: id, proposta_id: z.union([z.literal(''), id]).default(''), fornecedor: texto('o nome da loja'), condicao: textoOpcional(200),
    frete: z.string().default('').transform((s) => (s.trim() ? Math.round(lerNumero(s) * 100) : 0)).refine((n) => n >= 0 && n <= 1e11, 'Confira o frete.'),
  }).catchall(z.string().max(100))
  return executar('financeiro', esquema, fd, async (q, d) => {
    const precos = lerCampos(d, 'p_', 'os preços')
    if (!precos.size) throw new ErroUsuario('Preencha o preço de pelo menos um material.')
    const [c] = await q<{ obra_id: string }>('select obra_id from cotacoes where id = $1 for update', [d.cotacao_id])
    if (!c) throw new ErroUsuario('Cotação não encontrada.')
    let proposta = d.proposta_id
    if (proposta) await existe(q('update propostas set fornecedor=$3, frete_centavos=$4, condicao=$5 where id=$1 and cotacao_id=$2 returning id', [proposta, d.cotacao_id, d.fornecedor, d.frete, d.condicao]))
    else {
      const [{ n }] = await q('select count(*) as n from propostas where cotacao_id = $1', [d.cotacao_id])
      if (n >= MAX_PROPOSTAS) throw new ErroUsuario(`Cada cotação aceita até ${MAX_PROPOSTAS} lojas.`)
      proposta = (await q<{ id: string }>('insert into propostas (obra_id, cotacao_id, fornecedor, frete_centavos, condicao) values ($1,$2,$3,$4,$5) returning id', [c.obra_id, d.cotacao_id, d.fornecedor, d.frete, d.condicao]))[0].id
    }
    await q('delete from proposta_precos where proposta_id = $1', [proposta])
    const itens = await q<{ id: string; quantidade: number }>('select id, quantidade from cotacao_itens where cotacao_id = $1', [d.cotacao_id])
    for (const i of itens) {
      const unitario = precos.get(i.id)
      if (!unitario) continue
      const total = Math.round(unitario * i.quantidade * 100)
      if (total < 1 || total > 1e11) throw new ErroUsuario('Confira os preços: algum total ficou fora do esperado.')
      await q('insert into proposta_precos (cotacao_id, proposta_id, item_id, total_centavos) values ($1,$2,$3,$4)', [d.cotacao_id, proposta, i.id, total])
    }
    return { ok: `Preços de ${d.fornecedor} salvos.` }
  })
}

export async function excluirProposta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ proposta_id: id }), fd, async (q, d) => {
    await existe(q('delete from propostas where id = $1 returning id', [d.proposta_id]))
    return { ok: 'Loja excluída da cotação.' }
  }, { apaga: true })
}

export async function excluirCotacao(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ cotacao_id: id }), fd, async (q, d) => {
    const [c] = await q<{ obra_id: string }>('delete from cotacoes where id = $1 returning obra_id', [d.cotacao_id])
    if (!c) throw new ErroUsuario('Cotação não encontrada.')
    return { ir: `/app/obras/${c.obra_id}/cotacoes` }
  }, { apaga: true })
}

/** Campos i_<id do item> marcados viram compra. O frete é dividido entre eles, na proporção do valor. */
export async function comprarDaCotacao(_: Estado, fd: FormData) {
  const esquema = z.object({ proposta_id: id, data: dataPassada, frete: centavos('o frete'), vencimento: dataOpcional }).catchall(z.string().max(100))
  return executar('financeiro', esquema, fd, async (q, d) => {
    const [p] = await q('select p.*, c.titulo from propostas p join cotacoes c on c.id = p.cotacao_id where p.id = $1 for update of c', [d.proposta_id])
    if (!p) throw new ErroUsuario('Proposta não encontrada. Atualize a página.')
    const itens = (await q<{ id: string; material_id: string; quantidade: number; total_centavos: number; movimento_id: string | null }>(
      `select i.id, i.material_id, i.quantidade, i.movimento_id, v.total_centavos from cotacao_itens i join proposta_precos v on v.item_id = i.id
        where v.proposta_id = $1 order by i.material_id`, [p.id])).filter((i) => (d as Record<string, string>)[`i_${i.id}`] === 'on')
    if (!itens.length) throw new ErroUsuario('Marque pelo menos um material para comprar.')
    if (itens.some((i) => i.movimento_id)) throw new ErroUsuario('Algum desses materiais já foi comprado por esta cotação. Atualize a página.')
    const soma = itens.reduce((s, i) => s + i.total_centavos, 0)
    if (soma + d.frete > 1e11) throw new ErroUsuario('Confira os valores.')
    const comFrete = ratear(itens.map((i) => ({ ...i, descricao: '', unidade: '' })), soma + d.frete)
    const avisos: string[] = []
    const compras: string[] = []
    for (const [n, i] of itens.entries()) {
      const m = await obraDoMaterial(q, i.material_id)
      const { id: compra, preco } = await registrarCompra(q, i.material_id, m, { quantidade: i.quantidade, total: comFrete[n].total_centavos, fornecedor: p.fornecedor, data: d.data })
      await q('update cotacao_itens set movimento_id = $2 where id = $1', [i.id, compra])
      compras.push(compra)
      if (preco && preco.pct > 0) avisos.push(`${m.nome} ${preco.resumo}. ${preco.detalhe}`)
    }
    if (d.vencimento) await criarBoleto(q, { obra_id: p.obra_id, descricao: `Compra: ${p.titulo}`, fornecedor: p.fornecedor, total: soma + d.frete, vencimento: d.vencimento, compras })
    return {
      ok: `${plural(itens.length, 'compra lançada', 'compras lançadas')} em ${p.fornecedor}: ${dinheiro(soma + d.frete)}.`,
      alerta: avisos.length ? [...avisos.slice(0, 5), ...(avisos.length > 5 ? [`E mais ${numero(avisos.length - 5)} com aumento.`] : [])].join('\n') : undefined,
    }
  })
}
