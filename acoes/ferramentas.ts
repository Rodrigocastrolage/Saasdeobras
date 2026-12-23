'use server'
import { z } from 'zod'
import { centavos, dataISO, dataPassada, ErroUsuario, executar, id, numeroBR, texto, textoOpcional, type Estado } from '@/lib/acao'
import { PERIODOS, type Periodo } from '@/lib/aluguel'
import { MAX_CONTAS } from '@/lib/avisos'
import type { Consulta } from '@/lib/banco'
import { conferirTeto, existe, MAX_EQUIPAMENTOS } from '@/lib/compras'
import { data as fmtData, dinheiro, hoje } from '@/lib/formato'

const lugar = { onde: textoOpcional(80), responsavel: textoOpcional(80) }
const GUARDAR = 30
const anotarLugar = async (q: Consulta, l: { id: string; obra: string; onde: string; responsavel: string }) => {
  await q('insert into equipamento_locais (equipamento_id, obra_id, onde, responsavel) values ($1,$2,$3,$4)', [l.id, l.obra, l.onde, l.responsavel])
  await q(`delete from equipamento_locais where equipamento_id = $1 and id not in (select id from equipamento_locais where equipamento_id = $1 order by criado_em desc, id limit ${GUARDAR})`, [l.id])
}
const travar = async (q: Consulta, equipamento: string) => {
  const [e] = await q('select * from equipamentos where id = $1 for update', [equipamento])
  if (!e) throw new ErroUsuario('Ferramenta não encontrada. Atualize a página.')
  return e
}

const dados = {
  nome: texto('o nome'), identificacao: textoOpcional(60),
  quantidade: numeroBR('a quantidade', { min: 1, max: 100_000 }).refine(Number.isInteger, 'A quantidade precisa ser um número inteiro.'),
}
const aluguel = {
  locadora: textoOpcional(), valor: centavos('o valor do aluguel', true).refine((n) => n <= 1e10, 'Confira o valor do aluguel.'),
  periodo: z.enum(Object.keys(PERIODOS) as [Periodo, ...Periodo[]]), inicio: dataISO, devolver_em: dataISO,
}
const ordem = [(d: { inicio: string; devolver_em: string }) => d.devolver_em >= d.inicio, 'A devolução precisa ser depois da retirada.'] as const

export async function criarFerramenta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ obra_id: id, ...dados, ...lugar }), fd, async (q, d) => {
    await conferirTeto(q, 'equipamentos', d.obra_id, MAX_EQUIPAMENTOS)
    const [e] = await q<{ id: string }>('insert into equipamentos (obra_id, nome, identificacao, quantidade, onde, responsavel) values ($1,$2,$3,$4,$5,$6) returning id', [d.obra_id, d.nome, d.identificacao, d.quantidade, d.onde, d.responsavel])
    await anotarLugar(q, { id: e.id, obra: d.obra_id, onde: d.onde, responsavel: d.responsavel })
    return { ok: `${d.nome} entrou na lista.` }
  })
}

export async function criarAluguel(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ obra_id: id, ...dados, ...lugar, ...aluguel }).refine(...ordem), fd, async (q, d) => {
    await conferirTeto(q, 'equipamentos', d.obra_id, MAX_EQUIPAMENTOS)
    const [e] = await q<{ id: string }>(`insert into equipamentos (obra_id, nome, identificacao, quantidade, onde, responsavel, alugado, locadora, valor_centavos, periodo, inicio, devolver_em)
      values ($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10,$11) returning id`, [d.obra_id, d.nome, d.identificacao, d.quantidade, d.onde, d.responsavel, d.locadora, d.valor, d.periodo, d.inicio, d.devolver_em])
    await anotarLugar(q, { id: e.id, obra: d.obra_id, onde: d.onde, responsavel: d.responsavel })
    return { ok: `Aluguel lançado. O aviso de devolução começa 2 dias antes de ${fmtData(d.devolver_em)}.` }
  })
}

export async function editarFerramenta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ equipamento_id: id, ...dados }), fd, async (q, d) => {
    await existe(q('update equipamentos set nome=$2, identificacao=$3, quantidade=$4 where id=$1 and not alugado returning id', [d.equipamento_id, d.nome, d.identificacao, d.quantidade]))
  })
}

export async function editarAluguel(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ equipamento_id: id, ...dados, ...aluguel }).refine(...ordem), fd, async (q, d) => {
    await existe(q('update equipamentos set nome=$2, identificacao=$3, quantidade=$4, locadora=$5, valor_centavos=$6, periodo=$7, inicio=$8, devolver_em=$9 where id=$1 and alugado and devolvido_em is null returning id',
      [d.equipamento_id, d.nome, d.identificacao, d.quantidade, d.locadora, d.valor, d.periodo, d.inicio, d.devolver_em]))
  })
}

