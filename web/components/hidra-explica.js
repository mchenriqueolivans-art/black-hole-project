"use strict";
/*
 * Explicação simples de cada tipo de aviso do Hidra AC (Fase 3 / aba de avisos, dono 2026-12-05).
 * Para cada código: força da prova (forte, média, fraca), o que é, quando pode ser inocente e o que fazer.
 * Usada no cartão do alerta ("Entender este aviso") e no Manual da staff (/admin/hidra/manual).
 * Texto curto e sem termo técnico: quem lê é a staff do campeonato, não programador.
 */
const {html:h}=require("../../src/security");

// [força, o que é, quando pode ser inocente, o que fazer]
const EXPLAIN={
  // ---- cheat reconhecido -------------------------------------------------------------------------
  HASH_MATCH:["forte","Arquivo idêntico a um cheat já conhecido (mesma impressão digital).","Não tem: é o mesmo arquivo do cheat.","Marque É cheat. O cofre guarda uma cópia como prova."],
  PE_PROFILE_MATCH:["forte","Programa igual a um cheat cadastrado (mesmo perfil de arquivo).","Muito raro.","Marque É cheat e confira o arquivo no Cofre."],
  FINGERPRINT_NEAR:["forte","Programa quase igual a um cheat conhecido (o cheat foi recompilado para fugir).","Versão nova de um programa legítimo parecido.","Peça o arquivo para o Cofre e confira antes de banir."],
  MODULE_MATCH:["forte","Uma DLL de cheat estava dentro do jogo.","Quase nunca.","Marque É cheat e guarde a prova."],
  DRIVER_MATCH:["forte","Um driver (peça que roda dentro do Windows) com nome de cheat estava carregado.","Driver de mouse ou RGB com nome parecido.","Veja o nome e a pasta em Detalhes. Se for de cheat, É cheat."],
  CHEAT_PANEL:["forte","Um painel de cheat apareceu na tela.","Menu parecido de outro programa.","Veja o print. Se for menu de cheat, É cheat."],
  AMCACHE_MATCH:["forte","O Windows registra que um cheat rodou neste PC.","Rodou há muito tempo, antes do campeonato.","Veja a data em Detalhes. Recente pesa muito."],
  PCA_MATCH:["forte","O Windows lembra que um cheat rodou e depois foi apagado.","Arquivo com o mesmo nome por acaso.","Veja o horário. Perto da partida é prova forte."],
  PROCESS_MATCH:["media","Um programa com nome de cheat conhecido estava aberto.","Programa com nome parecido.","Veja a pasta em Detalhes e o print. Se for cheat, É cheat."],
  WINDOW_MATCH:["media","Uma janela com título de cheat estava aberta.","Vídeo ou página do navegador com esse nome no título.","Veja o print. Navegador ou YouTube: descarte."],
  STRING_MATCH:["media","Um programa tem texto de cheat dentro dele.","Ferramenta de mod ou de jogo.","Peça o arquivo para o Cofre e confira."],
  CHEAT_FILE_NAME:["media","Tem um arquivo com nome de cheat no PC.","Arquivo antigo, baixado e nunca usado.","Pesa se ele rodou (Prefetch, BAM, PCA). Peça o arquivo para o Cofre."],
  PREFETCH_MATCH:["media","O Windows registra que um programa com nome de cheat rodou nas últimas 24 h.","Programa com nome parecido.","Veja o horário. Se rodou durante a partida, pesa muito."],
  BAM_MATCH:["media","O Windows registra que um programa com nome de cheat rodou nas últimas 24 h.","Programa com nome parecido.","Veja o horário. Se rodou durante a partida, pesa muito."],
  MASQUERADE:["forte","Um programa se disfarça com o nome de um programa do Windows, fora da pasta certa.","Muito raro.","Veja a pasta em Detalhes. Fora do lugar é suspeito forte."],
  INJECTOR_IMPORTS:["media","Um programa tem as funções típicas de injetar código em outro (injetor).","Ferramentas de mod e alguns overlays.","Veja o nome e a pasta. Desconhecido em Downloads ou Temp pesa muito."],
  MODULE_SUSPICIOUS_DIR:["media","Uma DLL de pasta estranha (Temp, Downloads) estava dentro do jogo.","Overlay do Discord, OBS ou gravador.","Veja o nome da DLL. Programa conhecido: descarte e use Não avisar mais."],
  GAME_HANDLE_ACCESS:["media","Um programa abriu acesso à memória do jogo.","Discord, OBS, gravador ou antivírus.","Veja o programa. Desconhecido pesa muito."],
  WINDOW_HIDDEN_FROM_CAPTURE:["forte","Uma janela aparece na tela mas some do print.","Gerenciador de senha ou app com tela protegida.","Veja qual programa. Por cima do jogo é muito suspeito."],
  OVERLAY_WINDOW:["media","Uma janela transparente estava por cima do jogo.","Discord, Steam, NVIDIA, MSI Afterburner, OBS.","Veja o programa. Conhecido: descarte e use Não avisar mais."],
  MENU_PROBE:["media","O Hidra apertou as teclas de abrir menu de cheat e algo apareceu.","Menu do próprio jogo ou do Discord.","Veja o print de cada tecla. Menu de cheat é É cheat."],
  RULE_MATCH:["media","Uma regra da staff juntou sinais fracos e disparou.","Depende da regra.","Veja em Detalhes quais sinais entraram."],
  REPORT_FLAG:["media","A telagem (varredura do PC) achou algo.","Muita coisa da telagem é normal: instaladores e pasta Temp.","Abra Detalhes e veja o item. Normal: descarte."],
  // v1.19: pistas novas (nenhuma bane sozinha).
  PE_STAMP_MATCH:["media","Programa com a mesma data e hora de compila\u00e7\u00e3o de uma fam\u00edlia de cheat salva no Cofre.","Coincid\u00eancia ou outro programa do mesmo autor.","Pe\u00e7a o arquivo ao Cofre e compare. Sozinho n\u00e3o bane."],
  DATA_USAGE_MATCH:["media","Um programa com nome de cheat conhecido usou a internet neste PC (Uso de dados do Windows).","Programa com nome parecido.","Veja a pasta e se o arquivo ainda existe. Junto com outros avisos pesa mais."],
  DATA_USAGE_GONE:["fraca","Um programa que j\u00e1 foi apagado usou a internet neste PC (Uso de dados do Windows).","Instalador ou atualizador que se apaga sozinho.","S\u00f3 pesa junto com as outras pistas (nome sem sentido, pasta Downloads, data de fam\u00edlia)."],
  RANDOM_NAME_EXE:["fraca","Programa com nome de letras sem sentido, t\u00edpico de loader de cheat.","Instaladores e atualizadores tempor\u00e1rios.","S\u00f3 pesa junto com as outras pistas listadas."],
  ELEVATED_PROCESS:["fraca","Um programa estranho rodava como administrador.","Muitos programas pedem administrador.","Só pesa junto com outros avisos."],
  // ---- hardware e entrada ------------------------------------------------------------------------
  DEVICE_MATCH:["forte","Um aparelho de cheat de hardware estava plugado (Cronus, KMBox, placa DMA).","Controle comum com chip parecido.","Veja o nome do aparelho. Confirmado é É cheat."],
  INPUT_DEVICE_CLONE:["forte","Dois aparelhos idênticos (clone de mouse), típico de KMBox.","Dois mouses iguais de verdade.","Pergunte ao jogador quais são."],
  EMULATOR_REG_CHANGED:["forte","Instalaram um mouse ou teclado falso (emulador).","Alguns programas de macro.","Pergunte. Durante a partida é suspeito forte."],
  INPUT_SECOND_DEVICE:["media","Um segundo mouse ou teclado mexe junto com o principal.","Mesa digitalizadora ou controle.","Pode ser Cronus ou KMBox. Pergunte."],
  INPUT_INJECTED:["media","O mouse ou teclado está sendo mexido por um programa, não pela mão.","Macro de mouse gamer, AutoHotkey, acesso remoto.","Veja o programa. Durante a partida é suspeito."],
  INPUT_REGULARITY:["media","Mira com movimento regular demais (parece robô).","Mouse com macro ou sensibilidade travada.","Pesa junto com outros avisos."],
  DEVICE_MULTIPLE_MICE:["media","Mais de 2 mouses ligados.","Notebook com touchpad, mouse e mesa digitalizadora.","Pergunte quais são."],
  DEVICE_CONNECTED:["fraca","Um aparelho USB foi plugado durante a partida.","Fone, pendrive ou controle.","Só pesa junto com outros avisos."],
  DEVICE_REMOVED:["fraca","Um aparelho USB foi tirado durante a partida.","Fone, pendrive ou controle.","Só pesa junto com outros avisos."],
  // ---- o próprio Hidra -----------------------------------------------------------------------------
  APP_CLOSED_IN_GAME:["forte","O Hidra foi fechado com o jogo aberto.","Fechou sem querer.","Peça para abrir de novo. Na partida: pause e converse."],
  APP_CLOSED_IN_REVIEW:["forte","O Hidra foi fechado durante a análise escondida.","Não sabia da análise e fechou.","Fugiu da análise: pesa muito."],
  APP_SILENT_IN_REVIEW:["forte","O Hidra caiu durante a análise escondida.","Internet ou PC caiu.","Pesa muito. Converse com o jogador."],
  APP_OFFLINE_IN_MATCH:["forte","O Hidra sumiu depois que a senha da sala saiu.","Internet ou PC caiu.","Pause e confirme. Repetiu: está jogando sem vigia."],
  APP_SUSPENDED:["forte","O processo do Hidra foi congelado.","Quase nunca.","Tentativa de burla. Chame o jogador."],
  APP_UNOFFICIAL:["forte","O Hidra do PC não é a versão oficial (foi modificado).","Versão de desenvolvimento.","Peça para reinstalar pelo site. Repetiu: burla."],
  APP_TRACE_MISSING:["forte","O registro da sessão do Hidra foi apagado.","Quase nunca.","Apagou rastro: suspeito."],
  DEBUGGER:["forte","Alguém está mexendo por dentro do Hidra (depurador).","Só programador faz isso.","Tentativa de burla. Chame o jogador."],
  SELF_TAMPER:["forte","Os arquivos do Hidra foram alterados.","Atualização interrompida (raro).","Peça para reinstalar pelo site. Repetiu: burla."],
  DEVICE_MISMATCH:["forte","O sinal veio de outro PC usando o mesmo cadastro.","Trocou de PC sem conectar de novo.","Peça para conectar de novo. Repetiu: burla."],
  AUTO_BAN_HELD:["forte","O Hidra teria banido sozinho (arquivo Hacker confirmado), mas o modo piloto segurou.","Arquivo marcado errado.","Confira o arquivo. Se for cheat, bana pela página do jogador."],
  VM_DETECTED:["forte","O Hidra está rodando numa máquina virtual.","Ninguém joga campeonato em máquina virtual.","A senha da sala não sai para ela. Peça para rodar no PC de verdade."],
  APP_KILLED:["media","O Hidra foi encerrado à força (Gerenciador de Tarefas).","Travou e o jogador fechou.","Na partida pesa. Pergunte o que houve."],
  APP_SILENT_IN_GAME:["media","O Hidra parou de responder com o jogo aberto.","Internet caiu ou PC travou.","Peça um print e veja se volta."],
  APP_DISCONNECTED:["media","O jogador desconectou o PC do Hidra.","Trocou de PC.","Na partida pesa."],
  APP_UPLOAD_LOSS:["media","Os prints não estão chegando ao site.","Internet ruim.","Na partida, peça para conferir a internet. Repetiu: pode estar bloqueando."],
  GAME_NOT_SEEN:["media","A senha da sala saiu e o jogo não abriu no PC do Hidra.","Nome do .exe do jogo errado no cadastro.","Confira o .exe em Assinaturas. Jogo aberto em outro PC: está sem vigia."],
  APP_CLOSED:["fraca","O Hidra foi fechado pelo menu, sem jogo aberto.","Acabou de jogar e fechou.","Veja o que veio na abertura seguinte (arquivo apagado, rastro limpo). Antes da partida: peça para abrir."],
  HEARTBEAT_GAP:["fraca","O Hidra ficou um tempo sem falar com o site.","Internet caiu.","Na partida pesa um pouco."],
  NOT_ADMIN:["fraca","O Hidra abriu sem administrador e enxerga menos.","O jogador clicou Não no aviso do Windows.","Peça para abrir de novo e clicar Sim."],
  APP_CRASHED:["fraca","O Hidra travou por erro do próprio app.","Erro do app.","Avise o dono se repetir."],
  APP_FLOOD:["fraca","O app mandou dados demais.","Erro do app.","Avise o dono se repetir."],
  // ---- rastros e Windows -------------------------------------------------------------------------
  CLEANUP_BURST:["forte","Rastros estão sendo apagados agora.","Limpador automático do PC.","Na partida ou na análise é suspeito forte."],
  USB_PANIC:["forte","Cabo ou pendrive puxado logo antes do Hidra cair.","Coincidência.","Típico de cheat em pendrive. Chame o jogador."],
  DEADMAN_TRIGGER:["forte","O PC tem um gatilho de pânico (atalho que fecha ou apaga tudo).","Raro.","Suspeito forte."],
  SERVICE_THREADS_SUSPENDED:["forte","Um serviço obrigatório foi congelado para fingir que está rodando.","Quase nunca.","Burla de propósito. Pesa muito."],
  SERVICE_TURNED_OFF_DURING_RUN:["media","Um serviço obrigatório foi desligado com o Hidra aberto.","Otimizador rodando sozinho.","Durante a partida pesa muito. Pergunte."],
  SERVICE_STOPPED:["media","Um serviço do Windows que o campeonato exige estava parado.","Otimizador de PC que desliga serviços.","O Hidra religa sozinho. Peça para não usar esse otimizador."],
  SERVICE_DISABLED:["media","Um serviço exigido estava desativado (não liga sozinho).","Otimizador de PC.","O Hidra religa sozinho. Peça para não usar esse otimizador."],
  PREFETCH_EMPTY:["media","O registro de programas usados (Prefetch) foi apagado.","Limpador de PC ou Windows recém-instalado.","Pergunte. Perto da partida pesa."],
  PREFETCH_DISABLED:["media","O Prefetch foi desligado no Windows.","Otimizador de SSD.","Peça para religar. Repetiu: suspeito."],
  PCA_DISABLED:["media","O registro de programas do Windows (PCA) foi desligado.","Otimizador.","Pesa junto com outros avisos."],
  PCA_DRIVER_BLOCKED:["media","O Windows barrou um driver, comum em cheat que roda no fundo do sistema.","Driver antigo de hardware.","Veja o nome do driver."],
  EVENTLOG_CLEARED:["media","Os registros do Windows foram apagados.","Limpadores de PC fazem isso.","Pergunte. Perto da partida é apagar rastro."],
  EVENTLOG_SERVICE_RESTART:["media","O log de eventos do Windows foi parado e religado.","Atualização do Windows.","Perto da partida pesa."],
  NTFS_USN_DELETED:["media","Um programa apagou o di\u00e1rio do disco, que mostra arquivos criados e apagados (evento 501 do Windows).","O Windows ou o indexador recriando o di\u00e1rio, formata\u00e7\u00e3o.","Veja o processo e a hora. fsutil perto da partida pesa muito."],
  NTFS_USN_CREATED:["fraca","Um programa criou o di\u00e1rio do disco (evento 500 do Windows).","O Windows cria e recria o di\u00e1rio sozinho.","S\u00f3 pesa logo depois de um evento 501 (di\u00e1rio apagado)."],
  USN_JOURNAL_RESET:["media","O diário do disco (lista de arquivos criados e apagados) foi apagado.","Formatação ou ferramenta de disco.","Perto da partida é apagar rastro."],
  DRIVER_SERVICE_INSTALLED:["media","Um driver foi instalado há pouco.","Driver de vídeo, mouse ou áudio.","Veja o nome. Desconhecido perto da partida é suspeito."],
  USB_REMOVED_IN_REVIEW:["media","Um aparelho USB foi tirado durante a análise.","Fone ou controle.","Veja qual aparelho."],
  PC_POWER_CUT:["media","O PC desligou de repente (tomada ou botão).","Queda de energia.","Na partida ou na análise pesa."],
  PC_SHUTDOWN:["fraca","O PC foi desligado com o Hidra aberto.","Fim do dia.","Só pesa se foi por programa durante a análise."],
  TIME_CHANGED:["fraca","O relógio do PC foi mudado.","Ajuste de fuso ou relógio errado.","Só pesa junto com apagar rastro."],
  GAME_MODULES_UNREADABLE:["fraca","O Hidra não conseguiu ler as DLLs do jogo.","O anti-cheat do próprio jogo bloqueia. É comum.","Normalmente descarte."],
  EVIDENCE_GAP:["fraca","Uma fonte de prova do Windows não pôde ser lida.","Windows sem esse recurso.","Só pesa se repetir."],
  EVIDENCE_COVERAGE:["fraca","Resumo do que o Hidra conseguiu conferir no PC.","É só informação.","Nada a fazer."],
  SECURITY_POSTURE:["fraca","Proteções do Windows desligadas.","Muita gente desliga.","Só informação."],
  SERVICE_RESTORED:["fraca","O Hidra religou um serviço que estava parado.","Normal.","Nada a fazer."],
  // ---- conta e PC ---------------------------------------------------------------------------------
  HW_LINK_BANNED:["forte","Uma peça do PC é igual à de uma conta banida.","PC comprado usado ou de lan house.","Pergunte. Conta nova no PC de banido pode ser conta alternativa."],
  WATCH_TOKEN_BANNED:["forte","Este PC já teve uma conta banida.","PC usado ou emprestado.","Pergunte. Pode ser conta alternativa."],
  DISCORD_CHEAT_GUILD:["media","O jogador está em servidor de Discord de cheat.","Entrou por curiosidade.","Pesa junto com outros avisos."],
  MANUAL_SUSPECT:["media","A staff marcou o jogador como suspeito.","—","Veja o motivo no perfil do jogador."]
};
const FORCA={forte:"Prova forte",media:"Prova média",fraca:"Prova fraca"};

