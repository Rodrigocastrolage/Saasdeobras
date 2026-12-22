/** Barra requisição disparada por outro site (CSRF) nas rotas /api. Server Actions já têm essa checagem no Next. */
export function mesmaOrigem(req: Request) {
  const origem = req.headers.get('origin')
  if (!origem) return false
  try {
    const esperado = process.env.APP_URL ? new URL(process.env.APP_URL).host : req.headers.get('host')
    return new URL(origem).host === esperado
  } catch {
    return false
  }
}
