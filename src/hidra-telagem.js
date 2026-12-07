"use strict";
/*
 * Hidra AC — relatório de telagem (dono, 2026-12-02). O app manda um retrato forense do PC no estilo
 * das ferramentas de telagem das ligas (JournalTrace/USN, Prefetch, BAM, PCA, lixeira, downloads,
 * recentes e logs de jogo). Só nomes, caminhos, datas e tamanhos — nunca conteúdo de arquivo.
 * Protocolo: hidra-ac/docs/PROTOCOLO.md, seção "Relatório de telagem (v1.2)".
 *
 * O arquivo fica comprimido em data/hidra/reports e sai depois de 7 dias (como os prints). Na chegada,
 * analyze() marca as linhas suspeitas (nome de cheat conhecido, executável apagado ou renomeado,
 * limpeza de rastros) e as mais fortes viram achados normais (alertas para a staff revisar).
 */
const fs=require("node:fs");
const path=require("node:path");
const zlib=require("node:zlib");
const crypto=require("node:crypto");
const store=require("./store");
const hidra=require("./hidra-ac");

const MAX_GZ=4*1024*1024;
// Auditoria 2026-12-06: 40 KB de gzip viravam 40 MB de "[{},{},...]" e o JSON.parse travava o site por segundos
// com ~1 GB de memória. Teto realista (os tetos das seções somam ~22 mil linhas) e, ANTES do parse, um teto de
// objetos/listas abertos ('{' e '['). Toda tentativa conta no limite por hora (inclusive as recusadas).
const MAX_JSON=16*1024*1024;
const MAX_OPEN=60000;
const attempts=new Map();   // device_id → {since,n}: tentativas na hora (em memória; recusadas também contam)
const KEEP_MS=7*24*60*60*1000;
const MIN_GAP_MS=2*60*1000;
const REPORTS_PER_HOUR=12;
const REASONS=new Set(["inicio","jogo","pedido"]);
// Seções aceitas, com o teto de itens do protocolo e os campos de texto que guardamos.
const SECTIONS={
  usn:{max:5000,fields:["t","name","path","reason","vol"]},
  prefetch:{max:1024,fields:["name","exe","last_run","runs"]},
  bam:{max:2000,fields:["path","last_run"]},
  pca:{max:2000,fields:["path","t"]},
  recycle:{max:500,fields:["name","original","deleted_at","size"]},
  downloads:{max:500,fields:["name","path","t","size"]},
  recent:{max:500,fields:["name","target","t"]},
  game_logs:{max:200,fields:["game","name","path","t","size"]},
  // Protocolo v1.4: fontes novas (usadas pelo motor de regras, src/hidra-regras.js).
  processos:{max:600,fields:["processo","pid","caminho","sha256","assinatura","assinante","elevado","pai","inicio","compilado","nome_aleatorio"]},
  janelas:{max:800,fields:["processo","pid","titulo","classe","visivel","topmost","transparente","captura"]},
  acessos:{max:300,fields:["processo","pid","caminho","alvo","acesso","assinatura"]},
  drivers:{max:600,fields:["nome","caminho","assinatura","assinante","sha256","compilado","nome_aleatorio"]},
  servicos:{max:800,fields:["nome","exibicao","estado","inicio","caminho","assinatura"]},
  tarefas:{max:500,fields:["nome","acao","gatilho","autor","escondida"]},
  autoruns:{max:300,fields:["local","nome","comando"]},
  ifeo:{max:100,fields:["programa","debugger"]},
  wmi:{max:50,fields:["filtro","consumidor","comando"]},
  defender:{max:300,fields:["tipo","valor","quando"]},
  eventos:{max:500,fields:["log","id","quando","mensagem"]},
  hosts:{max:300,fields:["ip","host"]},
  programas:{max:800,fields:["nome","versao","editora","instalado_em"]},
  certificados:{max:200,fields:["loja","assunto","emissor","sha1"]},
  amcache:{max:2000,fields:["caminho","sha1","quando","editora"]},
  userassist:{max:500,fields:["programa","vezes","ultima"]},
  crashes:{max:200,fields:["programa","quando","modulo"]},
  conexoes:{max:500,fields:["processo","remoto","porta","estado"]},
  rede:{max:50,fields:["adaptador","descricao","vpn"]},
  usb:{max:300,fields:["id","nome"]},
  pci:{max:300,fields:["id","nome"]},
  injecao:{max:300,fields:["caminho","sha256","motivo","apis","assinatura","compilado","nome_aleatorio"]},
  // Protocolo v1.19: Uso de dados (SRUM) - programas que usaram a internet, mesmo ja apagados. enviados/recebidos em bytes.
  uso_dados:{max:1000,fields:["caminho","nome","enviados","recebidos","janela","existe","compilado","nome_aleatorio"]}
};
const NUM_FIELDS=new Set(["size","runs","pid","vezes","porta","id","enviados","recebidos"]);
const LABEL={usn:"Diário do disco (USN)",prefetch:"Prefetch",bam:"BAM",pca:"PCA",recycle:"Lixeira",downloads:"Downloads",recent:"Recentes",game_logs:"Logs de jogo",
  processos:"Processos",janelas:"Janelas",acessos:"Acessos ao jogo",drivers:"Drivers",servicos:"Serviços",tarefas:"Tarefas agendadas",
  autoruns:"Inicialização (autoruns)",ifeo:"IFEO",wmi:"WMI",defender:"Defender",eventos:"Eventos do Windows",hosts:"Arquivo hosts",
  programas:"Programas instalados",certificados:"Certificados",amcache:"Amcache",userassist:"UserAssist",crashes:"Travamentos",
  conexoes:"Conex\u00f5es",rede:"Rede e VPN",usb:"USB",pci:"PCI",injecao:"Inje\u00e7\u00e3o (IMP)",uso_dados:"Uso de dados (internet por programa)"};
