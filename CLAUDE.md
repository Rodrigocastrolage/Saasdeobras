# Obra Certa

SaaS de gestão de obras: diário, material, dinheiro, previsão de entrega, dicas de economia e assistente com IA. Next.js (App Router) + Postgres. Código, banco e textos em português.

## Comandos
- `npm run dev`: sobe com banco embutido em `.dados/`, sem configurar nada
- `npm test`: tudo; `npm run seguranca`: testes de segurança + dependências; `npm run tipos`: tipos
- Testar no Postgres real: `TESTE_DATABASE_URL=... npm test` (use um banco descartável)

## Onde fica
- `banco/*.sql`: migrações. Nunca edite uma já aplicada, crie a próxima (`002_...sql`)
- `lib/banco.ts`: `comEmpresa(u, fn)` (normal, isolado por RLS) e `sistema(fn)` (irrestrito, só contas)
- `lib/acao.ts`: `executar()`, porta única das ações: sessão → permissão → validação → transação
- `lib/previsao.ts`, `lib/calculadora.ts`: contas puras, sem banco. `lib/ia.ts`: instruções e ferramentas do chat
- `lib/nota.ts`: leitura do XML da nota e sugestão de material (puro). `lib/nota-ia.ts`: foto/PDF pela IA. `POST /api/nota` só lê; quem grava é `lancarNota`, depois da conferência
- `lib/contas.ts` (parcelas e previsão de caixa), `lib/cotacao.ts` (melhor compra com frete): puros. `lib/compras.ts`: passos comuns das ações de compra. `lib/avisos.ts`: o que pede atenção na obra, por perfil
- `contas.movimento_id` = boleto de uma compra só; `movimentos.boleto_id` = várias compras num boleto (cotação): excluir uma desconta dele
- Tetos por obra em `conferirTeto`; erro vai para o registro por `semDados()`, nunca inteiro. A rodada diária também faz a faxina de `limites`
- Ferramentas (`acoes/ferramentas.ts`, `lib/aluguel.ts`): da empresa muda de obra, alugada fica na que paga. Aluguel só vira gasto em `acertarAluguel`; o que aparece antes é estimativa
- `lib/equipe-obra.ts`: funções, diárias e vales em aberto, dados do recibo. Vale vira gasto na hora (`vales.lancamento_id`) e sai do próximo pagamento (`vales.acerto_id`); se os dois empatam, quem quita os dias é o próprio vale. `POST /api/recibo` monta o PDF e não guarda
- `lib/painel.ts`: consultas do painel da obra (`app/app/obras/[id]/page.tsx`); as de dinheiro só rodam para quem vê valores
- `lib/relatorio.ts` junta os dados do cliente e `lib/relatorio-pdf.ts` desenha; `POST /api/relatorio` gera na hora e não guarda
- `lib/copia.ts` (o que vai em cada aba) + `lib/planilha.ts` (monta o .xlsx, puro): `POST /api/copia`, só administrador e com a senha de novo, gera na hora e registra em `auditoria`. Tabela nova entra na cópia ou na lista do que fica de fora, em `testes/seguranca/copia.test.ts`
- `lib/confirmar-senha.ts`: pede a senha de novo na cópia e em tudo que dá acesso de engenheiro ou administrador a quem não tinha (`ganhaAcesso`: convite, promover ou desbloquear) e em todo link de senha. Convidar campo, bloquear e rebaixar não pedem: têm de ser rápidos
- `lib/conta-nova.ts`: limites de quem se cadastra pelo site (`empresas.conta_nova`): obras, fotos, registros por dia e IA, por conta e somando todas; banco cheio só deixa conta nova apagar. Tudo que grava passa por `freioContaNova` (`executar` já chama; exclusão leva `{ apaga: true }`). Liberar uma empresa é `update empresas set conta_nova = false`
- `lib/responsavel.ts` + `app/(textos)/`: Termos e Privacidade; só aparecem com `RESPONSAVEL_NOME` e `RESPONSAVEL_CONTATO`. Mudou o que é guardado, para onde vai ou por quanto tempo? Atualize a Privacidade e `VERSAO_TEXTOS`
- Conta quitada, diária paga e empreita paga viram `lancamentos`; `contas.ja_lancado` = boleto de compra que já soma como material
- Diário sem internet: `lib/fila.ts` (fila no aparelho, IndexedDB) + `componentes/diario.tsx`; `public/offline.*` grava na mesma fila sem o resto do sistema; `POST /api/diario` aceita reenvio. Mudou `public/offline.*`? O teste diz o `VERSAO` novo de `public/sw.js`, que nunca guarda página nem dado
- Avisos: `lib/push.ts`, `/api/avisos` (inscrição) e `/api/avisos/disparar` (rodada diária do `vercel.json`, com `CRON_SECRET`; única rota sem sessão)
- `acoes/`: Server Actions. `app/`: páginas. `componentes/`: peças

## Regras que não se negociam
1. Tabela nova: `empresa_id not null default app_empresa()`, RLS ligada com política, FK composta com `empresa_id`, e entrada na lista de `testes/seguranca/isolamento.test.ts`.
2. Toda ação de negócio usa `executar()`; toda rota `/api` confere sessão, e POST confere `mesmaOrigem`.
3. Quem tem perfil `campo` nunca recebe valor em dinheiro: nem na tela, nem em prop de componente cliente, nem pela IA.
4. Dinheiro é inteiro em centavos. Data é texto `AAAA-MM-DD`. Número digitado passa por `lerNumero`.
5. Ferramentas da IA só leem. Resposta da IA é exibida como texto, nunca como HTML.
6. Segredo só em variável de ambiente do servidor.

## Equipe de agentes (`.claude/agents/`)
| Agente | Cuida de |
|---|---|
| `seguranca` | Revisa TODA mudança, faz pentest local, mantém `testes/seguranca/` |
| `backend` | Banco, ações, rotas, permissões |
| `interface` | Telas, celular, acessibilidade, textos |
| `engenharia-obra` | Contas de prazo, custo e material; dicas de economia |
| `ia` | Assistente: instruções, ferramentas, custo |
| `qualidade` | Testes, regressão, conferência no navegador |

Fluxo: quem é dono da área faz a mudança → `qualidade` confere → **`seguranca` revisa antes do commit, sempre**, mesmo em mudança pequena. Achado crítico ou alto trava o commit até corrigir. Quem corrige é o dono da área; `seguranca` confere a correção e deixa um teste que falharia sem ela.
