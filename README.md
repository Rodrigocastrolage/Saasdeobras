# Obra Certa

Sistema para engenheiros e empreiteiras controlarem prazo, material e gasto da obra.

- **Previsão:** data de entrega pelo ritmo real, dias de atraso, custo final projetado
- **Materiais:** previsto, comprado, usado, perdido, estoque, dias que dura e quanto falta comprar
- **Dicas de economia** com valor em reais, calculadas dos lançamentos (funcionam sem IA)
- **Cotação** com várias lojas: mensagem pronta para o WhatsApp, comparação com frete e compra lançada direto
- **Dinheiro**, **contas a pagar e a receber** com previsão de caixa, **mão de obra** (presença, diárias e empreitas)
- **Diário de obra** com fotos, que funciona sem internet e envia quando o sinal volta
- **Relatório em PDF** para o cliente, com ou sem valores
- **Avisos no celular**, uma vez por dia, quando a obra pede atenção
- **Cronograma** e **calculadora de material**
- **Assistente com IA** que consulta os dados da obra
- **Equipe** com três perfis: administrador, engenheiro e campo (que não vê valores)

## Rodar no computador

Precisa do Node 22 ou mais novo.

```bash
npm install
npm run dev
```

Abra http://localhost:3000, crie uma conta e clique em "Abrir obra de exemplo". O banco fica na pasta `.dados`.

Para ligar o assistente, copie `.env.example` para `.env.local` e preencha `OPENAI_API_KEY` com uma chave de https://platform.openai.com (a conta precisa de saldo; a assinatura do ChatGPT não vale para a API).

## Colocar no ar

1. Crie um Postgres (Supabase, Neon ou outro) e rode `DATABASE_URL=... npm run migrar`.
2. Na hospedagem (Vercel, por exemplo), configure `DATABASE_URL`, `OPENAI_API_KEY` e `APP_URL`. Fora da Vercel, defina também `CABECALHO_IP`. Para os avisos no celular, `VAPID_PRIVATE_KEY` e `CRON_SECRET` (veja `.env.example`); fora da Vercel, agende uma chamada diária a `/api/avisos/disparar` com `Authorization: Bearer <CRON_SECRET>`.
3. O cadastro de empresa nova começa fechado. Para abrir, defina `CADASTRO_ABERTO=sim` e publique de novo. Conta criada pelo site nasce com limites de obras, fotos e IA (`lib/conta-nova.ts`); para liberar uma, `update empresas set conta_nova = false where id = '...'`. Com o banco vazio, abra para criar a primeira conta, feche depois e confira se não entrou empresa estranha. Endereços de versões antigas guardam a configuração da época: mantenha a proteção de deploy da Vercel ligada.
4. Publique. É obrigatório usar HTTPS: o login não funciona sem ele.

A cada versão com migração nova, rode `npm run migrar` antes de publicar.

Dono sem acesso: `DATABASE_URL=... APP_URL=... npm run redefinir-senha -- email@empresa.com` gera um link de uma hora.

## Segurança

Conexão com banco de fora sempre criptografada e com certificado conferido, senha com scrypt, sessão guardada só como hash, limite de tentativas, CSP com nonce, conferência de origem, registro de acessos e isolamento entre empresas feito pelo próprio banco (RLS). `npm run seguranca` roda os testes; o CI repete a cada envio e toda segunda-feira.

## Agentes

`.claude/agents/` traz seis agentes para o Claude Code. O `seguranca` revisa toda mudança antes do commit. Regras e divisão em [CLAUDE.md](CLAUDE.md).

## Ainda não tem

Cobrança e planos, envio de e-mail (convite e troca de senha saem por link para copiar) e confirmação de e-mail no cadastro.
