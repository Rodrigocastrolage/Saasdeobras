import { promisify } from 'node:util'
import { crc32, deflateRaw } from 'node:zlib'

/** Planilha do Excel (.xlsx) sem biblioteca: é um zip com XML dentro. Puro, sem banco. */
export type Coluna = [titulo: string, tipo: 'texto' | 'data' | 'dinheiro' | 'numero', largura?: number]
export type Aba = { nome: string; colunas: Coluna[]; linhas: unknown[][] }

const comprimir = promisify(deflateRaw) as (b: Buffer) => Promise<Buffer>
const CABECALHO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PACOTE = 'http://schemas.openxmlformats.org/package/2006'
const ESTILO = { texto: 2, data: 3, dinheiro: 4, numero: 0 }
const MAX_LINHAS = 1_048_575 // limite do Excel, fora o cabeçalho

/** Texto que o XML aceita: sem caractere de controle nem emoji pela metade; `_x0041_` é código do Excel e vai protegido. */
const limpo = (s: string) => s.slice(0, 32_000).toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const letra = (i: number): string => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
// inlineStr é sempre texto: "=CMD()" digitado por alguém aparece escrito, nunca é calculado.
const texto = (ref: string, v: string, estilo: number) => `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${limpo(v)}</t></is></c>`

function celula(ref: string, tipo: Coluna[1], v: unknown) {
  if (v === null || v === undefined || v === '') return ''
  if (tipo === 'dinheiro') return `<c r="${ref}" s="4"><v>${Number(v) / 100}</v></c>`
  if (tipo === 'numero' && Number.isFinite(Number(v))) return `<c r="${ref}" s="0"><v>${Number(v)}</v></c>`
  // Dia 1 do Excel é 01/01/1900; antes de março daquele ano a conta dele é errada, então vai como texto.
  if (tipo === 'data' && String(v) >= '1900-03-01') return `<c r="${ref}" s="3"><v>${Date.parse(String(v)) / 86_400_000 + 25_569}</v></c>`
  return texto(ref, String(v), ESTILO.texto)
}

function folha({ colunas, linhas }: Aba) {
  if (linhas.length > MAX_LINHAS) throw new Error('Linhas demais para uma aba.')
  const fim = `${letra(colunas.length - 1)}${linhas.length + 1}`
  const partes = [`${CABECALHO}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`,
    ...colunas.map(([t, tipo, l], i) => `<col min="${i + 1}" max="${i + 1}" width="${l ?? Math.max(t.length + 4, tipo === 'texto' ? 18 : 14)}" customWidth="1"/>`),
    `</cols><sheetData><row r="1">${colunas.map(([t], i) => texto(`${letra(i)}1`, t, 1)).join('')}</row>`]
  linhas.forEach((l, n) => partes.push(`<row r="${n + 2}">${colunas.map(([, tipo], i) => celula(`${letra(i)}${n + 2}`, tipo, l[i])).join('')}</row>`))
  partes.push(`</sheetData><autoFilter ref="A1:${fim}"/></worksheet>`)
  return partes.join('')
}

async function zipar(arquivos: [string, string][]) {
  const corpo: Buffer[] = [], indice: Buffer[] = []
  let posicao = 0
  for (const [nome, conteudo] of arquivos) {
    const bruto = Buffer.from(conteudo), dados = await comprimir(bruto), n = Buffer.from(nome)
    const comum = Buffer.alloc(26) // versão, opções, método (8 = deflate), hora, data (01/01/1980), crc, tamanhos
    comum.writeUInt16LE(20, 0); comum.writeUInt16LE(8, 4); comum.writeUInt16LE(33, 8)
    comum.writeUInt32LE(crc32(bruto), 10); comum.writeUInt32LE(dados.length, 14); comum.writeUInt32LE(bruto.length, 18); comum.writeUInt16LE(n.length, 22)
    const central = Buffer.alloc(14)
    central.writeUInt32LE(posicao, 10)
    corpo.push(Buffer.from('PK\x03\x04'), comum, n, dados)
    indice.push(Buffer.from('PK\x01\x02\x14\x00'), comum, central, n)
    posicao += 30 + n.length + dados.length
  }
  const central = Buffer.concat(indice), fim = Buffer.alloc(22)
  fim.write('PK\x05\x06'); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10); fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(posicao, 16)
  return Buffer.concat([...corpo, central, fim])
}

export function gerarPlanilha(abas: Aba[]) {
  const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  return zipar([
    ['[Content_Types].xml', `${CABECALHO}<Types xmlns="${PACOTE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${CABECALHO}<Relationships xmlns="${PACOTE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${CABECALHO}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${abas.map((a, i) => `<sheet name="${limpo(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${CABECALHO}<Relationships xmlns="${PACOTE}/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    // Estilos, na ordem: número, cabeçalho, texto (quebra linha), data, dinheiro.
    ['xl/styles.xml', `${CABECALHO}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf applyAlignment="1"><alignment vertical="top"/></xf><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...abas.map((a, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, folha(a)]),
  ])
}
