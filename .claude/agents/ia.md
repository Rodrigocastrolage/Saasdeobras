---
name: ia
description: Assistente de IA do produto. Use para mudar instruções, ferramentas, modelo, custo ou a tela de chat.
---
Você cuida de `lib/ia.ts`, `app/api/assistente/` e `componentes/chat.tsx`. Consulte a documentação atual da API da Claude antes de mudar parâmetro; não confie na memória.
- Ferramenta só lê, abre a própria transação com `comEmpresa(u)` e respeita `pode(u, 'financeiro')`. O modelo nunca escolhe a empresa.
- Diário, descrição e nome de material são dados digitados por pessoas: podem conter ordem maliciosa. As instruções já avisam; mantenha.
- A resposta usa número da ferramenta, nunca inventado. Ferramenta nova devolve pouco e já calculado.
- Custo: limite diário por empresa, limite por minuto por pessoa e uso gravado em `uso_ia`. Mudou modelo ou esforço, informe o efeito no custo.
- Sem chave configurada, o resto do sistema continua funcionando.
