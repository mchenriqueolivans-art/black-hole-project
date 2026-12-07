"use strict";
/*
 * Hidra AC — motor de regras (dono, 2026-12-02; referência: linguagem de regras do SCXN).
 * A staff escreve regras em português na aba "Regras" do painel; o servidor avalia sozinho a cada
 * telagem, achado ou impressão digital que chega de um PC. Sinais fracos sozinhos, fortes quando juntos.
 *
 *   # comentário
 *   lista "familia_x" {
 *     nomes = "inject.exe", "menu.exe"
 *     hashes = "<sha256>"
 *   }
 *   regra "External Cheat [[{processo}]]" {
 *     id = external            # nome curto (usado por "exige")
 *     nivel = grave            # info | baixo | medio | alto | grave   (ou low/medium/high/severe)
 *     fonte = acessos          # de onde vêm os registros (ver FONTES)
 *     exige = overlay          # outra(s) regra(s) que precisam ter disparado no mesmo PC
 *     janela = 30m             # janela da correlação (padrão 30m)
 *     acesso contem "VM_WRITE" # condições: todas precisam valer (E)
 *     assinatura != valida
 *     qualquer { nome em familia_x ; sha256 em familia_x }   # OU
 *     nenhum { caminho comeca "C:\Program Files\" }          # exclusão
 *     quando < 24h             # tempo: idade do registro (24h, 30d, 15m)
 *     contagem >= 2            # quantos registros precisam casar (padrão >= 1)
 *   }
 *
 * Operadores: = != contem "nao contem" comeca termina ~ (expressão regular) em "nao em" > < >= <= existe.
 * Comparações sem diferenciar maiúsculas. "=" e "contem" aceitam vários valores separados por vírgula (OU).
 * Regra que dispara vira achado RULE_MATCH (alerta para a staff); nível info só fica no histórico.
 */
const crypto=require("node:crypto");
const store=require("./store");
const hidra=require("./hidra-ac");

const LEVELS={info:"info",baixo:"low",leve:"low",low:"low",medio:"medium","médio":"medium",medium:"medium",alto:"high",grave:"high",high:"high",severe:"high",severo:"high"};
// Fonte → de onde vêm os registros. "telagem:x" = seção x do último relatório; "achados" e "arquivos" vêm do banco.
const FONTES={
  usn:["telagem:usn"],disco:["telagem:usn"],prefetch:["telagem:prefetch"],bam:["telagem:bam"],pca:["telagem:pca"],
  lixeira:["telagem:recycle"],downloads:["telagem:downloads"],recentes:["telagem:recent"],logs:["telagem:game_logs"],
  executados:["telagem:prefetch","telagem:bam","telagem:pca","telagem:amcache","telagem:userassist","telagem:uso_dados"],
  // v1.19: Uso de dados (SRUM) - programas que usaram a internet, mesmo apagados.
  uso_dados:["telagem:uso_dados"],
  processos:["telagem:processos"],elevados:["telagem:processos"],janelas:["telagem:janelas"],acessos:["telagem:acessos"],
  drivers:["telagem:drivers"],servicos:["telagem:servicos"],tarefas:["telagem:tarefas"],autoruns:["telagem:autoruns"],
  ifeo:["telagem:ifeo"],wmi:["telagem:wmi"],defender:["telagem:defender"],eventos:["telagem:eventos"],hosts:["telagem:hosts"],
  programas:["telagem:programas"],certificados:["telagem:certificados"],amcache:["telagem:amcache"],userassist:["telagem:userassist"],
  crashes:["telagem:crashes"],conexoes:["telagem:conexoes"],rede:["telagem:rede"],usb:["telagem:usb"],pci:["telagem:pci"],
  injecao:["telagem:injecao"],achados:["db:achados"],arquivos:["db:arquivos"],hashes:["db:arquivos"]
};
// Nomes em inglês do relatório → nomes em português usados nas regras.
const ALIAS={path:"caminho",name:"nome",t:"quando",last_run:"quando",deleted_at:"quando",reason:"acao",size:"tamanho",
  original:"caminho",target:"alvo_atalho",exe:"nome",signer:"assinante",runs:"vezes",game:"jogo",vol:"volume",sha:"sha256"};
