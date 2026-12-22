// Leitura de nota fiscal e casamento com os materiais da obra. Funções puras: sem banco e sem IA.
export type ItemLido = { descricao: string; quantidade: number; unidade: string; total_centavos: number }
export type NotaLida = {
  fornecedor: string; data: string | null; numero: string
  /** CNPJ/número do documento; vazio quando não dá para identificar */
  identidade: string
  total_centavos: number | null; itens: ItemLido[]; avisos: string[]
}
/** O que a tela de conferência recebe. */
export type NotaParaConferir = NotaLida & { sugestoes: (string | null)[]; repetida: string | null }
export type MaterialDaObra = { id: string; nome: string; unidade: string; etapa: string | null }

export class NotaInvalida extends Error {}
const MAX_ITENS = 300

// ---------- Unidades ----------
const UNIDADES = new Map((Object.entries({
  un: 'un und unid unidade pc pç pca peca peça', milheiro: 'mil milheiro mlh', saco: 'sc sac saco', 'm²': 'm2 m² mt2', 'm³': 'm3 m³ mt3',
  kg: 'kg quilo kilo', t: 't ton tonelada', barra: 'br bar barra vr vara', rolo: 'rl rolo', lata: 'lata lta', galão: 'gl gal galao galão',
  balde: 'bd bld balde', caixa: 'cx caixa', m: 'm mt metro', litro: 'l litro',
}).flatMap(([certo, formas]) => formas.split(' ').map((f): [string, string] => [f, certo]))))

/** "SC", "sacos" e "saco" viram "saco". Sigla ambígua (LT, ML) fica como veio, para a pessoa conferir. */
export function unidadePadrao(u: string) {
  const s = u.trim().toLowerCase().replace(/\.$/, '')
  return UNIDADES.get(s) ?? UNIDADES.get(s.replace(/s$/, '')) ?? s
}
const EM_MIL = new Map([['milheiro', 'un'], ['t', 'kg']])
/** Quantidade da nota na unidade do material; null quando não há conversão segura. */
export function converter(qtd: number, de: string, para: string) {
  const a = unidadePadrao(de), b = unidadePadrao(para)
  return a === b ? qtd : EM_MIL.get(a) === b ? qtd * 1000 : EM_MIL.get(b) === a ? qtd / 1000 : null
}

// ---------- Qual material é esse ----------
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const chaveDoItem = (s: string) => semAcento(s).replace(/\s+/g, ' ').trim().slice(0, 200)
/** Palavras e medidas do nome, sem repetir e com teto: 300 itens × 1.000 materiais têm de caber em frações de segundo. */
function pedacos(s: string) {
  const t = [...new Set(semAcento(s.slice(0, 200)).replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?|[a-z]+/g) ?? [])]
  return { palavras: t.filter((x) => /[a-z]/.test(x) && x.length >= 3).slice(0, 6), numeros: t.filter((x) => /\d/.test(x)).map(Number).slice(0, 6) }
}
const MAX_POR_NOME = 1000

/**
 * Para cada item, o material que a pessoa escolheu da última vez para o mesmo texto; senão, o de nome parecido ("TIJ CER" → "Tijolo cerâmico").
 * Medida diferente (tubo de 50 e tubo de 100) ou empate = sem sugestão: melhor perguntar do que errar.
 */
export function sugerirMateriais(descricoes: string[], materiais: MaterialDaObra[], lembrados: Map<string, string>): (string | null)[] {
  const ids = new Set(materiais.map((m) => m.id))
  const vocabulario = new Map<string, number>()
  const nomes = materiais.length > MAX_POR_NOME ? [] : materiais.map((m) => {
    const { palavras, numeros } = pedacos(m.nome)
    return { id: m.id, numeros, palavras: palavras.map((p) => vocabulario.get(p) ?? (vocabulario.set(p, vocabulario.size), vocabulario.size - 1)) }
  }).filter((m) => m.palavras.length)
  const ordem = [...vocabulario.keys()].sort()
  /** Palavras que são começo uma da outra ("tij" e "tijolo"), por busca na lista ordenada: comparar todas com todas travaria o servidor. */
  function parecidas(palavras: string[]) {
    const bate = new Uint8Array(ordem.length)
    for (const p of palavras) {
      for (let n = 3; n <= p.length; n++) { const v = vocabulario.get(p.slice(0, n)); if (v !== undefined) bate[v] = 1 }
      let de = 0, ate = ordem.length
      while (de < ate) { const meio = (de + ate) >> 1; if (ordem[meio] < p) de = meio + 1; else ate = meio }
      while (ordem[de]?.startsWith(p)) bate[vocabulario.get(ordem[de++])!] = 1
    }
    return bate
  }
  return descricoes.map((descricao) => {
    const antes = lembrados.get(chaveDoItem(descricao))
    if (antes && ids.has(antes)) return antes
    const nota = pedacos(descricao), bate = parecidas(nota.palavras)
    let melhor: string | null = null, maior = 0
    for (const m of nomes) {
      if (!bate[m.palavras[0]] || !m.numeros.every((n) => nota.numeros.includes(n))) continue
      let iguais = 0
      for (const p of m.palavras) if (bate[p]) iguais++
      const pontos = iguais / m.palavras.length + m.numeros.length
      if (pontos > maior) { maior = pontos; melhor = m.id } else if (pontos === maior) melhor = null
    }
    return melhor
  })
}

