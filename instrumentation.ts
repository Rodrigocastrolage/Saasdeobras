export function register() {
  if (process.env.NODE_ENV === 'production' && !process.env.VERCEL && !process.env.CABECALHO_IP)
    console.warn('[seguranca] CABECALHO_IP não configurado: sem limite de tentativas por IP, uma só máquina consegue atrapalhar o login de todos. Veja .env.example.')
}
