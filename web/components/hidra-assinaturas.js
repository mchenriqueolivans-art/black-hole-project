"use strict";
/*
 * Telas das assinaturas aprendidas do Hidra AC (dono, 2026-12-02): aba "Assinaturas" (cadastro manual,
 * lista, sugestões vindas de PCs banidos) e o painel "Arquivos vistos neste PC" da página do jogador,
 * com "Marcar como cheat" — a partir daí o mesmo arquivo é acusado em qualquer PC, mesmo renomeado — e
 * "Hacker confirmado": quem aparecer com ele DEPOIS é banido sozinho (ver autoBan em src/hidra-assinaturas.js).
 */
const c=require("./index");
const ass=require("../../src/hidra-assinaturas");
const {html:h,fmtDayTime}=require("../../src/security");

const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"—";
const SEV={high:"Grave",medium:"Médio",low:"Leve"};
const size=n=>Number(n)>=1048576?(Number(n)/1048576).toFixed(1)+" MB":Math.max(1,Math.round(Number(n||0)/1024))+" KB";
const short=sha=>String(sha).slice(0,12)+"…";
const kit=()=>require("./admin");
const pe=require("../../src/hidra-pe");
/**
 * v1.19: data de compilacao (TimeDateStamp do PE), na hora do site. Vazia quando ninguem leu. Quando nao serve, diz
 * o motivo de verdade (revisao 2026-12-06): nao e executavel, data padrao do compilador, data no futuro, build
 * reproduzivel ou .NET/empacotado (src/hidra-pe.js whyUnusable).
 */
function compiledText(row){
  if(row?.pe_ts==null)return "";
  const info={ts:Number(row.pe_ts),repro:Boolean(row.pe_repro),managed:Boolean(row.pe_managed)};
  if(pe.usable(info))return "Compilado em "+fmtDayTime(pe.iso(info.ts));
  return "Data de compila\u00e7\u00e3o: "+pe.whyUnusable(info);
}

/**
 * Botão "Marcar como cheat" (só alerta) ou, com confirmed, "Hacker confirmado" (quem aparecer com o arquivo depois é
 * banido sozinho). Formulário pequeno com nome e gravidade grave.
 */
function markForm(session,sha,name,back,label="Marcar como cheat",confirmed=false){
  return `<form method="post" action="/admin/hidra/assinatura" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
    <input type="hidden" name="tipo" value="hash"><input type="hidden" name="valor" value="${h(sha)}"><input type="hidden" name="nome" value="${h(String(name||"Arquivo marcado como cheat").slice(0,80))}">
    <input type="hidden" name="gravidade" value="high">${confirmed?'<input type="hidden" name="confirmado" value="1">':""}${c.button({label,variant:confirmed?"danger":"ghost",type:"submit",size:"sm"})}</form>`;
}
/** Os dois botões de um arquivo, conforme o que já foi marcado: só alerta → pode virar "Hacker confirmado". */
function fileActions(session,sha,name,back,{signatureId=null,autoBan=0}={}){
  if(autoBan)return '<span class="bh-hd-sev" data-sev="high">Hacker confirmado · bane sozinho</span>';
  const confirm=markForm(session,sha,name,back,"Hacker confirmado (bane sozinho)",true);
  if(signatureId)return '<span class="bh-hd-sev" data-sev="medium">Marcado como cheat · só alerta</span>'+confirm;
  return markForm(session,sha,name,back)+confirm;
}

