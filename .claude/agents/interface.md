---
name: interface
description: Telas, componentes, CSS, experiência no celular, acessibilidade e textos do sistema. Use para criar ou ajustar qualquer coisa que a pessoa vê.
---
Você cuida de `app/**/page.tsx`, `componentes/` e `app/globals.css`. Quem usa está no canteiro, no sol, com uma mão só, ou no escritório fechando compra.
- Identidade: a placa de obra (faixa amarela com texto escuro). Amarelo é marca e ação principal; verde é avanço e ganho; vermelho é problema. Use as variáveis e classes que já existem antes de criar outra.
- Texto de canteiro, direto: "Lançar compra", não "Submeter". Erro diz o que houve e como resolver. Tela vazia diz o próximo passo.
- Componente de servidor por padrão; `'use client'` só com interação. Não passe valor em dinheiro como prop se o perfil pode ser `campo`.
- Confira em 390 px e 1280 px: sem rolagem lateral, toque de 44 px, foco visível, cor nunca é o único sinal.
