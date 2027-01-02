"use strict";
/*
 * Perfil de jogador v2 (dono, 2026-12-05): página de links /@nick (estilo Linktree) com contador
 * de cliques, funções no time, horários, links extras e as medalhas
 * automáticas. Tudo fica na tabela player_hub (migração 44), fora do profile_json, para o
 * formulário da ficha nunca apagar estes dados.
 *
 * Medalhas: Fundador (guilda), Criador de conteúdo, Perfil completo e Setup. A raridade é a
 * porcentagem de contas que têm cada uma, recalculada a cada 30 minutos.
 */
const store=require("./store");
const community=require("./community");
const {GAMES}=require("./games");

const ID=/^\d{16,22}$/;
const HANDLE=/^[a-z0-9](?:[a-z0-9_.]{1,18}[a-z0-9])$/;
// Endereços do site e palavras que não podem virar @nick.
const RESERVED=new Set(["admin","adm","blackhole","black.hole","black_hole","bhe","suporte","ajuda","loja","jogos","campeonatos",
  "ranking","perfil","guilda","guildas","hermes","hidra","cofre","painel","staff","moderacao","oficial","api","login","entrar","sair",
  "minha.conta","minha_conta","carteira","afiliados","void","sistema","root","null","undefined","teste",
  // Pagamento e "oficial" (auditoria, 2026-12-06): ninguém se passa pela organização num link de Pix.
  "pix","pagamento","pagamentos","pagar","premio","premios","premiacao","saque","saques","deposito","financeiro","cobranca",
  "checkout","reembolso","mercadopago","mercado.pago","blackholecup","blackhole.cup","blackhole_cup","bhcup","oficial.blackhole",
  "blackhole.oficial","blackhole_oficial","administrador","administracao","organizacao","moderador","mod","seguranca","discord","dono"]);
// Partes de um @ (separadas por . ou _) que também não podem aparecer: "pix_blackhole", "suporte.oficial".
const RESERVED_PARTS=new Set(["admin","adm","blackhole","blackholecup","bhcup","oficial","suporte","staff","pix","pagamento","pagamentos",
  "premio","premios","saque","cofre","painel","moderacao","financeiro"]);
// Número no fim não disfarça: "pix2", "admin_01" e "staff.bh7" também são reservados.
const reservedPart=part=>RESERVED_PARTS.has(String(part).replace(/\d+$/,""));
const reservedHandle=v=>RESERVED.has(v)||v.split(/[._]+/).some(reservedPart);

const FUNCOES=Object.freeze([["igl","IGL (capitão)"],["entry","Entry"],["suporte","Suporte"],["sniper","Sniper / AWP"],["lurker","Lurker"],["flex","Flex"],["coach","Coach"],["analista","Analista"]]);
const HORARIOS=Object.freeze([["manha","Manhã"],["tarde","Tarde"],["noite","Noite"],["madrugada","Madrugada"],["fds","Fim de semana"]]);
const ACCENTS=Object.freeze(["roxo","azul","rosa","verde","laranja","branco"]);
const MAX_LINKS=6;
/*
 * Aparência do perfil (dono, 2026-12-06): fundo do cartão, moldura da foto, efeito do nome e as
 * 3 medalhas da vitrine (Meu perfil › Aparência). Por enquanto tudo liberado; as missões vão
 * desbloquear depois.
 */