function signaturesTab(session,back){
  const {panel,table}=kit();
  const opts=ass.GENERIC_KINDS.map(k=>[k,ass.KIND_LABEL[k]]).map(([k,l])=>`<option value="${h(k)}">${h(l)}</option>`).join("");
  const add=`<form method="post" action="/admin/hidra/assinatura" class="bh-hd-sigform">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
      <label>Tipo<select class="bh-input" name="tipo" required>${opts}</select></label>
      <label>Valor<input class="bh-input" name="valor" required maxlength="120" placeholder="ex.: aimbot_fov, menu_x.exe, VID_1234, ou a impressão digital"></label>
      <label>Nome que aparece no alerta<input class="bh-input" name="nome" maxlength="80" placeholder="ex.: Mod menu X"></label>
      <label>Gravidade<select class="bh-input" name="gravidade"><option value="high">Grave</option><option value="medium">Médio</option><option value="low">Leve</option></select></label>
      ${c.button({label:"Adicionar assinatura",type:"submit"})}</form>`;
  const list=ass.signatures().map(s=>`<tr><td>${h(ass.KIND_LABEL[s.kind]||s.kind)}</td>
      <td><code class="bh-hd-hash">${h(s.kind==="hash"?s.value:s.value)}</code></td><td>${h(s.label)}</td><td>${h(SEV[s.severity]||s.severity)}</td>
      <td>${s.kind==="hash"?Number(s.accounts||0)+" conta(s)":"—"}</td><td>${h(when(s.created_at))}</td>
      <td>${s.kind!=="hash"?"Não (só alerta)":s.auto_ban?'<b class="bh-hd-warn">Sim · Hacker confirmado</b>':"Não (só alerta) "+markForm(session,s.value,s.label,back,"Hacker confirmado",true)}</td>
      <td><form method="post" action="/admin/hidra/assinatura/remover" class="bh-hd-inline" data-bh-confirm="O Hidra deixa de reconhecer essa assinatura." data-bh-confirm-title="Remover assinatura?" data-bh-confirm-ok="Remover">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="id" value="${Number(s.id)}">${c.button({label:"Remover",variant:"ghost",type:"submit",size:"sm"})}</form></td></tr>`).join("");
  const sug=ass.suggestions().map(f=>`<tr><td><b>${h(f.name||"(sem nome)")}</b><small class="bh-hd-sub">${h(f.path||"")}</small></td>
      <td><code class="bh-hd-hash" title="${h(f.sha256)}">${h(short(f.sha256))}</code></td><td>${h(size(f.size))}</td>
      <td>${Number(f.banned)} banida(s) · ${Number(f.accounts)} conta(s)</td><td>${fileActions(session,f.sha256,f.name,back)}</td></tr>`).join("");
  return panel("Nova assinatura",add,{hint:"Vale para todos os PCs no próximo sinal (até 10 s). Texto (string) é procurado dentro de executáveis sem assinatura digital ou em Downloads/Área de Trabalho/Temp; nunca em documentos nem dentro do jogo."})
    +fileNamesPanel(session,back)
    +panel("Arquivos sugeridos",table("Arquivos sugeridos",'<th>Arquivo</th><th>Impressão digital</th><th>Tamanho</th><th>Onde apareceu</th><th></th>',sug,"Nenhuma sugestão agora. Aparecem aqui arquivos sem assinatura digital vistos em PCs de contas banidas.",5),
      {hint:"Arquivos raros (no máximo 3 contas), sem assinatura digital, que apareceram em PCs de contas banidas. Confira o nome e o caminho antes de marcar. “Marcar como cheat” só alerta; “Hacker confirmado” bane sozinho quem aparecer com o arquivo depois.",flush:true})
    +discordPanel(session,back)
    +lolDriversPanel()
    +screensharePanel()
    +virusTotalPanel()
    +panel("Assinaturas ativas",table("Assinaturas",'<th>Tipo</th><th>Valor</th><th>Nome</th><th>Gravidade</th><th>Visto em</th><th>Desde</th><th>Bane sozinho?</th><th></th>',list,"Nenhuma assinatura cadastrada ainda. As fixas do Hidra (Cheat Engine, drivers vulneráveis, aparelhos...) continuam valendo.",8),{hint:"Só bane sozinho o arquivo marcado como \"Hacker confirmado\": quem aparecer com ele depois é banido na hora e a staff recebe o aviso no Discord. Gravidade não bane: \"Marcar como cheat\", texto, nome e alertas graves só alertam. Quem já tinha o arquivo antes da confirmação só vira alerta. Nunca bane arquivo com assinatura digital, nem arquivo visto em mais de 5 contas, nem com a análise pausada. Errou? Remova a assinatura e desbana na página do jogador.",flush:true})
    +probeKeysPanel(session,back)
    +gameExesPanel(session,back)
    +exceptionsPanel(session,back);
}

