/** Lê o corpo até o teto e para; devolve null se passar. Nunca confia no Content-Length. */
export async function lerCorpo(req: Request, maximo: number) {
  const partes: Uint8Array[] = []
  let total = 0
  if (req.body) for await (const p of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((total += p.length) > maximo) return null
    partes.push(p)
  }
  return Buffer.concat(partes)
}