const LOOK=Object.freeze({
  fundo:Object.freeze([["padrao","Padrão"],["meteoros","Meteoros"],["cristais","Cristais"],["chuva","Chuva digital"],["orbita","Órbita"],["synthwave","Synthwave"],
    ["aurora","Aurora cósmica"],["hiperespaco","Hiperespaço"],["supernova","Supernova"],["singularidade","Singularidade"],["ouro","Chuva de prata"]]),
  moldura:Object.freeze([["nenhuma","Padrão"],["neon","Neon roxo"],["fogo","Fogo"],["gelo","Gelo"],["buraco","Buraco negro"],
    ["glitch","Glitch"],["anel","Anel orbital"],["diamante","Diamante"],["supernova","Supernova"],["coroa","Coroa lendária"],
    ["dragao","Dragão do vazio"],["cristal","Cristal negro"],["estilhaco","Coroa quebrada"],["horizonte","Horizonte de eventos"]]),
  efeito:Object.freeze([["padrao","Padrão"],["roxo","Gradiente roxo"],["fogo","Gradiente fogo"],["gelo","Gradiente gelo"],["brilho","Brilho"],["animado","Animado"],
    ["neon","Neon pulsante"],["arcoiris","Arco-íris"],["galaxia","Galáxia"],["ouro","Ouro"]]),
  // Título embaixo do nome (dono, 2 Jan 2027): só sai na Lendária e na Singularidade. Não é o elo do rank.
  titulo:Object.freeze([["nenhum","Nenhum"],["vazio","Vazio"],["antimateria","Antimatéria"]]),
});
/*
 * Itens que SÓ saem nas Box (dono, 2 Jan 2027: o que sai na Box não sai no passe). Aparecem em Aparência com cadeado
 * "Box"; temItemDeCaixa() olha itens_conta, onde src/boxes.js grava o que a conta ganhou.
 */
const SO_CAIXA=Object.freeze({
  fundo:Object.freeze(["cristais","meteoros","chuva","orbita","aurora","hiperespaco","ouro"]),
  moldura:Object.freeze(["gelo","fogo","glitch","anel","coroa","dragao","cristal","estilhaco","horizonte"]),
  efeito:Object.freeze(["roxo","gelo","fogo","neon","arcoiris"]),
  titulo:Object.freeze(["vazio","antimateria"]),
});
const soCaixa=(campo,id)=>(SO_CAIXA[campo]||[]).includes(id);
/** Item que a conta ganhou numa Box (src/boxes.js). */
const temItemDeCaixa=(discordId,campo,id)=>Boolean(store.row("SELECT 1 x FROM itens_conta WHERE discord_id=? AND campo=? AND item=?",String(discordId),String(campo),String(id)));
const lookOf=v=>{
  const o=v&&typeof v==="object"?v:{};
  const pega=(k,def)=>LOOK[k].some(([id])=>id===o[k])?o[k]:def;
  return {fundo:pega("fundo","padrao"),moldura:pega("moldura","nenhuma"),efeito:pega("efeito","padrao"),titulo:pega("titulo","nenhum")};
};

/*
 * Jogo padrão (dono, 29 Dez 2026): a pessoa escolhe em Configurações e, ao abrir a BLACK HOLE, cai direto na
 * página desse jogo. Vazio = abre o Início. Jogo que saiu da lista deixa de valer sozinho.
 */
const jogoValido=v=>GAMES.some(g=>g.id===v)?v:"";
/** Página do jogo padrão ("" quando a pessoa não escolheu). Só lê: não cria @nick nem linha nova. */
function paginaPadrao(discordId){
  const r=row(discordId),id=jogoValido(parse(r&&r.data_json).jogo);
  return id?"/jogo/"+id:"";
}
/** Grava o jogo padrão; vazio volta a abrir o Início. */
function salvarJogoPadrao(discordId,valor){
  if(!community.account(discordId))throw fail("Conta não encontrada.");
  const id=String(valor||"").trim();
  if(id&&!jogoValido(id))throw fail("Escolha um jogo da lista.");
  const next=plain(hub(discordId));
  next.jogo=id;
  write(discordId,next,undefined);
  return id;
}

const parse=json=>{try{const v=JSON.parse(json||"{}");return v&&typeof v==="object"&&!Array.isArray(v)?v:{};}catch{return {};}};
const short=(v,max)=>String(v==null?"":v).replace(/[\u0000-\u001f\u007f<>]+/g," ").replace(/\s+/g," ").trim().slice(0,max);
function httpsUrl(value){
  const s=String(value||"").trim();
  if(!s||s.length>300)return "";
  try{const u=new URL(s);return u.protocol==="https:"&&u.hostname.includes(".")?u.href:"";}catch{return "";}
}
const today=()=>new Date().toISOString().slice(0,10);

