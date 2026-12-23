import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Contato, Quem } from '@/componentes/textos'
import { data } from '@/lib/formato'
import { responsavel, VERSAO_TEXTOS } from '@/lib/responsavel'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Política de privacidade' }

// Cada frase descreve o que o código faz. Mudou o que é guardado, para onde vai ou por quanto tempo? Atualize aqui também.
export default function Privacidade() {
  const r = responsavel()
  if (!r) notFound()
  return (
    <>
      <h1>Política de privacidade</h1>
      <p className="suave">Vale a partir de {data(VERSAO_TEXTOS)}.</p>
      <p>Esta página explica quais dados pessoais o Obra Certa guarda, para quê, com quem divide e como você pede acesso ou exclusão, conforme a Lei Geral de Proteção de Dados (LGPD). Quem responde pelo serviço é <Quem r={r} />. Contato para assuntos de privacidade, para você e para a autoridade de proteção de dados: <Contato r={r} />.</p>
      <p><strong>Em resumo:</strong> não vendemos dados, não mostramos anúncios e não usamos programas de rastreamento. Cada empresa vê só o que é dela.</p>

      <h2>1. Quem decide sobre os dados</h2>
      <ul>
        <li><strong>Dados da sua conta</strong> (nome, e-mail, acessos): nós decidimos como são usados. Pela lei, somos o controlador.</li>
        <li><strong>Dados que a empresa lança nas obras</strong> (trabalhadores, clientes, fornecedores, fotos): quem decide é a empresa. Ela é a controladora, e nós só guardamos e processamos os dados para ela, como operador.</li>
      </ul>
      <p>Se você trabalha em uma obra e quer ver, corrigir ou apagar algo a seu respeito, fale primeiro com a empresa. Se procurar a gente, encaminhamos o pedido a ela.</p>

      <h2>2. O que guardamos</h2>
      <ul>
        <li><strong>Conta:</strong> nome, e-mail, empresa e perfil de acesso. A senha é guardada embaralhada, de um jeito que nem nós conseguimos ler.</li>
        <li><strong>Equipe da obra:</strong> nome, função, telefone (se a empresa preencher), valor da diária, dias trabalhados, pagamentos e vales.</li>
        <li><strong>Obra:</strong> endereço, prazos, compras, notas, contas, gastos, fornecedores, ferramentas e diário. A nota pode trazer o CNPJ ou o CPF de quem vendeu. Também guardamos quem fez os lançamentos e quando.</li>
        <li><strong>Fotos do diário:</strong> podem mostrar pessoas. O local e os dados do aparelho gravados na foto são retirados antes de guardar.</li>
        <li><strong>Assistente:</strong> suas perguntas e as respostas.</li>
        <li><strong>Segurança:</strong> registro de entradas, tentativas com senha errada, convites e mudanças de acesso. O endereço de internet (IP) é usado por pouco tempo para barrar tentativas em excesso.</li>
        <li><strong>Avisos no celular:</strong> se você ligar, o endereço que o seu navegador cria para receber avisos.</li>
      </ul>
      <p>Não pedimos CPF nem documentos dos trabalhadores, nem dados de saúde ou bancários. Evite escrever esse tipo de informação no diário e nas observações.</p>

      <h2>3. Para que usamos</h2>
      <ul>
        <li>Para o sistema funcionar e cumprir o que combinamos nos <Link href="/termos">Termos de uso</Link> (execução de contrato).</li>
        <li>Para proteger as contas, evitar abuso e corrigir falhas (legítimo interesse).</li>
        <li>Para mandar avisos no celular, só se você ligar (consentimento). Dá para desligar na página Conta.</li>
        <li>Para cumprir a lei ou ordem de autoridade, quando for obrigatório.</li>
      </ul>

      <h2>4. Com quem dividimos</h2>
      <p>Só com as empresas que fazem o sistema funcionar:</p>
      <ul>
        <li><strong>Vercel:</strong> hospeda o site e, por isso, recebe o endereço de internet (IP) de quem acessa.</li>
        <li><strong>Supabase:</strong> guarda o banco de dados e as fotos.</li>
        <li><strong>OpenAI:</strong> só quando a inteligência artificial está ligada e alguém pergunta ao assistente ou envia foto ou PDF de nota para leitura. No assistente, ela recebe a pergunta, as mensagens anteriores da mesma conversa, o nome e o perfil de quem perguntou e os dados da obra necessários para responder, que podem incluir valores, fornecedores e nomes escritos no diário ou nas descrições. Na leitura de nota, recebe o arquivo inteiro, com os dados de quem vendeu e de quem comprou que estiverem nele; nós não guardamos esse arquivo. Nos dois casos vai também um código que não mostra quem você é. Pedimos que não guarde a conversa para consulta posterior, mas ela pode reter registros por um período limitado para evitar abuso, segundo as próprias regras.</li>
        <li><strong>Apple, Google, Microsoft ou Mozilla:</strong> entregam os avisos no celular, para quem ligou.</li>
      </ul>
      <p>Também podemos entregar dados a autoridades quando a lei obrigar.</p>

      <h2>5. Dados fora do Brasil</h2>
      <p>O site e o banco de dados ficam em servidores nos <strong>Estados Unidos</strong>, e a OpenAI também processa dados fora do Brasil. Os dados são enviados para lá, com conexão criptografada, porque é onde o serviço que você contratou funciona.</p>

      <h2>6. Por quanto tempo</h2>
      <ul>
        <li><strong>Obras, diários e fotos:</strong> até a empresa apagar ou a conta ser encerrada. Excluir a obra apaga também os diários, as fotos, os pagamentos e a equipe dela.</li>
        <li><strong>Conta de cada pessoa, conversas com o assistente, convites e registros de segurança:</strong> enquanto a conta da empresa existir. Quem perde o acesso é bloqueado, não apagado. Para apagar antes, peça pelo contato desta página.</li>
        <li><strong>Entrada no sistema:</strong> vence em 14 dias, e você precisa entrar de novo.</li>
        <li><strong>Contagem de tentativas, com IP ou e-mail:</strong> apagada pela limpeza diária, em geral em até 2 dias.</li>
        <li><strong>Registro de tentativa de entrar com e-mail que não tem conta (sem guardar o e-mail):</strong> cerca de 30 dias.</li>
        <li><strong>Depois que a conta é apagada:</strong> cópias de segurança e registros técnicos dos fornecedores podem levar mais algum tempo para sumir. Também podemos guardar o que a lei obrigar.</li>
      </ul>

      <h2>7. O que fica no seu aparelho</h2>
      <ul>
        <li>Um cookie que mantém você conectado e outro que lembra o tema claro ou escuro. Nenhum serve para anúncio.</li>
        <li>Os diários e as fotos que você registra, até serem enviados. Se você sair antes do envio, eles continuam no aparelho.</li>
        <li>A lista de obras para usar sem sinal e a sua escolha sobre os avisos.</li>
      </ul>

      <h2>8. Como protegemos</h2>
      <p>Usamos conexão criptografada, separação dos dados de cada empresa dentro do próprio banco, limite de tentativas de senha e perfis que escondem valores de quem é do campo. Ainda assim, nenhum sistema é totalmente seguro. Se houver um incidente que possa causar risco ou dano relevante a você, avisaremos você e a Autoridade Nacional de Proteção de Dados (ANPD).</p>

      <h2>9. Seus direitos</h2>
      <p>Você pode pedir para confirmar se temos dados seus, ver, corrigir, receber uma cópia ou apagar, saber com quem dividimos, se opor a um uso e retirar o consentimento. Escreva para <Contato r={r} />. Podemos pedir uma confirmação de que é você mesmo. Respondemos em até 15 dias. Você também pode reclamar à ANPD.</p>

      <h2>10. Crianças e adolescentes</h2>
      <p>O sistema é para uso profissional por maiores de 18 anos. Não cadastre dados de menores.</p>

      <h2>11. Mudanças</h2>
      <p>Se esta política mudar, a data no começo da página muda junto. Mudança importante é avisada no sistema ou por e-mail antes de valer.</p>
    </>
  )
}
