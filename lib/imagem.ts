/** Reduz a foto no aparelho antes de enviar: economiza 4G e descarta o GPS gravado nela. */
export async function reduzirFoto(arquivo: Blob, lado = 1600, qualidade = 0.8) {
  const img = await createImageBitmap(arquivo)
  const f = Math.min(1, lado / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * f); c.height = Math.round(img.height * f)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error())), 'image/jpeg', qualidade))
}
