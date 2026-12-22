/** O tipo sai dos bytes do arquivo, nunca do nome nem do Content-Type enviado. */
export function tipoDeImagem(b: Buffer) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}
export const ehPdf = (b: Buffer) => b.toString('latin1', 0, 5) === '%PDF-'
export const ehXml = (b: Buffer) => /^(?:\xef\xbb\xbf)?\s{0,50}</.test(b.toString('latin1', 0, 60))