/*
 * Histórico de @ (auditoria, 2026-12-06): a overlay da live acha o streamer pelo @ (?u=) e o QR já
 * impresso leva a /@nick. O @ que uma conta larga fica guardado para ELA por 90 dias: outra conta
 * não pega, o @ antigo continua levando à mesma conta e a página /@antigo manda para o @ novo.
 * Cada conta guarda NO MÁXIMO o último @ que largou (revisão, 2026-12-06): ao trocar de novo, o
 * guardado antes volta a ficar livre. Sem isso, 10 trocas seguidas prendiam 10 nomes de streamer
 * e /@nome levava para a conta. Linhas vencidas saem a cada troca. Tabela própria criada aqui
 * (não é migração).
 */
const HANDLE_HOLD_MS=90*24*60*60*1000;
let historyReady=false;
function ensureHistory(){
  if(historyReady)return;
  store.run(`CREATE TABLE IF NOT EXISTS player_handle_history(
    handle TEXT PRIMARY KEY COLLATE NOCASE,
    discord_id TEXT NOT NULL,
    liberado_em INTEGER NOT NULL)`);
  store.run("CREATE INDEX IF NOT EXISTS player_handle_history_conta ON player_handle_history(discord_id)");
  store.run("CREATE INDEX IF NOT EXISTS player_handle_history_liberado ON player_handle_history(liberado_em)");
  historyReady=true;
}
/** Conta que largou este @ há menos de 90 dias (ou null). */
function heldBy(handle,now=Date.now()){
  ensureHistory();
  const r=store.row("SELECT discord_id FROM player_handle_history WHERE handle=? AND liberado_em>?",String(handle),now-HANDLE_HOLD_MS);
  return r?r.discord_id:null;
}
/** Grava o @ novo; o antigo (se houver) fica guardado para a mesma conta, no lugar do que ela guardava. */
function writeHandle(discordId,data,handle,previous,now=Date.now()){
  ensureHistory();
  store.tx(()=>{
    write(discordId,data,handle);
    store.run("DELETE FROM player_handle_history WHERE handle=?",handle);
    if(previous&&previous!==handle){
      // Só o último @ largado: o que esta conta guardava antes fica livre para os outros.
      store.run("DELETE FROM player_handle_history WHERE discord_id=?",String(discordId));
      store.run(`INSERT INTO player_handle_history(handle,discord_id,liberado_em) VALUES(?,?,?)
        ON CONFLICT(handle) DO UPDATE SET discord_id=excluded.discord_id,liberado_em=excluded.liberado_em`,previous,String(discordId),now);
    }
    // Limpeza barata (índice em liberado_em): o que passou dos 90 dias sai da tabela.
    store.run("DELETE FROM player_handle_history WHERE liberado_em<=?",now-HANDLE_HOLD_MS);
  });
}

function row(discordId){
  if(!ID.test(String(discordId||"")))return null;
  return store.row("SELECT discord_id,handle,data_json FROM player_hub WHERE discord_id=?",String(discordId))||null;
}
/**
 * @nick automático (dono, 2026-12-05: "a página de links já deveria ser automática"): quem
 * ainda não tem ganha um tirado do nome do Discord; se estiver em uso, ganha um número no fim.
 * A pessoa pode trocar depois, mas nunca fica sem página.
 */
