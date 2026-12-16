"use strict";
/*
 * /hidra/termos — Termos de Uso e Política de Privacidade do HIDRA Security (dono, 16 Dez 2026: botão TERMOS ao
 * lado do LIBERAR/ATIVAR no launcher; clicar em LIBERAR/ATIVAR é o aceite, registrado na auditoria com a VERSAO).
 * O texto descreve só o que o app e o site fazem hoje (src/hidra-ac.js, hidra-cofre.js, hidra-virustotal.js,
 * hidra-painel.js). Mudou o que o app coleta, o tempo de guarda ou o painel? Atualize aqui e suba a VERSAO.
 * Revisão por advogado recomendada antes de vender em escala.
 */
const c=require("./index");
const VERSAO="16 Dez 2026";

function termsPage(){
  const body=`<main class="bh-sec bh-sec-doc">
  <article class="bh-sec-terms">
    <span class="bh-sec-kicker">HIDRA Security · anti-cheat</span>
    <h1>Termos de Uso e Política de Privacidade</h1>
    <p class="bh-sec-ver">Versão de ${VERSAO}. Ao clicar em <b>LIBERAR</b> ou <b>ATIVAR</b> no launcher BLACK HOLE, ou ao conectar o HIDRA Security, você declara que leu, entendeu e aceita estes termos.</p>

    <nav class="bh-sec-toc" aria-label="Seções"><ol>
      <li><a href="#resumo">Resumo</a></li><li><a href="#quem">Quem somos e quem decide</a></li><li><a href="#o-que">O que o HIDRA faz no seu PC</a></li>
      <li><a href="#dados">Dados coletados</a></li><li><a href="#uso">Para que usamos</a></li><li><a href="#quem-ve">Quem vê</a></li>
      <li><a href="#guarda">Por quanto tempo</a></li><li><a href="#direitos">Seus direitos</a></li><li><a href="#regras">Regras de uso</a></li>
      <li><a href="#ban">Alertas e banimentos</a></li><li><a href="#org">Campeonatos de terceiros</a></li><li><a href="#garantia">Garantias e responsabilidade</a></li>
      <li><a href="#menores">Menores de idade</a></li><li><a href="#geral">Disposições gerais</a></li>
    </ol></nav>

    <section id="resumo"><h2>1. Resumo em poucas linhas</h2><ul>
      <li>O HIDRA Security é um anti-cheat. Enquanto está ligado, ele <b>olha o seu PC</b> (programas, janelas, drivers, arquivos e a tela) para achar trapaça.</li>
      <li>Ele <b>tira prints da sua tela</b> durante a partida e manda para o site. O organizador do campeonato vê esses prints.</li>
      <li>Usar é <b>voluntário</b>: você só instala se quiser jogar um campeonato que exige o anti-cheat. Sem ele, o organizador pode não deixar você jogar.</li>
      <li>Você pode <b>desligar e desinstalar quando quiser</b> e pedir para apagar seus dados.</li>
      <li>Trapacear, burlar, mexer no app ou passar seu código para outra pessoa leva a <b>banimento</b>.</li>
      <li>Nada aqui tira direitos que a lei brasileira te garante.</li>
    </ul></section>

    <section id="quem"><h2>2. Quem somos e quem decide</h2>
      <p><b>BLACK HOLE</b> (blackholecup.com.br) desenvolve e opera o HIDRA Security, o launcher e o site. Para a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018), a BLACK HOLE é a <b>controladora</b> dos dados que o app coleta e guarda.</p>
      <p>Quando você entra num campeonato com o código de um <b>organizador</b> (dono do campeonato que usa o painel Hidra Controle), esse organizador passa a ver os seus dados do campeonato (seção 6) e <b>decide sozinho</b> sobre o campeonato dele: quem joga, quem é banido dele, premiação e regras. O organizador responde pelo uso que fizer do que vê no painel.</p>
      <p>Contato para tudo sobre estes termos e seus dados: abra um ticket no Discord oficial da BLACK HOLE.</p>
    </section>

    <section id="o-que"><h2>3. O que o HIDRA faz no seu PC</h2><ul>
      <li>Roda no Windows <b>com permissão de administrador</b> (você confirma ao instalar), fica na bandeja e manda sinais para o site enquanto está ligado.</li>
      <li>Confere os <b>programas abertos, janelas, drivers e bibliotecas (DLLs)</b> carregados e compara com listas de trapaças conhecidas.</li>
      <li>Confere <b>arquivos recentes</b> do PC (pastas como Downloads, Área de Trabalho e Temp, registros do Windows de programas executados, lixeira e logs de jogo) para achar sinais de trapaça usada ou apagada.</li>
      <li>Tira <b>prints da tela</b> de tempos em tempos e quando algo suspeito aparece.</li>
      <li>Pode fazer o <b>teste de menu</b>: com o jogo aberto, aperta teclas usadas para abrir menus de trapaça e compara a tela antes e depois.</li>
      <li>Se acha um programa suspeito, pode <b>mandar uma cópia desse arquivo</b> (o programa, não seus documentos ou fotos) para análise no cofre da BLACK HOLE.</li>
      <li><b>Não</b> lê suas senhas, mensagens, conversas, e-mails nem o conteúdo dos seus documentos. <b>Não</b> grava o microfone nem a câmera. <b>Não</b> muda arquivos do jogo nem do Windows.</li>
    </ul></section>

    <section id="dados"><h2>4. Dados coletados</h2><ul>
      <li><b>Conta:</b> identificação e nome da sua conta do Discord (pelo login).</li>
      <li><b>PC:</b> nome do PC, versão do Windows, processador, placa de vídeo, memória, discos, monitores, placa-mãe e identificadores de hardware (para reconhecer o mesmo PC e barrar banidos que trocam de conta), versão do app, endereço IP, uso de VPN e contas de jogo ligadas no PC (ex.: Steam).</li>
      <li><b>Estado do anti-cheat:</b> quando ligou e desligou, serviços do Windows que ele precisa e se ficaram rodando, jogo aberto.</li>
      <li><b>Achados:</b> nomes e caminhos de programas, janelas, drivers e arquivos suspeitos, a impressão digital (SHA-256) desses arquivos e, se pedido, a cópia do arquivo suspeito.</li>
      <li><b>Prints da tela</b> (podem mostrar o que estiver na tela no momento, inclusive outras janelas).</li>
      <li><b>Relatório de verificação</b> (telagem) com a lista de programas executados e arquivos recentes descritos na seção 3.</li>
    </ul></section>

    <section id="uso"><h2>5. Para que usamos (e com que base na LGPD)</h2><ul>
      <li>Achar e provar trapaça e proteger os campeonatos e os outros jogadores (legítimo interesse e prevenção à fraude, art. 7º, IX, e o seu <b>consentimento</b>, art. 7º, I, dado ao clicar em LIBERAR/ATIVAR).</li>
      <li>Cumprir as regras dos campeonatos em que você entrou (execução do contrato, art. 7º, V).</li>
      <li>Guardar a prova de banimentos e se defender em reclamação ou processo (exercício regular de direitos, art. 7º, VI).</li>
      <li>Melhorar a detecção (nomes e impressões digitais de trapaças viram regras para todos).</li>
      <li><b>Não vendemos</b> seus dados e não usamos para propaganda.</li>
    </ul>
      <p>A impressão digital (SHA-256) de programas suspeitos pode ser consultada no VirusTotal. O arquivo em si <b>não</b> é enviado para lá. Nomes e impressões digitais de trapaças (nunca seus dados pessoais) podem ser compartilhados com outros anti-cheats e organizações parceiras.</p>
      <p>Os dados ficam em servidores contratados pela BLACK HOLE, que podem ficar fora do Brasil, com as proteções da LGPD (art. 33).</p>
    </section>

    <section id="quem-ve"><h2>6. Quem vê os seus dados</h2><ul>
      <li><b>Equipe da BLACK HOLE</b> responsável pelo anti-cheat. Cada vez que alguém abre um print ou relatório, fica registrado.</li>
      <li><b>O organizador do campeonato</b> em que você entrou com código: vê seu nome do Discord, se o anti-cheat está ligado, os alertas e os prints tirados <b>depois que você entrou</b> no campeonato dele, por até <b>24 horas</b>. Ele não vê seus relatórios de arquivos nem seus dados de outros campeonatos.</li>
      <li>Autoridades, quando a lei ou um juiz mandar.</li>
    </ul></section>

    <section id="guarda"><h2>7. Por quanto tempo guardamos</h2><ul>
      <li>Prints: até <b>7 dias</b>.</li>
      <li>Alertas leves: até 7 dias. Alertas médios e graves não confirmados: até <b>60 dias</b>.</li>
      <li>Quando um banimento é confirmado, a prova (alertas, prints e arquivos ligados a ele) fica guardada <b>enquanto o banimento durar</b> e pelo prazo em que alguém puder reclamar dele na Justiça.</li>
      <li>Dados da conta e do PC: enquanto você usar o HIDRA, e depois só o necessário para barrar banidos e cumprir a lei.</li>
    </ul></section>

    <section id="direitos"><h2>8. Seus direitos</h2>
      <p>Pela LGPD (art. 18) você pode pedir: confirmar se tratamos seus dados, ver uma cópia, corrigir, apagar o que não for mais necessário, saber com quem compartilhamos e <b>retirar o consentimento</b>. Peça por ticket no Discord oficial. Respondemos em até 15 dias.</p>
      <p>Retirar o consentimento ou desinstalar o app não apaga a prova de um banimento já confirmado e impede você de jogar os campeonatos que exigem o anti-cheat. Você também pode reclamar na Autoridade Nacional de Proteção de Dados (ANPD).</p>
    </section>

    <section id="regras"><h2>9. Regras de uso: é proibido</h2><ul>
      <li>Usar, ter aberto ou tentar usar qualquer trapaça, macro proibida, programa de mira, de parede (wallhack), de velocidade ou que dê vantagem.</li>
      <li>Desligar, pausar, esconder, enganar ou atrapalhar o HIDRA durante a partida; usar máquina virtual, emulador, outro PC ou outra conta para fugir dele.</li>
      <li>Copiar, descompilar, fazer engenharia reversa, modificar, revender ou distribuir o app ou o launcher.</li>
      <li>Passar seu código de conectar para outra pessoa, jogar na conta de outro ou deixar outro jogar na sua.</li>
      <li>Atacar, sobrecarregar ou tentar invadir o site, o launcher ou os servidores.</li>
    </ul>
      <p>O código do organizador é de uso único e serve só para você. O código de conectar o app que aparece no launcher é <b>só seu</b>: não mande para ninguém, nem para o organizador.</p>
    </section>

    <section id="ban"><h2>10. Alertas e banimentos</h2><ul>
      <li>Alerta <b>não é prova</b>. O HIDRA nunca bane sozinho por alerta comum: uma pessoa confere antes.</li>
      <li><b>Banimento do campeonato</b>: decidido pelo organizador, vale só para o campeonato dele.</li>
      <li><b>Banimento do HIDRA</b>: decidido pela equipe da BLACK HOLE quando a trapaça é confirmada. Vale para todos os campeonatos que usam o HIDRA, para a conta e para o PC (inclusive contas novas no mesmo PC).</li>
      <li>Você pode <b>contestar</b> por ticket no Discord oficial. A equipe revê a prova e responde.</li>
      <li>Quem foi banido por trapaça perde vagas, prêmios e inscrições ligados ao campeonato, conforme as regras de cada campeonato, sem que isso gere dever de indenizar pela BLACK HOLE.</li>
    </ul></section>

    <section id="org"><h2>11. Campeonatos de terceiros</h2>
      <p>Campeonatos criados por organizadores no Hidra Controle <b>não são da BLACK HOLE</b>. A BLACK HOLE fornece só a ferramenta de anti-cheat. Inscrição, regras, horários, resultados, prêmios e pagamentos desses campeonatos são responsabilidade do organizador. Problemas com eles devem ser resolvidos com o organizador.</p>
      <p>O organizador se compromete a usar o painel só para o campeonato dele, não copiar nem divulgar prints ou dados dos jogadores fora do campeonato e respeitar a LGPD. Organizador que abusar perde o acesso, sem reembolso, e responde pelo que fizer.</p>
    </section>

    <section id="garantia"><h2>12. Garantias e responsabilidade</h2><ul>
      <li>Nenhum anti-cheat pega 100% das trapaças. O HIDRA é fornecido <b>como está</b>, sem garantia de que todo trapaceiro será pego ou de que não haverá alerta errado.</li>
      <li>O HIDRA não é afiliado a nenhuma empresa de jogo e não substitui o anti-cheat do próprio jogo. Não respondemos pelas regras ou punições das empresas de jogos.</li>
      <li>Faça backup dos seus arquivos importantes, como com qualquer programa que roda como administrador.</li>
      <li>Na medida que a lei permite, a BLACK HOLE não responde por danos indiretos, lucros cessantes, perda de partidas, de prêmios ou de dados, nem por decisões dos organizadores. Isso não afasta direitos do consumidor que a lei garante.</li>
    </ul></section>

    <section id="menores"><h2>13. Menores de idade</h2>
      <p>Se você tem menos de 18 anos, só use o HIDRA com a autorização do seu pai, mãe ou responsável, que deve ler estes termos com você. Menores de 12 anos não podem usar. Ao clicar em LIBERAR/ATIVAR, você declara ter 18 anos ou mais, ou ter essa autorização.</p>
    </section>

    <section id="geral"><h2>14. Disposições gerais</h2><ul>
      <li>Podemos mudar estes termos. A versão nova aparece aqui com a data, e vale a partir do próximo LIBERAR/ATIVAR. Mudança grande é avisada no Discord oficial.</li>
      <li>Seu aceite fica registrado (conta, data, hora e versão destes termos).</li>
      <li>Se alguma parte destes termos for considerada inválida, o resto continua valendo.</li>
      <li>Vale a lei brasileira. Para o consumidor, o foro é o do domicílio dele.</li>
    </ul></section>
  </article>
</main>`;
  return c.page({title:"Termos do HIDRA Security",description:"Termos de Uso e Política de Privacidade do HIDRA Security, o anti-cheat da BLACK HOLE.",body,styles:["security.css"]});
}
module.exports={termsPage,VERSAO};
