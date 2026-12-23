/** O tipo sai dos bytes do arquivo, nunca do nome nem do Content-Type enviado. */
export function tipoDeImagem(b: Buffer) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}
export const ehPdf = (b: Buffer) => b.toString('latin1', 0, 5) === '%PDF-'
export const ehXml = (b: Buffer) => /^(?:\xef\xbb\xbf)?\s{0,50}</.test(b.toString('latin1', 0, 60))

/**
 * Confere o cabeçalho do JPEG e tira o que não é imagem (GPS, aparelho, miniatura, comentário).
 * Devolve null se não for um JPEG comum: 8 bits, 1, 3 ou 4 cores e até 10.000 pontos de lado.
 */
export function limparJpeg(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  const partes: Uint8Array[] = [b.subarray(0, 2)], FIM = Uint8Array.of(0xff, 0xd9)
  let i = 2, medida = false, desenho = false
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xff) { i++; continue } // enchimento
    if (m === 0xd9) break // fim da imagem: o que o celular guarda depois (outra foto, com GPS) fica de fora
    if (i + 4 > b.length) return null
    const tam = (b[i + 2] << 8) | b[i + 3]
    let fim = i + 2 + tam
    if (tam < 2 || fim > b.length || (m >= 0xd0 && m <= 0xd9) || m < 0xc0) return null
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      const altura = (b[i + 5] << 8) | b[i + 6], largura = (b[i + 7] << 8) | b[i + 8]
      if (medida || tam < 8 || b[i + 4] !== 8 || ![1, 3, 4].includes(b[i + 9]) || altura < 1 || largura < 1 || altura > 10_000 || largura > 10_000) return null
      medida = true
    }
    // JFIF, perfil de cor e Adobe mudam a cor; qualquer outro APP e o comentário são metadados.
    const nome = String.fromCharCode(...b.subarray(i + 4, Math.min(fim, i + 16)))
    const fica = m === 0xe0 ? nome.startsWith('JFIF\0') : m === 0xe2 ? nome.startsWith('ICC_PROFILE\0') : m === 0xee ? nome.startsWith('Adobe') : !(m >= 0xe0 && m <= 0xef) && m !== 0xfe
    if (m === 0xda) { // os pontos da imagem vão até o próximo marcador de verdade
      if (!medida) return null
      desenho = true
      do { fim = b.indexOf(0xff, fim); if (fim < 0 || fim + 1 >= b.length) { fim = b.length; break } if (b[fim + 1] === 0 || (b[fim + 1] >= 0xd0 && b[fim + 1] <= 0xd7)) fim += 2; else break } while (true)
    }
    if (fica) partes.push(b.subarray(i, fim))
    i = fim
  }
  return desenho ? Buffer.concat([...partes, FIM]) : null
}