function autoHandle(discordId){
  const account=community.account(discordId);
  if(!account)return "";
  let base=String(account.username||account.display_name||"").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9_.]+/g,"")
    .replace(/[_.]{2,}/g,".").replace(/^[_.]+|[_.]+$/g,"").slice(0,20).replace(/[_.]+$/,"");
  // Nome do Discord com parte reservada ("pix_blackhole"): tira a parte, senão o número no fim nunca resolve.
  if(base.split(/[._]+/).some(reservedPart))base=base.split(/[._]+/).filter(part=>part&&!reservedPart(part)).join("_").slice(0,20).replace(/[_.]+$/,"");
  if(base.length<3)base=("jogador"+base).slice(0,20);
  // @ guardado para outra conta (trocado há menos de 90 dias) também não serve.
  const free=v=>HANDLE.test(v)&&!/[_.]{2}/.test(v)&&!reservedHandle(v)&&!store.row("SELECT 1 FROM player_hub WHERE handle=?",v)&&
    [null,String(discordId)].includes(heldBy(v));
  let value=free(base)?base:"";
  for(let n=2;!value&&n<10000;n++){
    const tail=String(n),cut=base.slice(0,20-tail.length).replace(/[_.]+$/,"");
    if(free(cut+tail))value=cut+tail;
  }
  if(!value)return "";
  const current=row(discordId);
  writeHandle(discordId,current?plain(hubFrom(current)):plain(hubFrom(null)),value,null);
  return value;
}
/** Dados do hub já saneados (lista vazia quando a pessoa nunca mexeu). O @nick nasce sozinho. */
function hub(discordId){
  let r=row(discordId);
  if(ID.test(String(discordId||""))&&!(r&&r.handle)&&autoHandle(discordId))r=row(discordId);
  return hubFrom(r);
}
function hubFrom(r){
  const d=parse(r&&r.data_json);
  const pick=(list,allowed)=>Array.isArray(list)?[...new Set(list.map(String))].filter(k=>allowed.some(([id])=>id===k)):[];
  return {
    handle:r&&r.handle?String(r.handle):"",
    funcoes:pick(d.funcoes,FUNCOES),
    horarios:pick(d.horarios,HORARIOS),
    links:Array.isArray(d.links)?d.links.filter(l=>l&&typeof l.t==="string"&&httpsUrl(l.u)).slice(0,MAX_LINKS).map(l=>({t:short(l.t,32),u:httpsUrl(l.u)})):[],
    showcase:Array.isArray(d.showcase)?[...new Set(d.showcase.map(String))].filter(id=>ACHIEVEMENTS.some(a=>a.id===id)).slice(0,3):[],
    accent:ACCENTS.includes(d.accent)?d.accent:"roxo",
    look:lookOf(d.look),
    jogo:jogoValido(d.jogo),
  };
}
function write(discordId,data,handle){
  const current=row(discordId);
  const json=JSON.stringify(data);
  if(current)store.run("UPDATE player_hub SET data_json=?,handle=?,updated_at=CURRENT_TIMESTAMP WHERE discord_id=?",json,handle===undefined?current.handle:handle,String(discordId));
  else store.run("INSERT INTO player_hub(discord_id,handle,data_json) VALUES(?,?,?)",String(discordId),handle===undefined?null:handle,json);
}
const plain=h=>({funcoes:h.funcoes,horarios:h.horarios,links:h.links,showcase:h.showcase,accent:h.accent,look:h.look,jogo:h.jogo});

function fail(message){const e=new Error(message);e.expose=true;return e;}

/** Escolhe ou troca o @nick. Vazio remove a página de links. */
function setHandle(discordId,raw){
  if(!community.account(discordId))throw fail("Conta não encontrada.");
  const value=String(raw||"").trim().replace(/^@/,"").toLowerCase();
  const current=hub(discordId);
  if(!value)throw fail("Escolha um endereço: a página de links fica sempre no ar.");
  if(!HANDLE.test(value)||/[_.]{2}/.test(value))throw fail("Use de 3 a 20 letras, números, ponto ou _ (sem começar nem terminar com eles).");
  // Só barra o reservado quando o @ MUDA: quem já tinha um @ antigo (ex.: pedro_suporte) pode salvar de novo.
  if(value!==current.handle&&reservedHandle(value))throw fail("Esse @ é reservado. Escolha outro.");
  const owner=store.row("SELECT discord_id FROM player_hub WHERE handle=?",value);
  if(owner&&owner.discord_id!==String(discordId))throw fail("Esse @ já está em uso.");
  // A própria conta pode voltar ao @ antigo; outra conta espera os 90 dias.
  const held=heldBy(value);
  if(held&&held!==String(discordId))throw fail("Esse @ foi usado por outra conta há pouco tempo. Escolha outro.");
  writeHandle(discordId,plain(current),value,current.handle);
  return value;
}
/** Funções, horários, links extras e cor (formulários do perfil). */
function saveHub(discordId,values={}){
  if(!community.account(discordId))throw fail("Conta não encontrada.");
  const current=hub(discordId);
  const next=plain(current);
  if(values.funcoes!==undefined)next.funcoes=[].concat(values.funcoes).map(String).filter(k=>FUNCOES.some(([id])=>id===k)).slice(0,3);
  if(values.horarios!==undefined)next.horarios=[].concat(values.horarios).map(String).filter(k=>HORARIOS.some(([id])=>id===k));
  if(values.accent!==undefined)next.accent=ACCENTS.includes(values.accent)?values.accent:"roxo";
  if(values.links!==undefined){
    const out=[];
    for(const l of [].concat(values.links)){
      const t=short(l&&l.t,32),rawUrl=String(l&&l.u||"").trim();
      if(!t&&!rawUrl)continue;
      const u=httpsUrl(rawUrl);
      if(!u)throw fail(`O link "${t||rawUrl.slice(0,30)}" precisa começar com https://`);
      if(!t)throw fail("Dê um nome para cada link.");
      out.push({t,u});
      if(out.length>=MAX_LINKS)break;
    }
    next.links=out;
  }
  write(discordId,next,undefined);
  return hub(discordId);
}