const OPS=["nao contem","nao em",">=","<=","!=","contem","comeca","termina","existe","=","~","em",">","<"];
const MAX_TEXT=100000;

class RuleError extends Error{constructor(line,msg){super(msg);this.line=line;}}

// ---- leitura do texto -------------------------------------------------------------------------
/** Separa um valor: "texto com espaço", palavra, número, duração; vários separados por vírgula. */
function parseValues(raw,line){
  const out=[];let s=raw.trim();
  while(s.length){
    let m;
    if(s[0]==='"'){const end=s.indexOf('"',1);if(end<0)throw new RuleError(line,"Faltou fechar as aspas.");out.push(s.slice(1,end));s=s.slice(end+1);}
    else if((m=/^[^,\s]+/.exec(s))){out.push(m[0]);s=s.slice(m[0].length);}
    s=s.trim();
    if(s.startsWith(","))s=s.slice(1).trim();
    else if(s.length)throw new RuleError(line,"Valor inesperado: "+s.slice(0,30));
  }
  if(!out.length)throw new RuleError(line,"Faltou o valor.");
  return out;
}
const DUR=/^(\d+)(s|m|h|d)$/i;
const durMs=v=>{const m=DUR.exec(String(v));return m?Number(m[1])*{s:1e3,m:6e4,h:36e5,d:864e5}[m[2].toLowerCase()]:null;};
/** Lê uma condição "campo op valor". */
function parseCond(text,line){
  const t=text.trim();
  for(const op of OPS){
    const re=new RegExp("^([A-Za-z_][A-Za-z0-9_.]*)\\s*"+op.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+(/[a-z]$/.test(op)?"(?=\\s|$)":"")+"\\s*(.*)$","i");
    const m=re.exec(t);
    if(!m)continue;
    const field=m[1].toLowerCase();
    if(op==="existe")return {field,op};
    const values=parseValues(m[2],line);
    if(op==="~"){
      if(values.some(v=>v.length>200))throw new RuleError(line,"Expressão regular grande demais (máximo 200 caracteres).");
      try{values.forEach(v=>new RegExp(v,"i"));}catch{throw new RuleError(line,"Expressão regular inválida: "+values[0]);}
    }
    return {field,op:op.toLowerCase(),values};
  }
  throw new RuleError(line,"Não entendi a condição: "+t.slice(0,60));
}
/** Texto → {rules, lists, errors}. Nunca lança: erros voltam com o número da linha. */
function parse(text){
  const errors=[],rules=[],lists={};
  const src=String(text||"");
  if(src.length>MAX_TEXT)return {rules,lists,errors:[{line:1,msg:"Texto grande demais (máximo 100 mil caracteres)."}]};
  const lines=src.split(/\r?\n/);
  // "qualquer { a ; b }" numa linha vira várias. Chaves dentro de aspas (ex.: "[[{processo}]]") não contam.
  const flat=[];
  lines.forEach((raw,i)=>{
    const l=raw.replace(/(^|\s)#.*$/,"").trim();
    if(!l)return;
    const push=t=>{if(t.trim())flat.push({text:t.trim(),line:i+1});};
    for(const part of l.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)){
      let p=part.trim();
      const open=/^(qualquer|nenhum)\s*\{\s*(.*)$/i.exec(p);
      if(open){push(open[1]+" {");p=open[2].trim();}
      if(p.endsWith("}")&&p!=="}"&&!/^(regra|lista)\s/i.test(p)){push(p.slice(0,-1));push("}");}
      else push(p);
    }
  });
  let cur=null,block=null,list=null;
  const ids=new Set();
  for(const {text:l,line} of flat){
    try{
      let m;
      if(!cur&&!list){
        if((m=/^regra\s+"([^"]{1,120})"\s*\{$/i.exec(l))){cur={name:m[1],line,conds:[],any:[],none:[],level:"medium",source:null,requires:[],window:30*60000,count:{op:">=",n:1}};continue;}
        if((m=/^lista\s+"([A-Za-z0-9_ .-]{1,60})"\s*\{$/i.exec(l))){list={name:m[1].toLowerCase(),values:new Set(),line};continue;}
        throw new RuleError(line,'Esperava "regra \\"nome\\" {" ou "lista \\"nome\\" {".');
      }
      if(list){
        if(l==="}"){lists[list.name]=list.values;list=null;continue;}
        if((m=/^(nomes|hashes|valores)\s*=\s*(.+)$/i.exec(l))){for(const v of parseValues(m[2],line))list.values.add(v.toLowerCase());continue;}
        throw new RuleError(line,'Na lista use: nomes = "a.exe", "b.exe"  ou  hashes = "<sha256>".');
      }
      if(block){
        if(l==="}"){block=null;continue;}
        block.push(parseCond(l,line));continue;
      }
      if(l==="}"){
        if(!cur.source)throw new RuleError(cur.line,`A regra "${cur.name}" precisa de "fonte = ...".`);
        cur.key=cur.id||("r"+crypto.createHash("sha1").update(cur.name).digest("hex").slice(0,8));
        if(ids.has(cur.key))throw new RuleError(cur.line,`Há duas regras com o id "${cur.key}".`);
        ids.add(cur.key);rules.push(cur);cur=null;continue;
      }
      if((m=/^(qualquer|nenhum)\s*\{$/i.exec(l))){block=[];(m[1].toLowerCase()==="qualquer"?cur.any:cur.none).push(block);continue;}
      if((m=/^(id|nivel|nível|fonte|exige|janela)\s*=\s*(.+)$/i.exec(l))){
        const key=m[1].toLowerCase().replace("í","i"),vals=parseValues(m[2],line);
        if(key==="id"){if(!/^[A-Za-z0-9_-]{1,40}$/.test(vals[0]))throw new RuleError(line,"id só com letras, números, _ e -.");cur.id=vals[0].toLowerCase();}
        else if(key==="nivel"){const lv=LEVELS[vals[0].toLowerCase()];if(!lv)throw new RuleError(line,"Nível inválido (use info, baixo, medio, alto ou grave).");cur.level=lv;}
        else if(key==="fonte"){const f=vals[0].toLowerCase();if(!FONTES[f])throw new RuleError(line,"Fonte desconhecida: "+f+". Fontes: "+Object.keys(FONTES).join(", ")+".");cur.source=f;}
        else if(key==="exige")cur.requires=vals.map(v=>v.toLowerCase());
        else{const ms=durMs(vals[0]);if(!ms)throw new RuleError(line,"Janela inválida (ex.: 30m, 2h, 1d).");cur.window=ms;}
        continue;
      }
      if((m=/^contagem\s*(>=|<=|>|<|=)\s*(\d{1,5})$/i.exec(l))){cur.count={op:m[1],n:Number(m[2])};continue;}
      cur.conds.push(parseCond(l,line));
    }catch(error){
      errors.push({line:error.line||line,msg:error.message});
      if(error instanceof RuleError&&cur&&l==="}")cur=null;
    }
  }
  if(cur)errors.push({line:cur.line,msg:`A regra "${cur.name}" não foi fechada com }.`});
  if(list)errors.push({line:list.line,msg:`A lista "${list.name}" não foi fechada com }.`});
  for(const r of rules){
    for(const c of [...r.conds,...r.any.flat(),...r.none.flat()])
      if((c.op==="em"||c.op==="nao em")&&!lists[String(c.values[0]).toLowerCase()])errors.push({line:r.line,msg:`A regra "${r.name}" usa a lista "${c.values[0]}", que não existe.`});
    for(const req of r.requires)if(!rules.some(x=>x.key===req))errors.push({line:r.line,msg:`A regra "${r.name}" exige "${req}", mas nenhuma regra tem esse id.`});
  }
  return {rules,lists,errors};
}

// ---- registros ----------------------------------------------------------------------------------
const base=p=>String(p||"").split(/[\\/]/).pop();
function normalize(rec,extra={}){
  const out={...extra};
  for(const [k,v] of Object.entries(rec||{})){if(v==null||typeof v==="object")continue;out[k.toLowerCase()]=v;const a=ALIAS[k.toLowerCase()];if(a&&out[a]==null)out[a]=v;}
  if(out.nome==null&&(out.caminho||out.processo))out.nome=base(out.caminho||out.processo);
  if(typeof out.nome==="string")out.nome_base=base(out.nome);
  if(out.quando==null)out.quando=out.inicio??out.ultima??out.instalado_em??null;
  if(extra.secao==="eventos"&&out.evento==null)out.evento=out.id;
  return out;
}
const reportCache=new Map();   // device_id → {id,data}; os mais recentes ficam
const REPORT_CACHE_MAX=6;
/** Registros de cada fonte para um PC: último relatório de telagem (até 6 h), achados (2 h) e arquivos vistos. */
function sourcesFor(device,{now=Date.now(),report=null}={}){
  const cache={};
  // O relatório só é aberto (decifrar + descomprimir + ler) se alguma regra usar uma fonte de telagem, e o
  // último aberto de cada PC fica na memória: achados chegam a cada poucos segundos e não podem reler o disco.
  let rep=report,loaded=Boolean(report);
  const getReport=()=>{
    if(loaded)return rep;
    loaded=true;
    const r=store.row("SELECT id FROM hidra_reports WHERE device_id=? AND created_at>? ORDER BY id DESC LIMIT 1",device.id,now-6*36e5);
    if(!r)return rep=null;
    const hit=reportCache.get(device.id);
    if(hit&&hit.id===r.id)return rep=hit.data;
    rep=require("./hidra-telagem").loadReport(r.id)?.data||null;
    if(rep){reportCache.delete(device.id);reportCache.set(device.id,{id:r.id,data:rep});
      while(reportCache.size>REPORT_CACHE_MAX)reportCache.delete(reportCache.keys().next().value);}
    return rep;
  };
  return name=>{
    if(cache[name])return cache[name];
    const out=[];
    for(const s of FONTES[name]||[]){
      if(s.startsWith("telagem:")){const sec=s.slice(8);for(const r of getReport()?.sections?.[sec]||[])out.push(normalize(r,{secao:sec}));}
      else if(s==="db:achados"){
        for(const f of store.all("SELECT code,severity,label,detail,data_json,last_seen FROM hidra_findings WHERE device_id=? AND last_seen>? AND code!='RULE_MATCH'",device.id,now-2*36e5)){
          let d={};try{d=JSON.parse(f.data_json||"{}");}catch{d={};}
          out.push(normalize({...d},{codigo:f.code,nivel:f.severity,nome_achado:f.label,detalhe:f.detail,quando:new Date(f.last_seen).toISOString()}));
        }
      }else if(s==="db:arquivos"){
        for(const a of store.all(`SELECT s.sha256,s.name,s.path,s.source,s.last_seen,s.signer FROM hidra_file_sightings s JOIN hidra_files f ON f.sha256=s.sha256 WHERE s.device_id=?`,device.id))
          out.push(normalize({sha256:a.sha256,nome:a.name,caminho:a.path,origem:a.source,assinante:a.signer,assinatura:a.signer?"valida":"nenhuma",quando:new Date(a.last_seen).toISOString()}));
      }
    }
    if(name==="elevados")return cache[name]=out.filter(r=>r.elevado===true||r.elevado==="true"||r.elevado===1);
    return cache[name]=out;
  };
}

// ---- avaliação ----------------------------------------------------------------------------------
const lower=v=>String(v??"").toLowerCase();
function testCond(c,rec,lists,now){
  const val=rec[c.field];
  if(c.op==="existe")return val!=null&&val!=="";
  const vs=c.values;
  const dur=durMs(vs[0]);
  if(dur!=null&&["<",">","<=",">="].includes(c.op)){
    const at=Date.parse(val);if(!at)return false;
    const age=now-at;return c.op==="<"?age<dur:c.op===">"?age>dur:c.op==="<="?age<=dur:age>=dur;
  }
  if(["<",">","<=",">="].includes(c.op)){const a=Number(val),b=Number(vs[0]);if(!Number.isFinite(a)||!Number.isFinite(b))return false;
    return c.op==="<"?a<b:c.op===">"?a>b:c.op==="<="?a<=b:a>=b;}
  const s=lower(val);
  switch(c.op){
    case "=":return vs.some(v=>s===lower(v));
    case "!=":return vs.every(v=>s!==lower(v));
    case "contem":return vs.some(v=>s.includes(lower(v)));
    case "nao contem":return vs.every(v=>!s.includes(lower(v)));
    case "comeca":return vs.some(v=>s.startsWith(lower(v)));
    case "termina":return vs.some(v=>s.endsWith(lower(v)));
    case "~":return vs.some(v=>new RegExp(v,"i").test(String(val??"")));
    case "em":{const set=lists[lower(vs[0])];return Boolean(set)&&(set.has(s)||set.has(lower(base(s))));}
    case "nao em":{const set=lists[lower(vs[0])];return !set||!(set.has(s)||set.has(lower(base(s))));}
    default:return false;
  }
}
function matches(rule,rec,lists,now){
  return rule.conds.every(c=>testCond(c,rec,lists,now))
    &&rule.any.every(block=>block.some(c=>testCond(c,rec,lists,now)))
    &&rule.none.every(block=>!block.some(c=>testCond(c,rec,lists,now)));
}
const countOk=(n,{op,n:k})=>op===">="?n>=k:op===">"?n>k:op==="<="?n<=k:op==="<"?n<k:n===k;
const render=(name,rec)=>name.replace(/\[\[|\]\]/g,"").replace(/\{([a-z0-9_]+)\}/gi,(_,f)=>String(rec?.[f.toLowerCase()]??"?")).slice(0,80);
/** Ordena para "exige" funcionar no mesmo passe (dependências primeiro). */
function ordered(rules){
  const out=[],seen=new Set(),byKey=new Map(rules.map(r=>[r.key,r]));
  const visit=(r,stack=new Set())=>{if(seen.has(r.key)||stack.has(r.key))return;stack.add(r.key);for(const k of r.requires)if(byKey.has(k))visit(byKey.get(k),stack);seen.add(r.key);out.push(r);};
  rules.forEach(r=>visit(r));return out;
}
/**
 * Avalia um conjunto de regras num PC. dryRun: não grava nada (botão "Testar").
 * Devolve [{rule,name,level,count,sample}] das regras que dispararam.
 */
/*
 * O próprio Hidra AC e o Otimizador BLACK HOLE nunca viram achado de regra (dono, 2026-12-02), em qualquer
 * conjunto de regras, inclusive os salvos pela staff. Lista de pastas em hidra-ac.js (trustedPath).
 */
function hidraOwn(r){
  return ["caminho","processo","nome","valor","detalhe"].some(k=>hidra.trustedPath(r?.[k]));
}
function run(device,parsed,{now=Date.now(),report=null,dryRun=false}={}){
  const get=sourcesFor(device,{now,report});
  const fired=[],firedNow=new Set();
  for(const rule of ordered(parsed.rules)){
    if(rule.requires.length&&!rule.requires.every(k=>firedNow.has(k)||(!dryRun&&store.row("SELECT 1 FROM hidra_rule_hits WHERE device_id=? AND rule_key=? AND fired_at>?",device.id,k,now-rule.window))))continue;
    const recs=get(rule.source).filter(r=>!hidraOwn(r)&&matches(rule,r,parsed.lists,now));
    if(!recs.length&&rule.count.op!=="<"&&rule.count.op!=="<=")continue;
    if(!countOk(recs.length,rule.count))continue;
    firedNow.add(rule.key);
    const name=render(rule.name,recs[0]);
    fired.push({rule:rule.key,name,level:rule.level,count:recs.length,sample:recs.slice(0,5)});
  }
  if(!dryRun&&fired.length){
    // Um disparo por regra e PC a cada 30 min (os repetidos só atualizam o horário): a tabela não cresce a cada avaliação.
    for(const f of fired){
      const r=store.run(`UPDATE hidra_rule_hits SET fired_at=?,count=?,rule_name=? WHERE id=(SELECT id FROM hidra_rule_hits
        WHERE device_id=? AND rule_key=? AND fired_at>? ORDER BY id DESC LIMIT 1)`,now,f.count,f.name,device.id,f.rule,now-30*60000);
      if(!r.changes)store.run("INSERT INTO hidra_rule_hits(device_id,rule_key,rule_name,count,fired_at) VALUES(?,?,?,?,?)",device.id,f.rule,f.name,f.count,now);
    }
    const s=f=>f.sample[0]||{};
    hidra.addFindings(device,{findings:fired.slice(0,50).map(f=>({code:"RULE_MATCH",severity:f.level,label:f.name,
      detail:String(s(f).caminho||s(f).nome||s(f).detalhe||s(f).processo||"")+(f.count>1?` (+${f.count-1})`:""),data:{regra:f.rule,contagem:f.count}}))},{now});
  }
  return fired;
}

// ---- conjunto ativo e gravação ----------------------------------------------------------------
const DEFAULT_TEXT=`# Regras do Hidra AC. Sinais fracos sozinhos, fortes quando juntos.
# Cada regra: nome, nível (info, baixo, medio, alto, grave), fonte e condições. Veja a ajuda abaixo do editor.

regra "Overlay escondido da captura" {
    id = overlay
    nivel = info
    fonte = janelas
    captura = escondida
}

regra "Cheat externo [[{processo}]]" {
    nivel = grave
    fonte = acessos
    exige = overlay
    acesso contem "VM_WRITE"
    assinatura != valida
}

regra "Executável apagado depois de rodar [[{nome}]]" {
    nivel = alto
    fonte = usn
    acao contem "FILE_DELETE"
    nome termina ".exe"
    quando < 2h
    nenhum {
        caminho contem "\\AppData\\Local\\Temp\\"
    }
}

regra "Exclusão do Defender em pasta de usuário [[{valor}]]" {
    nivel = alto
    fonte = defender
    tipo comeca "exclusao"
    qualquer {
        valor contem "\\Downloads"
        valor contem "\\Desktop"
        valor contem "\\AppData"
    }
}

# ---- 2026-12-02: mais regras (rastros que as ferramentas de telagem das ligas procuram) ----

regra "Mapeador de driver ou spoofer de HWID executado [[{nome}]]" {
    nivel = grave
    fonte = executados
    quando < 7d
    nome ~ "kdmapper|spoof|woofer|hwid ?chang"
}

regra "Ferramenta de cheat executada [[{nome}]]" {
    nivel = alto
    fonte = executados
    quando < 7d
    nome ~ "cheat ?engine|extreme ?injector|xenos|ksdumper|reclass|dll ?inject|injector"
}

regra "Driver sem assinatura válida fora do Windows [[{nome}]]" {
    nivel = alto
    fonte = drivers
    assinatura != valida
    nenhum {
        caminho contem "\\Windows\\"
    }
}

regra "Driver ou serviço instalado há pouco [[{mensagem}]]" {
    nivel = medio
    fonte = eventos
    evento = 7045
    quando < 2h
}

regra "Proteção do Defender desligada" {
    nivel = medio
    fonte = eventos
    evento = 5001
    quando < 24h
}

regra "Arquivo hosts bloqueando o Hidra [[{host}]]" {
    nivel = grave
    fonte = hosts
    qualquer {
        host contem "blackholecup"
        host contem "squareweb"
    }
}

regra "Programa sequestrado pelo IFEO [[{programa}]]" {
    nivel = alto
    fonte = ifeo
    debugger existe
    nenhum {
        debugger contem "procexp"
        debugger contem "systeminformer"
        debugger contem "processhacker"
    }
}

regra "Persistência escondida pelo WMI [[{consumidor}]]" {
    nivel = alto
    fonte = wmi
    comando existe
    nenhum {
        filtro contem "SCM Event Log"
    }
}

regra "Tarefa agendada escondida [[{nome}]]" {
    nivel = medio
    fonte = tarefas
    escondida = true
    nenhum {
        nome comeca "\\Microsoft\\"
        autor contem "Microsoft"
    }
}

regra "Executável jogado na lixeira hoje [[{nome}]]" {
    nivel = baixo
    fonte = lixeira
    nome termina ".exe", ".dll", ".sys"
    quando < 24h
}

regra "Certificado raiz fora do padrão [[{assunto}]]" {
    nivel = baixo
    fonte = certificados
    assunto existe
}

regra "Injetor no PC" {
    id = injetor
    nivel = info
    fonte = injecao
    assinatura != valida
}

regra "Injetor + programa mexendo no jogo [[{processo}]]" {
    nivel = grave
    fonte = acessos
    exige = injetor
    assinatura != valida
    qualquer {
        acesso contem "VM_WRITE"
        acesso contem "CREATE_THREAD"
    }
}
`;
let cache=null;
function activeSet(){
  if(cache)return cache;
  const row=store.row("SELECT id,text,created_at,created_by FROM hidra_rule_sets WHERE active=1 ORDER BY id DESC LIMIT 1");
  const text=row?row.text:DEFAULT_TEXT;
  const parsed=parse(text);
  cache={id:row?.id||null,text,parsed,created_at:row?.created_at||null,created_by:row?.created_by||null};
  return cache;
}
/** Salva uma nova versão (só se não tiver erros). */
function save(adminId,text,{now=Date.now()}={}){
  const parsed=parse(text);
  if(parsed.errors.length)return {ok:false,errors:parsed.errors};
  store.tx(()=>{
    store.run("UPDATE hidra_rule_sets SET active=0 WHERE active=1");
    store.run("INSERT INTO hidra_rule_sets(text,active,created_by,created_at) VALUES(?,1,?,?)",String(text),String(adminId),now);
  });
  store.audit("hidra.rules.save",null,String(adminId),parsed.rules.length+" regra(s)");
  cache=null;
  return {ok:true,rules:parsed.rules.length};
}
function versions(limit=10){
  return store.all("SELECT r.id,r.active,r.created_at,length(r.text) size,a.display_name,a.username FROM hidra_rule_sets r LEFT JOIN user_accounts a ON a.discord_id=r.created_by ORDER BY r.id DESC LIMIT ?",limit);
}
function restore(adminId,id){
  const row=store.row("SELECT text FROM hidra_rule_sets WHERE id=?",Number(id));
  if(!row)throw new hidra.HidraError(404,"not_found","Versão não encontrada.");
  return save(adminId,row.text);
}
/** Chamado quando chega telagem, achado ou arquivo de um PC. Segura 5 s por PC para não repetir à toa. */
const lastRun=new Map();
function evaluateDevice(device,{now=Date.now(),report=null,force=false}={}){
  if(!force&&!report&&now-(lastRun.get(device.id)||0)<5000)return [];
  lastRun.set(device.id,now);
  const set=activeSet();
  if(!set.parsed.rules.length)return [];
  return run(device,set.parsed,{now,report});
}
function hitsFor(discordId,limit=50){
  return store.all(`SELECT h.rule_key,h.rule_name,h.count,h.fired_at,d.device_name FROM hidra_rule_hits h JOIN hidra_devices d ON d.id=h.device_id
    WHERE d.discord_id=? ORDER BY h.id DESC LIMIT ?`,String(discordId),limit);
}

module.exports={parse,run,save,versions,restore,activeSet,evaluateDevice,hitsFor,FONTES,DEFAULT_TEXT,LEVELS,_invalidate:()=>{cache=null;},_test:{hidraOwn}};