// ---------- Identificação ----------
/** Chave de acesso de 44 posições, com o dígito verificador certo (o CNPJ dentro dela pode ter letras desde 2026). */
export function chaveValida(chave: string) {
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(chave)) return false
  let soma = 0
  for (let i = 42, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += (chave.charCodeAt(i) - 48) * peso
  const dv = 11 - (soma % 11)
  return Number(chave[43]) === (dv > 9 ? 0 : dv)
}
/** Sem a série: a foto nem sempre mostra, e a mesma nota lida por XML e por foto tem de dar igual. Coincidência só pede confirmação. */
export function identificar({ chave = '', cnpj = '', numero = '', fornecedor = '' }: { chave?: string; cnpj?: string; numero?: string; fornecedor?: string }) {
  const c = chave.replace(/\s/g, '').toUpperCase()
  if (chaveValida(c)) return `${c.slice(6, 20)}/${Number(c.slice(25, 34))}`
  const n = numero.replace(/\D/g, '').slice(0, 15), doc = cnpj.toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (!Number(n)) return ''
  return `${doc.length === 14 || doc.length === 11 ? doc : chaveDoItem(fornecedor).slice(0, 100) || '?'}/${Number(n)}`
}

// ---------- Contas ----------
const centavos = (v: number) => Math.round(v * 100)
const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Divide frete, imposto e desconto da nota entre os itens, na proporção do valor. A soma fecha no centavo. */
export function ratear(itens: ItemLido[], alvo: number): ItemLido[] {
  const soma = itens.reduce((s, i) => s + i.total_centavos, 0)
  if (soma <= 0 || alvo < 0) return itens
  let antes = 0, dado = 0
  return itens.map((i) => {
    antes += i.total_centavos
    const ate = Math.round((alvo * antes) / soma), total_centavos = ate - dado
    dado = ate
    return { ...i, total_centavos }
  })
}
export function avisoDeSoma(itens: ItemLido[], total: number | null) {
  const soma = itens.reduce((s, i) => s + i.total_centavos, 0)
  return total !== null && Math.abs(soma - total) > 5 ? `A soma dos itens (${reais(soma)}) não bate com o total da nota (${reais(total)}). Confira os valores.` : null
}

// ---------- XML ----------
type No = { nome: string; atributos: string; texto: string; filhos: No[] }
const ENTIDADES = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]])
const limpar = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (tudo, e: string) => {
  if (e[0] !== '#') return ENTIDADES.get(e) ?? tudo
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))
  return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
})

/** Só o que a NF-e usa. DTD e entidade própria são recusadas (é por elas que um XML malicioso ataca); cada caractere é lido uma vez. */
export function lerXml(s: string): No {
  const raiz: No = { nome: '', atributos: '', texto: '', filhos: [] }, pilha = [raiz]
  const ate = (fim: string, de: number) => { const i = s.indexOf(fim, de); if (i < 0) throw new NotaInvalida('O arquivo está incompleto.'); return i }
  for (let i = 0; i < s.length;) {
    const atual = pilha.at(-1)!, abre = s.indexOf('<', i)
    if (abre < 0) break
    atual.texto += limpar(s.slice(i, abre))
    if (s.startsWith('<!--', abre)) i = ate('-->', abre + 4) + 3
    else if (s.startsWith('<![CDATA[', abre)) { const f = ate(']]>', abre); atual.texto += s.slice(abre + 9, f); i = f + 3 }
    else if (s.startsWith('<?', abre)) i = ate('?>', abre) + 2
    else if (s.startsWith('<!', abre)) throw new NotaInvalida('Esse arquivo não é um XML de nota fiscal.')
    else {
      const fecha = ate('>', abre), dentro = s.slice(abre + 1, fecha)
      i = fecha + 1
      if (dentro[0] === '/') {
        if (pilha.length < 2 || semPrefixo(dentro.slice(1).trim()) !== atual.nome) throw new NotaInvalida('O arquivo está danificado.')
        pilha.pop()
        continue
      }
      const corpo = dentro.endsWith('/') ? dentro.slice(0, -1) : dentro, espaco = corpo.search(/\s/)
      const no: No = { nome: semPrefixo(espaco < 0 ? corpo : corpo.slice(0, espaco)), atributos: espaco < 0 ? '' : corpo.slice(espaco), texto: '', filhos: [] }
      atual.filhos.push(no)
      if (corpo === dentro) pilha.push(no)
      if (pilha.length > 40) throw new NotaInvalida('Esse arquivo não é um XML de nota fiscal.')
    }
  }
  if (pilha.length > 1) throw new NotaInvalida('O arquivo está incompleto.')
  return raiz
}
const semPrefixo = (n: string) => n.slice(n.indexOf(':') + 1)
const filho = (n: No | undefined, ...caminho: string[]) => caminho.reduce<No | undefined>((x, nome) => x?.filhos.find((f) => f.nome === nome), n)
const texto = (n: No | undefined, ...c: string[]) => filho(n, ...c)?.texto.trim() ?? ''
const valor = (n: No | undefined, ...c: string[]) => { const t = texto(n, ...c); return /^\d{1,13}(\.\d{1,10})?$/.test(t) ? Number(t) : 0 }