function explain(code){
  const e=EXPLAIN[code];
  return e?{forca:e[0],oque:e[1],inocente:e[2],fazer:e[3]}:null;
}
/** Selo "Prova forte/média/fraca" ao lado do nome do aviso. */
function forcaBadge(code,detail,severity){
  const e=EXPLAIN[code];
  // v1.19: diario do disco apagado pelo fsutil (comando de quem limpa rastro de proposito) e prova forte - menos
  // quando o site rebaixou para leve (limpeza antes de ativar o Hidra: regra do otimizador). Revisao 2026-12-06.
  const before=/antes de ativar o Hidra/i.test(String(detail||""))||severity==="low"||severity==="info";
  if(code==="NTFS_USN_DELETED"&&/fsutil/i.test(String(detail||""))&&!before)return `<span class="bh-hd-forca" data-forca="forte">${FORCA.forte}</span>`;
  return e?`<span class="bh-hd-forca" data-forca="${e[0]}">${FORCA[e[0]]}</span>`:"";
}
/** As três linhas do "Entender este aviso". */
function explainBlock(code){
  const e=explain(code);
  if(!e)return "";
  return `<dl class="bh-hd-explica"><dt>O que é</dt><dd>${h(e.oque)}</dd><dt>Pode ser inocente</dt><dd>${h(e.inocente)}</dd><dt>O que fazer</dt><dd>${h(e.fazer)}</dd></dl>`;
}

module.exports={EXPLAIN,FORCA,explain,forcaBadge,explainBlock};
