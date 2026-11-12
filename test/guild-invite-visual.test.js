"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const vm=require("node:vm");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-invite-visual-"));
Object.assign(process.env,{DB_PATH:path.join(temp,"test.sqlite"),BACKUP_INTERVAL_HOURS:"0",
  MP_PAYMENTS_ENABLED:"false",PUBLIC_BASE_URL:"https://blackholecup-bot.squareweb.app"});
const requestContext=require("../src/request-context");
const {guildDirectory}=require("../web/components/guilds");
const store=require("../src/store");

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("painel mostra oito dígitos e inicia a experiência sem botão ou envio real",()=>{
  const session={userId:"2222222222222222222",csrf:"a".repeat(64),isAdmin:false};
  const html=requestContext.run({session},()=>guildDirectory(session));
  assert.match(html,/data-guild-invite-demo/);
  assert.equal((html.match(/class="bh-code-cell"/g)||[]).length,8);
  assert.match(html,/data-mode="numeric"/);
  assert.match(html,/Digite os 8 números/);
  assert.doesNotMatch(html,/action="\/guildas\/entrar"/,
    "a demonstração visual não envia o convite ao servidor");
  assert.doesNotMatch(html,/>\s*(?:Verificar código|Entrar na guilda)\s*</);
  assert.doesNotMatch(html,/<strong>Entrada confirmada<\/strong>/,
    "o estado final usa o título do painel, sem repetir a confirmação");
  assert.match(html,/role="status"[^>]*aria-live="polite"[\s\S]*Entrada confirmada\. O ID da guilda foi reconhecido\./,
    "o sucesso visual também é anunciado por leitor de tela");
  assert.match(html,/ui\/code-input\.js\?v=[a-f0-9]{16}/);
  assert.match(html,/ui\/guild-invite-demo\.js\?v=[a-f0-9]{16}/);
});

test("o painel reorganiza os oito dígitos pela própria largura",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../web/pages.css"),"utf8");
  assert.match(css,/\.bh-invite-demo\{[^}]*container-type:\s*inline-size/);
  assert.match(css,/@container\s*\(max-width:\s*34rem\)[\s\S]*?\.bh-invite-demo \.bh-code-cells\{[^}]*flex-wrap:\s*wrap/);
});

function node(){
  const events=new Map(),classes=new Set();
  return {hidden:false,dataset:{},textContent:"",
    classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)},
    addEventListener:(name,callback)=>events.set(name,callback),
    emit(name,event={}){return events.get(name)?.(event);}};
}

function demo(){
  const scriptPath=path.join(__dirname,"../web/ui/guild-invite-demo.js");
  const source=fs.existsSync(scriptPath)?fs.readFileSync(scriptPath,"utf8"):"";
  const root=node(),field=node(),success=node(),title=node(),description=node();
  success.hidden=true;
  title.textContent="Entrar com convite";
  description.textContent="Digite o ID de 8 dígitos enviado pelo líder.";
  const states=[];
  field.bhCode={setState:(state,message)=>states.push([state,message])};
  root.querySelector=selector=>({"[data-bh-code]":field,"[data-invite-success]":success,
    "[data-invite-title]":title,"[data-invite-description]":description}[selector]||null);
  const timers=new Map(),cleared=[];
  let nextTimer=0;
  const activeElement={value:"8",blurred:0,ranges:[],
    setSelectionRange(start,end){this.ranges.push([start,end]);},blur(){this.blurred++;}};
  const outside={value:"criar",blurred:0,ranges:[],
    setSelectionRange(start,end){this.ranges.push([start,end]);},blur(){this.blurred++;}};
  field.contains=candidate=>candidate===activeElement;
  const document={readyState:"complete",activeElement,documentElement:{classList:{contains:()=>false}},
    querySelectorAll:selector=>selector==="[data-guild-invite-demo]"?[root]:[]},
    context={window:{},document,
    setTimeout(callback,delay){const id=++nextTimer;timers.set(id,{callback,delay});return id;},
    clearTimeout(id){cleared.push(id);timers.delete(id);}};
  new vm.Script(source,{filename:"web/ui/guild-invite-demo.js"}).runInContext(vm.createContext(context));
  return {root,field,success,title,description,states,timers,cleared,activeElement,outside,document};
}

test("o oitavo dígito verifica automaticamente uma vez e confirma em verde",()=>{
  const view=demo();
  view.field.emit("bh:code-complete",{detail:{value:"12345678"}});
  assert.deepEqual(view.states,[["checking","Verificando ID da guilda…"]]);
  assert.ok(view.root.classList.contains("is-verifying"));
  assert.equal(view.timers.size,1);

  view.field.emit("bh:code-complete",{detail:{value:"87654321"}});
  assert.equal(view.timers.size,1,"uma nova sequência substitui o temporizador anterior");
  assert.deepEqual(view.cleared,[1]);
  const pending=[...view.timers.values()][0];
  assert.ok(pending.delay>=600&&pending.delay<=1400);
  pending.callback();

  assert.deepEqual(view.states.at(-1),["ok",""],"o sucesso não repete a mesma mensagem sob as células");
  assert.ok(view.root.classList.contains("is-confirmed"));
  assert.equal(view.root.classList.contains("is-verifying"),false);
  assert.equal(view.success.hidden,false);
  assert.equal(view.title.textContent,"Entrada confirmada","o título assume o estado final após os dígitos sumirem");
  assert.equal(view.description.textContent,"O ID da guilda foi reconhecido.");
  assert.equal(view.activeElement.blurred,1,"a confirmação remove o foco dourado do último dígito");
  assert.deepEqual(view.activeElement.ranges,[[1,1]],"a seleção do último número também é recolhida");
});

test("a confirmação não remove o foco se a pessoa já voltou ao formulário de criação",()=>{
  const view=demo();
  view.field.emit("bh:code-complete",{detail:{value:"12345678"}});
  view.document.activeElement=view.outside;
  [...view.timers.values()][0].callback();
  assert.equal(view.outside.blurred,0);
  assert.deepEqual(view.outside.ranges,[]);
});