/** Aparência: fundo, moldura, efeito do nome e até 3 medalhas (só as que a pessoa já tem). */
function saveLook(discordId,values={}){
  if(!community.account(discordId))throw fail("Conta não encontrada.");
  const next=plain(hub(discordId));
  const antes=lookOf(hub(discordId).look);
  next.look=lookOf({fundo:values.fundo,moldura:values.moldura,efeito:values.efeito,titulo:values.titulo===undefined?antes.titulo:values.titulo});
  // Itens do passe da temporada só depois do nível (src/missions.js). Carregado aqui para não dar ciclo.
  const missoes=require("./missions");
  const nivel=missoes.nivelAtual(discordId),temElite=missoes.elite(discordId);
  for(const campo of ["fundo","moldura","efeito","titulo"]){
    // Quem já usava o item antes de ele virar prêmio do passe continua com ele (dono, 2026-12-11).
    if(next.look[campo]===antes[campo])continue;
    const pede=missoes.trava(discordId,campo,next.look[campo],{nivel,temElite});
    if(pede==="elite")throw fail("Esse item é do Passe Elite da temporada.");
    if(pede==="caixa")throw fail("Esse item só sai nas Box.");
    if(pede)throw fail(`Esse item libera no nível ${pede} do passe da temporada.`);
  }
  if(values.medalhas!==undefined){
    const pedidas=[...new Set([].concat(values.medalhas).map(String))];
    if(pedidas.length>3)throw fail("Escolha no máximo 3 medalhas.");
    const tem=new Set(achievementsFor(discordId).filter(a=>a.unlocked).map(a=>a.id));
    next.showcase=pedidas.filter(id=>tem.has(id));
  }
  write(discordId,next,undefined);
  return hub(discordId);
}

/** Visuais que saíram da conta (Box estornada): quem estava usando volta para o padrão. */
function tirarVisuais(discordId,itens){
  if(!row(discordId))return;
  const next=plain(hub(discordId)),look={...lookOf(next.look)};let mudou=false;
  for(const i of itens)if(look[i.campo]===i.item){look[i.campo]=undefined;mudou=true;}
  if(mudou){next.look=lookOf(look);write(discordId,next,undefined);}
}

function byHandle(raw){
  const value=String(raw||"").trim().replace(/^@/,"").toLowerCase();
  if(!HANDLE.test(value))return null;
  const r=store.row("SELECT discord_id FROM player_hub WHERE handle=?",value);
  // @ antigo (trocado há menos de 90 dias) continua levando à MESMA conta.
  return r?r.discord_id:heldBy(value);
}

