import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Contato, Quem } from '@/componentes/textos'
import { data } from '@/lib/formato'
import { responsavel, VERSAO_TEXTOS } from '@/lib/responsavel'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Termos de uso' }

export default function Termos() {
  const r = responsavel()
  if (!r) notFound()
  return (
    <>
      <h1>Termos de uso</h1>
      <p className="suave">Valem a partir de {data(VERSAO_TEXTOS)}.</p>
      <p>O Obra Certa é um sistema para organizar obras: diário, materiais, dinheiro, equipe e prazo. Quem oferece o serviço é <Quem r={r} />. Ao criar uma conta ou aceitar um convite, você concorda com estas regras.</p>

      <h2>1. Sua conta</h2>
      <ul>
        <li>Para criar uma conta, você precisa ter 18 anos ou mais e poder responder pela empresa ou pela obra que cadastrar.</li>
        <li>Use o seu próprio e-mail e dados verdadeiros. Não cadastre o e-mail de outra pessoa.</li>
        <li>Cada pessoa usa o próprio acesso. Guarde a sua senha e avise a gente se achar que alguém entrou na sua conta.</li>
        <li>Quem administra a conta decide quem entra, o que cada pessoa vê e quando o acesso termina.</li>
      </ul>

      <h2>2. O que você coloca no sistema</h2>
      <ul>
        <li>Os dados das suas obras são seus. Nós só os usamos para o sistema funcionar, dar suporte e manter a segurança.</li>
        <li>Quem administra a conta pode baixar uma cópia em planilha, confirmando a senha. Não vão na planilha as fotos, as conversas com o assistente nem os acessos da equipe.</li>
        <li>Você responde pelo que lança e por poder lançar. Isso inclui dados e fotos de trabalhadores, clientes e fornecedores: avise essas pessoas e registre só o necessário para a obra.</li>
      </ul>

      <h2>3. O que não pode</h2>
      <ul>
        <li>Usar o sistema para algo ilegal ou para prejudicar outra pessoa.</li>
        <li>Tentar ver dados de outra empresa, derrubar o serviço ou passar por cima dos limites.</li>
        <li>Criar contas em massa ou usar robôs para isso.</li>
        <li>Guardar conteúdo que não tem relação com obras.</li>
      </ul>
      <p>Se isso acontecer, podemos limitar, suspender ou encerrar a conta. Quando não houver risco para outras pessoas ou para o serviço, avisamos antes.</p>

      <h2>4. Previsões, cálculos e assistente são estimativas</h2>
      <ul>
        <li>Datas de entrega, custos finais, quantidades de material e dicas são contas feitas com o que foi lançado. Podem errar, principalmente se faltar informação.</li>
        <li>O assistente e a leitura de notas usam inteligência artificial, que também erra. Confira antes de comprar, pagar ou assinar.</li>
        <li>O sistema não substitui engenheiro, arquiteto, contador ou advogado. Decisão sobre estrutura, segurança e projeto é do responsável técnico.</li>
        <li>Os recibos e controles de diária ajudam na organização. Eles não substituem as obrigações trabalhistas, fiscais e previdenciárias da sua empresa.</li>
      </ul>

      <h2>5. Preço e limites</h2>
      <ul>
        <li>Hoje, criar e usar uma conta é gratuito.</li>
        <li>Contas novas têm limites, por exemplo, de obras, fotos, registros por dia e perguntas à inteligência artificial. Os limites podem mudar para manter o serviço funcionando para todos.</li>
        <li>Se um dia houver planos pagos, avisamos com pelo menos 30 dias de antecedência. Ninguém será cobrado sem concordar antes.</li>
      </ul>

      <h2>6. Funcionamento</h2>
      <ul>
        <li>Trabalhamos para o sistema ficar no ar e os dados ficarem seguros, mas ele pode parar para manutenção ou por falha nossa ou de fornecedores.</li>
        <li>Baixe a cópia dos dados com frequência, pelo menos uma vez por mês, e guarde fora do sistema os documentos que você é obrigado a manter.</li>
        <li>Respondemos pelos danos que causarmos, na forma da lei. Não respondemos por decisões tomadas só com base em estimativas, por dados lançados errados nem pelo uso da conta por alguém a quem você deu acesso.</li>
        <li>Nada aqui tira direitos que a lei garante a você, inclusive como consumidor.</li>
      </ul>

      <h2>7. Encerrar a conta</h2>
      <p>Você pode parar de usar quando quiser. Para apagar a conta da empresa e tudo o que há nela, quem administra a conta pede pelo contato abaixo. Baixe a cópia antes: depois de apagado, não dá para recuperar. Se um dia encerrarmos o serviço, avisamos com pelo menos 30 dias de antecedência para você baixar os seus dados.</p>

      <h2>8. Mudanças nestes termos</h2>
      <p>Podemos atualizar estes termos, e a data no começo da página mostra a versão. Se a mudança for importante, avisamos no sistema ou por e-mail antes de ela valer. Se você não concordar, pode encerrar a conta.</p>

      <h2>9. Lei e contato</h2>
      <p>Valem as leis do Brasil. Dúvidas, pedidos e reclamações: <Contato r={r} />. Para saber como cuidamos dos dados pessoais, leia a <Link href="/privacidade">Política de privacidade</Link>.</p>
    </>
  )
}