/** Falsos alarmes aprendidos (Fase 1): o que a staff mandou "não avisar mais", com o botão para voltar a avisar. */
/** Lista pública do LOLDrivers (src/hidra-loldrivers.js): só leitura, atualizada por script. */
function lolDriversPanel(){
  const {panel}=kit();const i=require("../../src/hidra-loldrivers").info();
  const n=v=>Number(v||0).toLocaleString("pt-BR");
  const day=i.atualizado?String(fmtDayTime(i.atualizado+"T15:00:00Z")).replace(/\s*(,|às|·).*$/,""):"—";
  return panel("Drivers de cheat conhecidos (LOLDrivers)",
    `<p><b>${n(i.drivers)}</b> drivers · <b>${n(i.maliciosos)}</b> impressões digitais maliciosas · <b>${n(i.vulneraveis)}</b> vulneráveis · lista de ${h(day)}</p>`,
    {hint:"Lista pública (loldrivers.io) de drivers usados por cheats para entrar no Windows. Driver malicioso vira alerta grave e o cofre pede o arquivo; driver vulnerável (de fabricante, com falha) vira só aviso médio, porque programas normais de overclock também usam alguns. Nenhum bane sozinho. Para atualizar a lista: node scripts/atualizar-loldrivers.js e publicar."});
}
/** Nomes do ScreenShare-Signatures (src/hidra-screenshare.js), somados à lista fixa sem repetir. */
function screensharePanel(){
  const {panel}=kit();const X=require("../../src/hidra-screenshare").signatures;
  const nome={processes:"programas",windows:"janelas",drivers:"drivers",modules:"DLLs",devices:"aparelhos",strings:"textos dentro de programas",file_names:"nomes de arquivo"};
  const partes=Object.entries(X).map(([k,l])=>`<b>${l.length}</b> ${h(nome[k]||k)}`).join(" · ");
  return panel("Nomes de cheat do ScreenShare-Signatures",`<p>${partes}</p>`,
    {hint:"Lista do projeto ScreenShare-Signatures (usada com consentimento do autor), escolhida à mão: placas DMA, KMBox/MAKCU, carregadores de driver, spoofers, clientes de cheat. Ficaram de fora palavras soltas e programas normais. Só alerta; nenhum bane sozinho. Para mudar: src/hidra-screenshare.js e publicar."});
}
/** VirusTotal no plano grátis (src/hidra-virustotal.js): só impressão digital, até 4 por minuto. */
function virusTotalPanel(){
  const {panel}=kit();const i=require("../../src/hidra-virustotal").info();
  if(!i.ligado)return panel("VirusTotal","<p>Desligado. Para ligar, coloque a variável <code>VIRUSTOTAL_API_KEY</code> no app do site na Square e reinicie.</p>",
    {hint:"Consulta só a impressão digital do arquivo (nunca manda o arquivo do jogador), no ritmo do plano grátis."});
  const rows=(i.acusados||[]).map(r=>`<li><b>${h(r.malicious)}/${h(r.total)}</b> ${h(r.label||r.name||"arquivo")} <code class="bh-hd-detail">${h(r.sha256.slice(0,16))}…</code></li>`).join("");
  return panel("VirusTotal",`<p>Ligado · <b>${h(i.hoje)}</b> de ${h(i.porDia)} consultas hoje · <b>${h(i.fila)}</b> na fila</p>${rows?`<ul>${rows}</ul>`:"<p>Nenhum arquivo acusado ainda.</p>"}`,
    {hint:"Consulta só a impressão digital (nunca manda o arquivo do jogador), até 4 por minuto. Primeiro o que o cofre pediu, depois programa novo sem assinatura de Downloads/Área de Trabalho/Temp. 5 ou mais antivírus acusando vira alerta (15 ou mais, grave) e o cofre pede o arquivo. Nunca bane sozinho."});
}
function exceptionsPanel(session,back){
  const {panel,table}=kit();
  const X=require("../../src/hidra-excecoes");
  const label=code=>{try{return require("./hidra").CODE_LABEL?.[code]||code;}catch{return code;}};
  const rows=X.listForPanel().map(e=>`<tr><td><b>${h(label(e.code))}</b>${e.label&&e.label!==label(e.code)?`<small class="bh-hd-sub">${h(e.label)}</small>`:""}</td>
      <td><code class="bh-hd-detail">${h(e.sample||"—")}</code></td>
      <td>${e.scope==="todos"?"<b>Todos os PCs</b>":h((e.device_name||"PC")+(e.player?" · "+e.player:""))}</td>
      <td>${h(e.by_name||"staff")}<small class="bh-hd-sub">${h(when(e.at))}</small></td>
      <td><form method="post" action="/admin/hidra/excecao" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="acao" value="remover"><input type="hidden" name="id" value="${h(e.id)}">${c.button({label:"Voltar a avisar",variant:"ghost",type:"submit",size:"sm"})}</form></td></tr>`).join("");
  return panel("Falsos alarmes aprendidos",table("Falsos alarmes aprendidos",'<th>Alerta</th><th>Detalhe</th><th>Onde</th><th>Quem</th><th></th>',rows,"Nenhum ainda. Nos Alertas, use “Não avisar mais” num falso alarme que se repete.",5),
    {hint:"O Hidra continua anotando esses casos (aparecem como informativo na página do jogador), só não avisa nem soma no Suspeito. Nunca vale para cheat conhecido, adulteração ou queda do Hidra, nem durante a análise da staff.",flush:true});
}