const SOCIAL=[["livepix","LivePix","Me apoie"],["twitch","Twitch",""],["youtube","YouTube",""],["tiktok","TikTok",""],["instagram","Instagram",""],["discord","Discord",""]];
/** Todos os links públicos da pessoa, na ordem da página: redes, extra da ficha e os links próprios. */
function linksOf(account,h=hub(account.discord_id)){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const soc=p.socials&&typeof p.socials==="object"?p.socials:{};
  const out=[];
  for(const [key,label,cta] of SOCIAL){const u=httpsUrl(soc[key]);if(u)out.push({key,label:cta?`${cta} no ${label}`:label,net:key,url:u,featured:key==="livepix"});}
  const ex=p.socialExtra&&typeof p.socialExtra==="object"?p.socialExtra:null;
  if(ex&&httpsUrl(ex.url))out.push({key:"extra",label:short(ex.name,24)||"Link",net:"link",url:httpsUrl(ex.url),featured:false});
  h.links.forEach((l,i)=>out.push({key:"l"+(i+1),label:l.t,net:"link",url:l.u,featured:false}));
  return out;
}

/** Soma um clique no link (por dia). Chave desconhecida não conta. */
function trackClick(discordId,key){
  if(!ID.test(String(discordId||""))||!/^[a-z0-9]{1,12}$/.test(String(key||"")))return;
  store.run(`INSERT INTO player_link_clicks(discord_id,link_key,day,clicks) VALUES(?,?,?,1)
    ON CONFLICT(discord_id,link_key,day) DO UPDATE SET clicks=clicks+1`,String(discordId),String(key),today());
}
function trackView(discordId){
  if(!ID.test(String(discordId||"")))return;
  store.run(`INSERT INTO player_page_views(discord_id,day,views) VALUES(?,?,1)
    ON CONFLICT(discord_id,day) DO UPDATE SET views=views+1`,String(discordId),today());
}
/** Cliques por link e visitas nos últimos N dias (só o dono vê). */
function stats(discordId,days=30){
  const since=new Date(Date.now()-days*864e5).toISOString().slice(0,10);
  const clicks={};let total=0;
  for(const r of store.all("SELECT link_key k,SUM(clicks) n FROM player_link_clicks WHERE discord_id=? AND day>=? GROUP BY link_key",String(discordId),since)){clicks[r.k]=Number(r.n);total+=Number(r.n);}
  const v=store.row("SELECT COALESCE(SUM(views),0) n FROM player_page_views WHERE discord_id=? AND day>=?",String(discordId),since);
  return {clicks,total,views:Number(v&&v.n||0),days};
}

// ---- Conquistas automáticas ----------------------------------------------------------
// icon = traço SVG 24x24. test(ctx) só usa dados reais do site.
// Medalhas BLACK HOLE (dono, 2026-12-05): a faixa mostra 3. Fundador só aparece para quem criou e lidera
// uma guilda e passa na frente; as outras três vêm do que a pessoa preenche no perfil.
const filled=v=>typeof v==="string"&&v.trim().length>0;
const ACHIEVEMENTS=Object.freeze([
  {id:"fundador",name:"Fundador",desc:"Criou e lidera uma guilda.",icon:"M2 18l3-10 5 5 2-8 2 8 5-5 3 10zM2 21h20",onlyWhenOwned:true,
    test:c=>c.guilds.some(g=>g.owner_discord_id===c.id)},
  {id:"criador",name:"Criador de conteúdo",desc:"Cadastrado como criador de conteúdo.",icon:"M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
    test:c=>Array.isArray(c.p.roles)&&c.p.roles.includes("creator")},
  {id:"perfil",name:"Perfil completo",desc:"Bio, data de nascimento, aparelho, país e estado preenchidos.",icon:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0M17 4l1.5 1.5L21 3",
    test:c=>filled(c.account.bio)&&filled(c.p.birthdate)&&filled(c.p.device)&&filled(c.p.country)&&filled(c.p.state)},
  {id:"setup",name:"Setup",desc:"Mostrou o setup no perfil.",icon:"M3 5h18v11H3zM8 20h8M12 16v4",
    test:c=>Object.keys(c.p.setup||{}).length>=1},
]);

function contextFor(discordId){
  const account=community.account(discordId);
  if(!account)return null;
  const p=account.profile&&typeof account.profile==="object"?account.profile:{};
  return {id:String(discordId),account,p,guilds:community.guildsFor(discordId)};
}