const EXEC_EXT=/\.(exe|dll|sys|scr|bat|cmd|ps1|vbs|ahk|lua|py|jar|msi)$/i;
const CLEANERS=/^(fsutil|wevtutil|ccleaner|bleachbit|privazer|wise ?care|eraser)/i;
// Ruído que não é cheat: saídas de compilação, caches, atualizações, Temp do sistema e scripts do PowerShell.
const TEMP_PATH=/\\Windows\\Temp\\|\\AppData\\Local\\Temp\\|\\AppData\\Local\\Microsoft\\/i;
const NOISE_PATH=/\\(bin|obj)\\(debug|release|x64|x86)\\|\\node_modules\\|\\\.git\\|\\WinSxS\\|\\SoftwareDistribution\\|\\Package Cache\\|\\NuGet\\|\\\.nuget\\|\\Windows\\Installer\\|\\Program Files( \(x86\))?\\(Common Files|WindowsApps)\\/i;
const NOISE_NAME=/^__psscriptpolicytest_|^~|\.tmp$/i;
const USER_DIRS=/\\(Downloads|Desktop|Área de Trabalho|Documents|Documentos)\\/i;

function dir(){return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra","reports");}
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").slice(0,n);
const base=p=>String(p||"").split(/[\\/]/).pop();

/** Limpa o JSON recebido: só seções e campos conhecidos, tetos aplicados. Lança HidraError se inválido. */
function sanitize(raw){
  if(!raw||typeof raw!=="object")throw new hidra.HidraError(400,"invalid_report","Relatório inválido.");
  const out={reason:REASONS.has(raw.reason)?raw.reason:"pedido",generated_at:clip(raw.generated_at,40),
    window_hours:Number.isFinite(Number(raw.window_hours))?Math.min(720,Math.max(1,Number(raw.window_hours))):48,
    game:typeof raw.game==="string"?clip(raw.game,40):null,sections:{},truncated:{}};
  const src=raw.sections&&typeof raw.sections==="object"?raw.sections:{};
  for(const [key,spec] of Object.entries(SECTIONS)){
    if(!Array.isArray(src[key]))continue;
    out.truncated[key]=Boolean(raw.truncated?.[key])||src[key].length>spec.max;
    out.sections[key]=src[key].slice(0,spec.max).map(item=>{
      const row={};
      for(const f of spec.fields){
        const v=item?.[f];
        if(v==null)continue;
        if(typeof v==="boolean"){row[f]=v;continue;}
        row[f]=NUM_FIELDS.has(f)?(Number.isFinite(Number(v))?Number(v):undefined):clip(v,["path","original","target","caminho","comando","acao","mensagem"].includes(f)?400:160);
      }
      return row;
    });
  }
  return out;
}

/** Marca as linhas suspeitas. Devolve {counts, flags:[{section,index,severity,why,label}]}. */
function analyze(report,policy=hidra.policy()){
  const sigs=policy.signatures.processes;
  const counts={},flags=[];
  const match=name=>{const n=String(name||"").toLowerCase().replace(/\.(exe|pf)$/,"");return sigs.find(s=>n.includes(s.match));};
  // Programas que de fato RODARAM (Prefetch, BAM, PCA): "rodou e depois apagou" é o padrão de quem esconde cheat.
  const ran=new Set();
  for(const r of report.sections.prefetch||[])ran.add(String(r.exe||String(r.name||"").replace(/-[0-9A-F]{8}\.pf$/i,"")).toLowerCase());
  for(const r of [...(report.sections.bam||[]),...(report.sections.pca||[])])ran.add(base(r.path).toLowerCase());
  const seenDeleted=new Set();
  for(const [key,rows] of Object.entries(report.sections)){
    counts[key]=rows.length;
    rows.forEach((r,index)=>{
      if(key==="uso_dados"){dataUsageFlag(r,index,match,flags);return;}
      const name=r.name||r.exe||base(r.path||r.original||r.target);
      const sig=match(name);
      if(sig){flags.push({section:key,index,severity:sig.severity,why:"Nome de programa suspeito: "+sig.label,label:sig.label});return;}
      // Revisao 2026-12-06: so destaque LEVE (nao vira alerta). O alerta e o NTFS_USN_DELETED que o mesmo app manda,
      // que ja passa pela regra "antes de ativar o Hidra" e pela "durante a analise". Medio aqui somava duas vezes e
      // furava a regra do otimizador (limpeza antes da ativacao e leve).
      if(key==="eventos"&&Number(r.id)===501&&/ntfs/i.test(String(r.log||""))&&/Processo=fsutil/i.test(String(r.mensagem||""))){
        flags.push({section:key,index,severity:"low",why:"Di\u00e1rio do disco (USN) apagado pelo fsutil (evento 501); o alerta vem no aviso do di\u00e1rio do disco",label:String(r.mensagem||"").slice(0,160)});return;}
      if(key==="usn"&&EXEC_EXT.test(r.name||"")&&/DELETE|RENAME_OLD/.test(r.reason||"")){
        // Teste de falso alarme na vida real (dono, 2026-12-02): 635 destaques num PC limpo, quase todos
        // de pastas de compilação, Temp e scripts de teste do PowerShell. Agora: um destaque por arquivo,
        // grave só se rodou e foi apagado; leve se sumiu de Downloads/Área de Trabalho; ruído ignorado.
        const nm=String(r.name).toLowerCase();
        if(NOISE_NAME.test(nm)||NOISE_PATH.test(String(r.path||""))||seenDeleted.has(nm))return;
        const deleted=/DELETE/.test(r.reason||"");
        // Pasta desconhecida ("?\nome": o pai já não existe) é sinal mais fraco: médio.
        if(ran.has(nm)){seenDeleted.add(nm);flags.push({section:key,index,severity:/^\?\\/.test(String(r.path||""))?"medium":"high",why:deleted?"Rodou e depois foi apagado":"Rodou e depois foi renomeado",label:r.name});}
        else if(!TEMP_PATH.test(String(r.path||""))&&USER_DIRS.test(String(r.path||""))&&/\.(exe|dll|ahk|lua|bat|cmd|ps1)$/i.test(nm)){seenDeleted.add(nm);flags.push({section:key,index,severity:"low",why:deleted?"Executável apagado (Downloads/Área de Trabalho)":"Executável renomeado (Downloads/Área de Trabalho)",label:r.name});}
      }
      else if(key==="recycle"&&EXEC_EXT.test(r.name||r.original||""))
        flags.push({section:key,index,severity:"low",why:"Executável na lixeira",label:r.name||base(r.original)});
      else if((key==="prefetch"||key==="bam"||key==="pca")&&CLEANERS.test(base(name)))
        flags.push({section:key,index,severity:"low",why:"Ferramenta de limpeza de rastros",label:base(name)});
    });
  }
  lastMinuteCleanup(report,flags);
  return {counts,flags};
}

/*
 * Uso de dados (v1.19). Nome com assinatura de cheat que usou a internet: medio (nunca grave: e o nome, nao o arquivo).
 * Programa apagado (existe=false) em pasta de usuario: leve (pista; so aparece na telagem, nao vira alerta).
 * Id de app da loja (sem barra) e ruido conhecido ficam de fora.
 */
function dataUsageFlag(r,index,match,flags){
  const p=String(r.caminho||"");
  const name=String(r.nome||base(p));
  const sig=match(name);
  if(sig){flags.push({section:"uso_dados",index,severity:sig.severity==="low"?"low":"medium",why:"Programa com nome de cheat usou a internet: "+sig.label,label:name});return;}
  if(r.existe===false&&USER_DIRS.test(p)&&!TEMP_PATH.test(p)&&!NOISE_PATH.test(p)&&!NOISE_NAME.test(name))
    flags.push({section:"uso_dados",index,severity:"low",why:"Programa apagado que usou a internet"+(r.nome_aleatorio===true?" (nome sem sentido)":""),label:name});
}

/*
 * "Limpeza de última hora": apagou o executável E o arquivo dele no Prefetch (X.EXE-XXXXXXXX.pf) em até
 * 30 minutos — é o passo a passo de quem esconde o cheat antes da telagem. Vira destaque grave na linha
 * do apagamento do executável. Prefetch apagado sozinho fica médio.
 */
function lastMinuteCleanup(report,flags){
  const usn=report.sections.usn||[];
  const at=r=>Date.parse(r.t||"")||0;
  // Só o Prefetch de verdade (C:\Windows\Prefetch\X.EXE-XXXXXXXX.pf); um .pf solto em outra pasta não conta.
  const pfDeletes=usn.map((r,i)=>({r,i})).filter(({r})=>/DELETE/.test(r.reason||"")&&/-[0-9A-F]{8}\.pf$/i.test(r.name||"")
    &&(/\\Windows\\Prefetch\\/i.test(r.path||"")||/^\?\\/.test(r.path||"")||!r.path));
  const usedPf=new Set();
  usn.forEach((r,index)=>{
    if(!/DELETE/.test(r.reason||"")||!/\.exe$/i.test(r.name||""))return;
    const exe=String(r.name).toUpperCase();
    const pf=pfDeletes.find(({r:p})=>String(p.name).toUpperCase().startsWith(exe+"-")&&Math.abs(at(p)-at(r))<=30*60000);
    if(!pf)return;
    usedPf.add(pf.i);
    // Substitui o destaque comum de "Executável apagado" pelo grave.
    for(let k=flags.length-1;k>=0;k--)if(flags[k].section==="usn"&&flags[k].index===index)flags.splice(k,1);
    flags.push({section:"usn",index,severity:"high",why:"Limpeza de última hora: apagou o programa e o rastro dele no Prefetch",label:r.name});
  });
  for(const {r,i} of pfDeletes)if(!usedPf.has(i)&&!flags.some(f=>f.section==="usn"&&f.index===i))
    flags.push({section:"usn",index:i,severity:"medium",why:"Arquivo do Prefetch apagado",label:r.name});
}

/** POST /api/ac/relatorio. buffer = corpo gzip. */
function saveReport(device,buffer,{now=Date.now()}={}){
  if(!Buffer.isBuffer(buffer)||buffer.length<20||buffer.length>MAX_GZ)throw new hidra.HidraError(413,"too_large","Relatório vazio ou maior que 4 MB.");
  // Teto por PC ANTES de descomprimir (abrir e analisar um relatório custa processador e disco): o uso normal
  // é um ao abrir o app, um quando o jogo abre e os pedidos da staff.
  let a=attempts.get(device.id);
  if(!a||now-a.since>=3600000){a={since:now,n:0};attempts.set(device.id,a);}
  if(attempts.size>5000)for(const [k,v] of attempts)if(now-v.since>=3600000)attempts.delete(k);
  if(++a.n>REPORTS_PER_HOUR)throw new hidra.HidraError(429,"rate_limited","Relatórios demais nesta hora.");
  if(store.row("SELECT COUNT(*) n FROM hidra_reports WHERE device_id=? AND created_at>?",device.id,now-3600000).n>=REPORTS_PER_HOUR)
    throw new hidra.HidraError(429,"rate_limited","Relatórios demais nesta hora.");
  // Disco: teto global (prints + telagens) e do PC em 24 h, antes de abrir o relatório.
  hidra.checkStorage(device,buffer.length,{now});
  let plain;
  try{plain=zlib.gunzipSync(buffer,{maxOutputLength:MAX_JSON});}
  catch(error){
    if(error?.code==="ERR_BUFFER_TOO_LARGE"||/maxOutputLength|too large/i.test(String(error?.message)))throw new hidra.HidraError(413,"too_large","Relatório maior que 16 MB descomprimido.");
    throw new hidra.HidraError(400,"invalid_report","Relatório ilegível (envie JSON comprimido com gzip).");
  }
  // Conta '{' e '[' antes do parse: cada um vira um objeto/lista na memória.
  let open=0;
  for(let i=plain.indexOf(0x7B);i!==-1;i=plain.indexOf(0x7B,i+1))if(++open>MAX_OPEN)break;
  for(let i=plain.indexOf(0x5B);open<=MAX_OPEN&&i!==-1;i=plain.indexOf(0x5B,i+1))++open;
  if(open>MAX_OPEN)throw new hidra.HidraError(413,"too_large","Relatório com itens demais.");
  let json;
  try{json=JSON.parse(plain.toString("utf8"));}
  catch{throw new hidra.HidraError(400,"invalid_report","Relatório ilegível (envie JSON comprimido com gzip).");}
  plain=null;
  const report=sanitize(json);
  json=null;
  const last=store.row("SELECT created_at FROM hidra_reports WHERE device_id=? ORDER BY id DESC LIMIT 1",device.id);
  // "pedido" só pula o intervalo quando o site de fato pediu a telagem a este PC (comando entregue no sinal).
  const asked=report.reason==="pedido"&&hidra.takeAsk(device.id,"report",now);
  if(!asked&&last&&now-last.created_at<MIN_GAP_MS)throw new hidra.HidraError(429,"rate_limited","Relatórios muito seguidos.");
  const {counts,flags}=analyze(report);
  fs.mkdirSync(dir(),{recursive:true});
  const file=`${device.id}-${now}-${crypto.randomBytes(4).toString("hex")}.json.gz`;
  fs.writeFileSync(path.join(dir(),file),require("./hidra-crypto").seal(zlib.gzipSync(JSON.stringify({...report,flags}))),{mode:0o600});
  const game=store.row("SELECT game_id FROM hidra_devices WHERE id=?",device.id)?.game_id||null;
  const info=store.run("INSERT INTO hidra_reports(device_id,discord_id,file,bytes,reason,game_id,created_at,summary_json) VALUES(?,?,?,?,?,?,?,?)",
    device.id,device.discord_id,file,buffer.length,report.reason,game,now,JSON.stringify({counts,flags:flags.length,
      high:flags.filter(f=>f.severity==="high").length,truncated:report.truncated}));
  const id=Number(info.lastInsertRowid);
  if(report.reason==="pedido")store.run("UPDATE hidra_devices SET command=NULL WHERE id=? AND command='report'",device.id);
  // Os destaques médios/graves viram alertas (repetidos se juntam pelo dedupe de 30 min).
  const strong=flags.filter(f=>f.severity==="high"||f.severity==="medium").slice(0,40).map(f=>{
    const row=report.sections[f.section][f.index]||{};
    return {code:"REPORT_FLAG",severity:f.severity,label:LABEL[f.section]+" \u00b7 "+f.why,detail:clip(row.path||row.original||row.target||row.caminho||row.name||f.label,300)};
  });
  if(strong.length)hidra.addFindings(device,{findings:strong},{now});
  // Regras da staff rodam com este relatório (fontes usn, processos, janelas, acessos...).
  try{require("./hidra-regras").evaluateDevice(device,{now,report:{...report,flags}});}catch(error){console.error("[HIDRA] regras:",error.message);}
  return {id,flags:flags.length};
}

function reportsFor(discordId,limit=30){
  return store.all("SELECT id,device_id,reason,game_id,created_at,bytes,summary_json FROM hidra_reports WHERE discord_id=? ORDER BY id DESC LIMIT ?",String(discordId),limit)
    .map(r=>{let s={};try{s=JSON.parse(r.summary_json||"{}");}catch{s={};}return {...r,summary:s};});
}
/** Relatório completo para a tela da staff. null se não existe (ou já saiu pelos 7 dias). */
function loadReport(id){
  const row=store.row("SELECT r.*,d.device_name FROM hidra_reports r LEFT JOIN hidra_devices d ON d.id=r.device_id WHERE r.id=?",Number(id));
  if(!row||!/^[\w.-]+\.json\.gz$/.test(row.file))return null;
  const full=path.join(dir(),row.file);
  if(!fs.existsSync(full))return null;
  try{return {row,data:JSON.parse(zlib.gunzipSync(require("./hidra-crypto").open(fs.readFileSync(full))).toString("utf8"))};}catch{return null;}
}
function purgeOld(now=Date.now()){
  // Fase 1 (2026-12-05): telagem de conta banida não vence enquanto o ban estiver ativo (é a prova).
  const old=store.all("SELECT id,file FROM hidra_reports WHERE created_at<? AND discord_id NOT IN (SELECT discord_id FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL AND discord_id IS NOT NULL)",now-KEEP_MS);
  // Uma transação para o lote todo: apagar 1 a 1 fazia uma gravação em disco por linha (2 mil vencidos travavam
  // site e bot por 2 a 4 s). Se cair no meio, o banco volta atrás com alguns arquivos já apagados: loadReport
  // devolve null para esses e a próxima limpeza apaga as linhas (igual a hoje com 1 linha).
  store.tx(()=>{
    for(const r of old){
      if(/^[\w.-]+\.json\.gz$/.test(r.file))try{fs.unlinkSync(path.join(dir(),r.file));}catch{/* já apagado */}
      store.run("DELETE FROM hidra_reports WHERE id=?",r.id);
    }
  });
  return old.length;
}

module.exports={saveReport,reportsFor,loadReport,analyze,sanitize,purgeOld,SECTIONS,LABEL,MAX_GZ,dir};