/** Quem é de campo também muda: é quem sabe onde a ferramenta está. */
export async function mudarLugar(_: Estado, fd: FormData) {
  return executar('campo', z.object({ equipamento_id: id, obra_id: id, ...lugar }), fd, async (q, d) => {
    const e = await travar(q, d.equipamento_id)
    if (e.devolvido_em) throw new ErroUsuario('Esse equipamento já foi devolvido.')
    if (e.obra_id === d.obra_id && e.onde === d.onde && e.responsavel === d.responsavel) return { ok: 'Nada mudou.' }
    if (e.obra_id !== d.obra_id) {
      if (e.alugado) throw new ErroUsuario('Equipamento alugado fica na obra que paga o aluguel.')
      await conferirTeto(q, 'equipamentos', d.obra_id, MAX_EQUIPAMENTOS)
    }
    await q('update equipamentos set obra_id=$2, onde=$3, responsavel=$4 where id=$1', [e.id, d.obra_id, d.onde, d.responsavel])
    await anotarLugar(q, { id: e.id, obra: d.obra_id, onde: d.onde, responsavel: d.responsavel })
    return { ok: 'Lugar atualizado.' }
  })
}

export async function devolverAluguel(_: Estado, fd: FormData) {
  return executar('campo', z.object({ equipamento_id: id, data: dataPassada }), fd, async (q, d) => {
    const e = await travar(q, d.equipamento_id)
    if (!e.alugado) throw new ErroUsuario('Essa ferramenta não é alugada.')
    if (e.devolvido_em) throw new ErroUsuario('Esse equipamento já foi devolvido.')
    if (d.data < e.inicio) throw new ErroUsuario(`A retirada foi em ${fmtData(e.inicio)}. Confira a data.`)
    await q('update equipamentos set devolvido_em = $2 where id = $1', [e.id, d.data])
    return { ok: 'Devolução registrada.' }
  })
}

export async function desfazerDevolucao(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ equipamento_id: id }), fd, async (q, d) => {
    await existe(q('update equipamentos set devolvido_em = null where id = $1 and devolvido_em is not null and custo_centavos is null returning id', [d.equipamento_id]))
    return { ok: 'O equipamento voltou para a lista de alugados.' }
  })
}

/** Fecha o aluguel com o valor cobrado de verdade. É aqui que ele vira gasto, uma vez só. */
export async function acertarAluguel(_: Estado, fd: FormData) {
  const esquema = z.object({ equipamento_id: id, valor: centavos('o valor cobrado', true), como: z.enum(['dinheiro', 'contas', 'ja_lancado'], 'Escolha como lançar.'), data: dataISO })
  return executar('financeiro', esquema, fd, async (q, d) => {
    const e = await travar(q, d.equipamento_id)
    if (!e.devolvido_em) throw new ErroUsuario('Registre a devolução antes de acertar.')
    if (e.custo_centavos !== null) throw new ErroUsuario('Esse aluguel já foi acertado.')
    if (d.como === 'dinheiro' && !dataPassada.safeParse(d.data).success) throw new ErroUsuario('Pagamento já feito não pode ter data futura. Para pagar depois, escolha Contas.')
    const descricao = `Aluguel de ${e.nome}`
    if (d.como === 'dinheiro') await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'gasto','equipamento',$2,$3,$4)`, [e.obra_id, descricao, d.valor, d.data])
    if (d.como === 'contas') {
      await conferirTeto(q, 'contas', e.obra_id, MAX_CONTAS)
      await q(`insert into contas (obra_id, tipo, categoria, descricao, pessoa, valor_centavos, vencimento, grupo) values ($1,'pagar','equipamento',$2,$3,$4,$5,gen_random_uuid())`, [e.obra_id, descricao, e.locadora, d.valor, d.data])
    }
    await q('update equipamentos set custo_centavos = $2 where id = $1', [e.id, d.valor])
    return { ok: `Aluguel acertado em ${dinheiro(d.valor)}. ${{ dinheiro: 'O gasto entrou em Dinheiro.', contas: `A conta vence em ${fmtData(d.data)}${d.data < hoje() ? ' (já vencida)' : ''}.`, ja_lancado: 'Nada foi lançado de novo.' }[d.como]}` }
  })
}

export async function excluirFerramenta(_: Estado, fd: FormData) {
  return executar('financeiro', z.object({ equipamento_id: id }), fd, async (q, d) => {
    await existe(q('delete from equipamentos where id = $1 returning id', [d.equipamento_id]))
    return { ok: 'Excluído. O que já foi lançado em Dinheiro ou Contas continua lá.' }
  }, { apaga: true })
}