let rarityCache={at:0,pct:{},total:0};
const RARITY_TTL=30*60*1000;
/** % de contas que têm cada conquista (cache de 30 min, até 3000 contas). */
function rarity(){
  if(Date.now()-rarityCache.at<RARITY_TTL&&rarityCache.total)return rarityCache;
  const ids=store.all("SELECT discord_id FROM user_accounts ORDER BY created_at LIMIT 3000").map(r=>r.discord_id);
  const counts=Object.fromEntries(ACHIEVEMENTS.map(a=>[a.id,0]));
  for(const id of ids){
    let ctx=null;try{ctx=contextFor(id);}catch{ctx=null;}
    if(!ctx)continue;
    for(const a of ACHIEVEMENTS){try{if(a.test(ctx))counts[a.id]++;}catch{}}
  }
  const total=ids.length||1;
  const pct=Object.fromEntries(Object.entries(counts).map(([k,n])=>[k,Math.round(n/total*1000)/10]));
  rarityCache={at:Date.now(),pct,total:ids.length};
  return rarityCache;
}
const tierOf=pct=>pct<=5?"lendaria":pct<=15?"epica":pct<=40?"rara":"comum";
const TIER_NAME={lendaria:"Lendária",epica:"Épica",rara:"Rara",comum:"Comum"};
/** Lista das medalhas da pessoa, com desbloqueio e raridade. */
function achievementsFor(discordId){
  const ctx=contextFor(discordId);
  if(!ctx)return [];
  const r=rarity();
  return ACHIEVEMENTS.map(a=>{
    let unlocked=false;try{unlocked=Boolean(a.test(ctx));}catch{unlocked=false;}
    const pct=r.pct[a.id]??0;
    const tier=tierOf(pct);
    return {id:a.id,name:a.name,desc:a.desc,icon:a.icon,unlocked,pct,tier,tierName:TIER_NAME[tier],onlyWhenOwned:Boolean(a.onlyWhenOwned)};
  });
}
/**
 * As 3 medalhas da faixa. Se a pessoa escolheu em Aparência (escolhidas), são essas, na ordem dela.
 * Sem escolha: Fundador na frente (só se tiver); depois as conquistadas, depois as que faltam.
 */
function showcaseFor(list,escolhidas=[]){
  const minhas=(escolhidas||[]).map(id=>list.find(a=>a.id===id&&a.unlocked)).filter(Boolean).slice(0,3);
  if(minhas.length)return minhas;
  const shown=list.filter(a=>!a.onlyWhenOwned||a.unlocked);
  return [...shown.filter(a=>a.onlyWhenOwned),...shown.filter(a=>!a.onlyWhenOwned&&a.unlocked),...shown.filter(a=>!a.onlyWhenOwned&&!a.unlocked)].slice(0,3);
}
/** Números da carreira (aba Carreira e cartão). */
function careerOf(discordId){
  const cups=community.championshipsFor(discordId);
  const done=cups.filter(c=>c.official&&(c.result==="campeao"||c.result==="derrota"));
  const titles=done.filter(c=>c.result==="campeao").length;
  const podiums=done.filter(c=>c.placement&&c.placement<=3).length;
  const best=done.reduce((m,c)=>c.placement&&(!m||c.placement<m)?c.placement:m,0);
  let kills=0;for(const c of cups)if(c.archive)kills+=Number(c.archive.kills)||0;
  return {played:cups.length,finished:done.length,titles,podiums,best,kills,winRate:done.length?Math.round(titles/done.length*100):0};
}
function _resetRarity(){rarityCache={at:0,pct:{},total:0};}

module.exports={paginaPadrao,salvarJogoPadrao,FUNCOES,HORARIOS,ACCENTS,MAX_LINKS,LOOK,SO_CAIXA,soCaixa,temItemDeCaixa,tirarVisuais,saveLook,RESERVED,ACHIEVEMENTS,hub,setHandle,saveHub,byHandle,linksOf,trackClick,trackView,stats,
  achievementsFor,showcaseFor,careerOf,rarity,_resetRarity};
