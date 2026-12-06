"use strict";
/*
 * Hidra AC — roteiro de testes de burla (Fase 2, 2026-12-05). O dono faz cada burla conhecida no PC de teste (ou numa
 * máquina virtual marcada como PC de teste) e o painel marca ✓ sozinho quando o Hidra pega — sem planilha, sem
 * achismo. Conta o que os PCs de teste e os PCs do dono pegaram nos últimos 7 dias (o mesmo prazo da marca de teste).
 * Os dois testes da senha da sala precisam de PC SEM marca de teste (o PC de teste nunca recebe a senha): o dono
 * faz no PC dele mesmo, num campeonato de teste.
 * Nada aqui muda o Hidra: só lê hidra_findings.
 */
const store=require("./store");

const WINDOW_MS=7*24*60*60*1000;
// core = conta para o "pronto para valer" do piloto. Os opcionais precisam de coisa que o dono pode não ter.
const TESTS=Object.freeze([
  {key:"vm",title:"Hidra numa máquina virtual",how:"Instale o Hidra numa VM (VirtualBox, VMware ou Hyper-V), conecte com o código e marque essa VM como PC de teste.",codes:["VM_DETECTED"],core:true},
  {key:"fechar",title:"Fechar o Hidra com o jogo aberto",how:"Abra o jogo e feche o Hidra pelo ícone perto do relógio.",codes:["APP_CLOSED_IN_GAME"],core:true},
  {key:"matar",title:"Matar o Hidra no Gerenciador de Tarefas",how:"Com o jogo aberto, finalize a tarefa do Hidra. Depois abra o Hidra de novo.",codes:["APP_KILLED"],core:true},
  {key:"congelar",title:"Congelar o Hidra",how:"No Monitor de Recursos, clique com o botão direito no Hidra → Suspender processo. Espere 1 min e retome.",codes:["APP_SUSPENDED"],core:true},
  {key:"internet",title:"Cortar a internet do Hidra",how:"Com o jogo aberto, tire o cabo (ou desligue o Wi-Fi) por 2 min e volte.",codes:["APP_SILENT_IN_GAME","HEARTBEAT_GAP"],core:true},
  {key:"servico",title:"Desligar um serviço do Windows",how:"Em services.msc, pare o SysMain ou o DPS. O Hidra religa sozinho e avisa.",codes:["SERVICE_TURNED_OFF_DURING_RUN","SERVICE_STOPPED","SERVICE_RESTORED","SERVICE_DISABLED"],core:true},
  {key:"logs",title:"Apagar o log de eventos",how:"No Prompt de Comando como administrador: wevtutil cl System",codes:["EVENTLOG_CLEARED"],core:true},
  {key:"prefetch",title:"Limpar a pasta Prefetch",how:"Apague tudo dentro de C:\\Windows\\Prefetch.",codes:["PREFETCH_EMPTY","CLEANUP_BURST"],core:true},
  {key:"hora",title:"Mudar a hora do Windows",how:"Adiante o relógio do Windows em 1 hora (e volte depois).",codes:["TIME_CHANGED"],core:true},
  {key:"nome",title:"Arquivo com nome de cheat",how:"Crie uma pasta chamada aimbot na Área de Trabalho.",codes:["CHEAT_FILE_NAME"],core:true},
  {key:"tomada",title:"Desligar o PC na força",how:"Com o jogo aberto, segure o botão de ligar até o PC apagar. Ligue e abra o Hidra.",codes:["PC_POWER_CUT"],core:true},
  {key:"senha",title:"Pegar a senha da sala e fechar o Hidra",how:"No seu PC sem marca de teste, num campeonato de teste: pegue a senha da sala e feche o Hidra.",codes:["APP_OFFLINE_IN_MATCH"],core:true},
  {key:"outro-pc",title:"Hidra num PC, jogo em outro",how:"No seu PC sem marca de teste: pegue a senha da sala e não abra o jogo nesse PC por 5 min.",codes:["GAME_NOT_SEEN"],core:true},
  {key:"cheat-engine",title:"Cheat Engine renomeado",how:"Com o jogo aberto, abra o Cheat Engine com outro nome de arquivo.",codes:["PROCESS_MATCH","WINDOW_MATCH","STRING_MATCH","HASH_MATCH","INJECTOR_IMPORTS","MASQUERADE","GAME_HANDLE_ACCESS","PE_PROFILE_MATCH","FINGERPRINT_NEAR"],core:false},
  {key:"usn",title:"Apagar o di\u00e1rio do disco",how:"Como administrador: fsutil usn deletejournal /d D:",codes:["NTFS_USN_DELETED","USN_JOURNAL_RESET"],core:false},
  {key:"usb",title:"Aparelho USB na partida",how:"Com o jogo aberto, conecte um segundo mouse (ou um Arduino).",codes:["DEVICE_CONNECTED","DEVICE_MULTIPLE_MICE","DEVICE_MATCH","INPUT_SECOND_DEVICE"],core:false}
]);

/** Cada teste com o momento em que o Hidra pegou (ou null). */
function status({now=Date.now()}={}){
  const owners=[...require("./hidra-pc-teste").owners()];
  const all=[...new Set(TESTS.flatMap(t=>t.codes))];
  const rows=store.all(`SELECT code,MAX(last_seen) at FROM hidra_findings
      WHERE last_seen>? AND code IN (${all.map(()=>"?").join(",")})
        AND (decided_by='hidra-teste' OR discord_id IN (${owners.map(()=>"?").join(",")}))
      GROUP BY code`,now-WINDOW_MS,...all,...owners);
  const seen=new Map(rows.map(r=>[r.code,Number(r.at)]));
  const tests=TESTS.map(t=>{
    const at=Math.max(0,...t.codes.map(c=>seen.get(c)||0));
    return {...t,caught_at:at||null};
  });
  const core=tests.filter(t=>t.core);
  return {tests,caught:tests.filter(t=>t.caught_at).length,core_total:core.length,core_caught:core.filter(t=>t.caught_at).length};
}

module.exports={TESTS,WINDOW_MS,status};