/**
 * Discord de cheat (Frente 3, memória que aprende): servidores onde vários banidos estão viram sugestão; marcar um
 * servidor dá alerta médio a todo jogador do Hidra que está nele (e a quem entrar depois, no próximo login).
 */
function discordPanel(session,back){
  const {panel,table}=kit();
  const D=require("../../src/hidra-discord"),M=require("../../src/hidra-memoria");
  const csrf=kit().csrf(session),voltar=`<input type="hidden" name="voltar" value="${h(back)}">`;
  const btn=(g,acao,label,variant)=>`<form method="post" action="/admin/hidra/servidor" class="bh-hd-inline">${csrf}${voltar}<input type="hidden" name="guild_id" value="${h(g.guild_id)}"><input type="hidden" name="acao" value="${acao}">${c.button({label,variant,type:"submit",size:"sm"})}</form>`;
  const {guildName}=require("./hidra-servidor");
  const learned=M.learnedGuilds().map(g=>`<tr><td>${guildName(g,{sub:g.keyword?`<small class="bh-hd-sub">palavra suspeita no nome: “${h(g.keyword)}”</small>`:""})}</td>
      <td>${Number(g.banned)} banida(s) de ${Number(g.members)} conta(s) do site</td><td>${btn(g,"marcar","Marcar como de cheat","danger")}</td></tr>`).join("");
  const marked=D.badGuilds().map(g=>`<tr><td>${guildName(g,{sub:g.note?`<small class="bh-hd-sub">${h(g.note)}</small>`:""})}</td>
      <td>${Number(g.members)} conta(s) do site · desde ${h(when(g.marked_at))}</td><td>${btn(g,"desmarcar","Desmarcar","ghost")}</td></tr>`).join("");
  return panel("Discord de cheat: sugeridos",table("Servidores sugeridos",'<th>Servidor</th><th>Quem está nele</th><th></th>',learned,
      "Nenhuma sugestão agora. Aparecem aqui servidores onde estão 2 ou mais contas banidas (e pelo menos 20% das contas do site que estão nele).",3),
      {hint:"O Hidra aprende com os banidos: servidor onde vários deles estão provavelmente é de venda ou troca de cheat. Confira o nome antes de marcar. O servidor oficial do BLACK HOLE nunca aparece aqui.",flush:true})
    +panel("Discord de cheat: marcados",table("Servidores marcados",'<th>Servidor</th><th>Contas</th><th></th>',marked,
      "Nenhum servidor marcado. Dá para marcar aqui em cima ou na aba Discord da página do jogador.",3),
      {hint:"Quem está num servidor marcado recebe um alerta médio (uma vez) e soma no veredito. Não bane sozinho. Quem entrar no servidor depois recebe o alerta no próximo login no site.",flush:true});
}

/**
 * Seção própria "Nomes de cheat" (Frente 1): só um campo de palavra. Palavras da staff viram etiquetas com ×;
 * as fixas do Hidra ficam recolhidas para não poluir a tela. Sempre "médio": nome nunca bane sozinho.
 */