export function decodificarXml(b: Uint8Array) {
  const inicio = new TextDecoder('latin1').decode(b.subarray(0, 200))
  return new TextDecoder(/encoding=["'](iso-8859-1|windows-1252|latin1)["']/i.test(inicio) ? 'windows-1252' : 'utf-8').decode(b)
}

/** NF-e e NFC-e. O custo do item é o que se pagou por ele: produto − desconto + frete, seguro, outras despesas, IPI e ST. */
export function lerNotaXml(xml: string): NotaLida {
  const r = lerXml(xml)
  const inf = filho(r, 'nfeProc', 'NFe', 'infNFe') ?? filho(r, 'NFe', 'infNFe')
  if (!inf) throw new NotaInvalida('Esse XML não é de nota de produto (NF-e ou NFC-e). Nota de serviço e recibo se lançam à mão.')
  if (texto(inf, 'ide', 'finNFe') === '4') throw new NotaInvalida('Essa é uma nota de devolução, não de compra.')
  const itens: ItemLido[] = []
  for (const d of inf.filhos.filter((f) => f.nome === 'det')) {
    const p = filho(d, 'prod')
    if (!p || texto(p, 'indTot') === '0') continue // não entra no total da nota
    const imposto = filho(d, 'imposto'), icms = filho(imposto, 'ICMS')?.filhos[0]
    const quantidade = valor(p, 'qCom')
    if (!quantidade) throw new NotaInvalida(`Não entendi a quantidade de "${texto(p, 'xProd').slice(0, 60)}".`)
    itens.push({
      descricao: texto(p, 'xProd').slice(0, 200) || 'Item sem nome', quantidade: Math.round(quantidade * 1000) / 1000 || 0.001, unidade: texto(p, 'uCom').slice(0, 20) || 'un',
      total_centavos: Math.max(0, centavos(valor(p, 'vProd')) - centavos(valor(p, 'vDesc')) + centavos(valor(p, 'vFrete')) + centavos(valor(p, 'vSeg')) + centavos(valor(p, 'vOutro'))
        + centavos(valor(imposto, 'IPI', 'IPITrib', 'vIPI')) + centavos(valor(icms, 'vICMSST')) + centavos(valor(icms, 'vFCPST'))),
    })
  }
  const chave = texto(r, 'nfeProc', 'protNFe', 'infProt', 'chNFe') || (inf.atributos.match(/Id\s*=\s*["']NFe(\w{44})["']/)?.[1] ?? '')
  const emit = filho(inf, 'emit'), numero = texto(inf, 'ide', 'nNF'), fornecedor = (texto(emit, 'xFant') || texto(emit, 'xNome')).slice(0, 120)
  const total = filho(inf, 'total', 'ICMSTot', 'vNF') ? centavos(valor(inf, 'total', 'ICMSTot', 'vNF')) : null
  return fechar({
    fornecedor, numero, data: texto(inf, 'ide', 'dhEmi').slice(0, 10) || texto(inf, 'ide', 'dEmi'), total_centavos: total, itens,
    identidade: identificar({ chave, cnpj: texto(emit, 'CNPJ') || texto(emit, 'CPF'), numero, fornecedor }),
    avisos: texto(inf, 'ide', 'tpAmb') === '2' ? ['Essa nota foi emitida em ambiente de teste e não tem valor fiscal.'] : [],
  })
}

/** Últimas conferências, iguais para XML e IA. */
export function fechar(n: Omit<NotaLida, 'data'> & { data: string | null }): NotaLida {
  if (!n.itens.length) throw new NotaInvalida('Não encontrei nenhum item nessa nota.')
  if (n.itens.length > MAX_ITENS) throw new NotaInvalida(`Essa nota tem mais de ${MAX_ITENS} itens. Lance à mão ou divida.`)
  const data = n.data && /^\d{4}-\d{2}-\d{2}$/.test(n.data) && !Number.isNaN(Date.parse(n.data)) ? n.data : null
  const soma = avisoDeSoma(n.itens, n.total_centavos)
  return { ...n, data, avisos: [...n.avisos, ...(soma ? [soma] : []), ...(data ? [] : ['Não consegui ler a data. Confira antes de lançar.'])] }
}