function fileNamesPanel(session,back){
  const {panel}=kit();
  const {fixed,custom}=ass.fileNameWords();
  const csrf=kit().csrf(session),voltar=`<input type="hidden" name="voltar" value="${h(back)}">`;
  const add=`<form method="post" action="/admin/hidra/assinatura" class="bh-hd-sigform bh-hd-exeform">${csrf}${voltar}<input type="hidden" name="tipo" value="file">
      <label>Palavra no nome do arquivo ou pasta<input class="bh-input" name="valor" required minlength="4" maxlength="40" placeholder="ex.: trapaceiro, painel vip, macro ff"></label>
      ${c.button({label:"Adicionar palavra",type:"submit"})}</form>`;
  const chips=custom.length?`<ul class="bh-hd-chips" aria-label="Palavras da staff">${custom.map(w=>`<li class="bh-hd-chip" title="Desde ${h(when(w.created_at))}">${h(w.value)}
      <form method="post" action="/admin/hidra/assinatura/remover" data-bh-confirm="Tirar ${h(w.value)} da lista?" data-bh-confirm-title="Remover da lista?" data-bh-confirm-ok="Remover">${csrf}${voltar}<input type="hidden" name="id" value="${Number(w.id)}"><button type="submit" class="bh-hd-chip-x" aria-label="Remover ${h(w.value)}">×</button></form></li>`).join("")}</ul>`
    :'<p class="bh-adm-empty">Nenhuma palavra sua ainda. As fixas do Hidra já valem.</p>';
  const base=`<details class="bh-hd-chips-fixed"><summary>Ver as ${fixed.length} palavras fixas do Hidra</summary>
      <ul class="bh-hd-chips">${fixed.map(w=>`<li class="bh-hd-chip" data-fixed>${h(w)}</li>`).join("")}</ul></details>`;
  return panel("Nomes de cheat",add+chips+base,
    {hint:"O Hidra procura essas palavras no nome dos arquivos e pastas de Downloads e Área de Trabalho. Só gera alerta (médio), nunca bane. Vale para todos os PCs no próximo sinal (até 10 s), sem atualizar o app."});
}

/** Nomes dos .exe que o app usa para saber que o jogo está aberto (fixos ou corrigidos pela staff). */
function gameExesPanel(session,back){
  const {panel,table}=kit();
  const {games,custom}=ass.gameExes();
  // Dono (2026-12-05): ele mesmo adiciona jogo novo (nome + .exe) e remove os que adicionou.
  const remove=g=>`<form method="post" action="/admin/hidra/jogos/remover" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="jogo" value="${h(g.id)}">${c.button({label:"Remover",variant:"ghost",type:"submit",size:"sm"})}</form>`;
  const rows=games.map(g=>`<tr><td><b>${h(g.name)}</b><small class="bh-hd-sub">${g.added?"adicionado pela staff":custom.has(g.id)?"corrigido pela staff":"padrão do Hidra"}</small>${g.added?remove(g):""}</td>
      <td><form method="post" action="/admin/hidra/jogos" class="bh-hd-sigform bh-hd-exeform">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="jogo" value="${h(g.id)}">
        <input class="bh-input" name="exes" maxlength="600" value="${h(g.exe.join(", "))}" aria-label="Executáveis de ${h(g.name)}">
        ${c.button({label:"Salvar",type:"submit"})}</form></td></tr>`).join("");
  const have=new Set(games.map(g=>g.name.toLowerCase()));
  const suggest=require("../../src/games").GAMES.filter(g=>!have.has(g.name.toLowerCase())&&!games.some(x=>x.id===g.id));
  const add=`<tr class="bh-hd-exeadd"><td><label class="bh-hd-exeadd-name"><b>Adicionar jogo</b>
        <input class="bh-input" name="nome" form="bh-hd-addgame" required minlength="2" maxlength="40" list="bh-hd-gamelist" placeholder="Nome do jogo" autocomplete="off"></label>
        ${suggest.length?`<datalist id="bh-hd-gamelist">${suggest.map(g=>`<option value="${h(g.name)}">`).join("")}</datalist>`:""}</td>
      <td><form method="post" action="/admin/hidra/jogos/adicionar" id="bh-hd-addgame" class="bh-hd-sigform bh-hd-exeform">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
        <input class="bh-input" name="exes" required maxlength="600" placeholder="Jogo.exe, Jogo-Win64-Shipping.exe" aria-label="Executáveis do jogo novo">
        ${c.button({label:"Adicionar",type:"submit"})}</form></td></tr>`;
  return panel("Executáveis dos jogos",table("Executáveis de cada jogo",'<th>Jogo</th><th>Nomes do processo (separados por vírgula)</th>',rows+add,"Nenhum jogo.",2),
    {hint:"É assim que o Hidra sabe que o jogo está aberto (prints, teste de menu, acessos ao jogo). Para achar o nome certo: com o jogo aberto, Gerenciador de Tarefas → Detalhes. Apague o campo e salve para voltar ao padrão. Jogo novo: escreva o nome e os .exe na última linha e clique em Adicionar; os que você adicionar têm o botão Remover. Vale para todos os PCs no próximo sinal, sem atualizar o app.",flush:true});
}

/** Teclas que o "Teste de menu" aperta no PC do jogador (padrão do Hidra ou as escolhidas pela staff). */
function probeKeysPanel(session,back){
  const {panel}=kit();
  const {keys,custom}=ass.probeKeys();
  const form=`<form method="post" action="/admin/hidra/teclas" class="bh-hd-sigform">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
      <label>Teclas, separadas por vírgula (até 10)<input class="bh-input" name="teclas" maxlength="200" value="${h(keys.join(", "))}" placeholder="Insert, Home, End, Delete, F8, RightShift"></label>
      ${c.button({label:"Salvar teclas",type:"submit"})}</form>
    <p class="bh-hd-sub">${custom?"Lista escolhida pela staff. Apague o campo e salve para voltar ao padrão do Hidra.":"Usando o padrão do Hidra."}
      Aceita: Insert, Home, End, Delete, PageUp, PageDown, F1 a F12, RightShift, RightCtrl, RightAlt, Pause e ScrollLock. Letras e números ficam de fora porque escreveriam no chat do jogo.</p>`;
  return panel("Teclas do teste de menu",form,{hint:"O teste de menu (Teste de menu em todos, nos Controles do Ao vivo, ou a aba Ações da página do jogador) aperta estas teclas com o jogo aberto e compara a tela e as janelas antes e depois. Se um cheat novo abre com outra tecla, acrescente aqui: vale para todos os PCs no próximo sinal."});
}

function filesPanel(session,discordId,back){
  const {panel,table}=kit();
  const rows=ass.filesFor(discordId).map(f=>`<tr${f.signature_id?' data-sev="high"':""}>
      <td><b>${h(f.name||"(sem nome)")}</b><small class="bh-hd-sub">${h(f.path||"")}</small>${compiledText(f)?`<small class="bh-hd-sub">${h(compiledText(f))}</small>`:""}</td>
      <td>${f.signer?h(f.signer):'<span class="bh-hd-warn">Sem assinatura digital</span>'}</td>
      <td>${h({process:"aberto",driver:"driver",module:"dentro do jogo",downloads:"Downloads",desktop:"\u00c1rea de Trabalho",temp:"Temp",rastro:"rastro (BAM/Amcache)",uso_dados:"Uso de dados"}[f.source]||f.source)}</td>
      <td>${Number(f.accounts)} conta(s)</td><td>${h(when(f.last_seen))}</td>
      <td>${fileActions(session,f.sha256,f.name,back,{signatureId:f.signature_id,autoBan:f.auto_ban})}</td>
      <td>${require("./hidra-cofre").sampleCell(session,f.sha256,back)}</td></tr>`).join("");
  return panel("Arquivos vistos neste PC",table("Arquivos executáveis vistos",'<th>Arquivo</th><th>Assinatura digital</th><th>Onde</th><th>Visto em</th><th>Última vez</th><th></th><th>Cofre</th>',rows,
    "Nenhum arquivo enviado ainda (o app manda as impressões digitais dos executáveis que encontra).",7),
    {hint:"Executáveis que o Hidra AC encontrou neste PC (sem assinatura digital primeiro). \"Marcar como cheat\" faz o mesmo arquivo ser acusado em qualquer PC, mesmo com outro nome (só alerta). \"Hacker confirmado\" além disso bane sozinho quem aparecer com ele depois.",flush:true});
}

module.exports={signaturesTab,filesPanel,markForm,fileActions,compiledText};
