"use strict";
/*
 * Aba PAINEL da tela do campeonato (dono, 18 Dez 2026): a soma total de tudo, no jeito da classificação geral das
 * transmissões de campeonato (posição, logo, tag, equipe, pontos de cada queda, vitórias, abates e o total).
 * Cada estilo tem o seu modelo:
 *   - Por quedas (Partida Única, Série por Pontos, Liga no Battle Royale): classificação geral, queda a queda.
 *   - Match Point: a mesma tabela com a barra até a meta; quem chegou fica na frente e o primeiro é o campeão.
 *   - Eliminação por queda: quem segue vivo e em que queda cada time caiu (linha de corte).
 *   - Profissional: a linha de corte dos que vão para a chave final.
 *   - Mata-mata (Eliminação Direta, Copa Relâmpago, Duelo, Liga sala contra sala): o caminho de cada time na chave.
 * Só monta HTML com textos escapados; quem chama decide se a pessoa pode ver (mesma regra das quedas).
 */
const {html:h}=require("../../src/security");
const {scoringRules}=require("../../src/scoring");
const {assetUrl}=require("../../src/static-assets");

const MAX_COLS=10; // Match Point pode ter 20 quedas: o painel mostra as últimas 10 jogadas.
const num=v=>Number(v)||0;
// Tag: a da guilda; sem guilda, sai do nome ("GZM 1" -> GZM1, "Lá Máfia" -> MÁFIA, "Void Elite" -> VOID).
function sigla(tm){
  if(tm.guild&&tm.guild.tag)return String(tm.guild.tag).slice(0,6).toUpperCase();
  const w=String(tm.name||"?").trim().split(/\s+/).filter(Boolean);
  const nro=w.length>1&&/^\d{1,2}$/.test(w[w.length-1])?w.pop():"";
  const base=(w.find(x=>x.length>2)||w[0]||"?").slice(0,5);
  return (base+nro).toUpperCase();
}
function logo(tm){
  const g=tm.guild||{};
  // Logo da guilda só quando é arquivo do próprio site (nada de endereço de fora na transmissão).
  const ok=typeof g.logo_url==="string"&&/^\/(uploads|assets|images)\/[\w./-]{1,200}$/.test(g.logo_url)&&!g.logo_url.includes("..");
  return ok?`<img src="${h(g.logo_url)}" alt="" loading="lazy" decoding="async" width="28" height="28">`
    :`<span>${h(String(g.tag||tm.name||"?").slice(0,2).toUpperCase())}</span>`;
}
/** Regra de pontos em uma linha, para o rodapé ("Colocação 1º 12 · 2º 9 ... · Abate 1 pt"). */
function regraLinha(t){
  let r;try{r=scoringRules(t);}catch{r=null;}
  if(!r)return "";
  const places=Object.entries(r.placements).map(([p,v])=>[Number(p),Number(v)]).filter(([,v])=>v>0).sort((a,b)=>a[0]-b[0]);
  const cols=places.slice(0,5).map(([p,v])=>`${p}º ${v}`).join(" · ")+(places.length>5?" …":"");
  const kill=num(r.killPoints);
  return [cols?"Colocação "+cols:"",kill?`Abate ${kill} ${kill===1?"pt":"pts"}`:"Abate não pontua"].filter(Boolean).join(" · ");
}

// Topo do painel: título à esquerda e o troféu dourado girando à direita (o mesmo do troféu do launcher).
function cabeca(kicker,titulo,destaque,meta,stats=""){
  return `<header class="bh-pn-head"><div class="bh-pn-head-txt"><span class="bh-pn-kicker"><i aria-hidden="true"></i>${h(kicker)}</span>
    <h3>${h(titulo)} <em>${h(destaque)}</em></h3>${meta?`<p class="bh-pn-meta">${meta}</p>`:""}</div>
    <img class="bh-pn-trofeu" src="${h(assetUrl("images/campeonato-trofeu-anim.webp"))}" alt="" width="160" height="160" loading="lazy" decoding="async">
  </header>${stats}`;
}
/** Faixa de destaques: líder, mais abates (jogador), mais vitórias e quedas publicadas. */
function destaques(teams,data){
  const reais=teams.filter(tm=>!tm.forming&&num(tm.played)>0);
  if(!reais.length)return "";
  const lider=reais[0],vit=reais.slice().sort((a,b)=>num(b.wins)-num(a.wins)||num(b.points)-num(a.points))[0];
  const killer=data.summary&&data.summary.topKiller;
  const card=(rot,valor,quem)=>`<div class="bh-pn-st"><span>${h(rot)}</span><b>${valor}</b><small>${h(quem)}</small></div>`;
  return `<div class="bh-pn-stats">${card("Líder",`${num(lider.points)} <i>pts</i>`,lider.name)}
    ${killer?card("Mais abates",`${num(killer.kills)} <i>kills</i>`,`${killer.name}${killer.team?" · "+killer.team:""}`):""}
    ${num(vit.wins)?card("Mais vitórias",`${num(vit.wins)} <i>${num(vit.wins)===1?"booyah":"booyahs"}</i>`,vit.name):""}
    ${card("Quedas",`${data.rounds.filter(r=>r.status==="done").length} <i>de ${data.rounds.length}</i>`,"publicadas")}</div>`;
}
const rodape=(esq,dir)=>`<footer class="bh-pn-foot"><span>${esq}</span>${dir?`<span>${dir}</span>`:""}</footer>`;
const vazio=`<p class="bh-pn-vazio">Nenhum time confirmado ainda. O painel enche conforme os times entram e as quedas são publicadas.</p>`;

/* ---------------------------------------------------------------- por quedas (e as variações) ------------------ */
function porQuedas(t,data,{myReg,kind,F}){
  const done=data.rounds.filter(r=>r.status==="done").map(r=>r.no);
  const total=Math.max(1,num(t.rounds));
  const ultima=done.length?Math.max(...done):0;
  let cols=done.length?done.slice().sort((a,b)=>a-b):[...Array(Math.min(total,5))].map((_,i)=>i+1);
  const cortou=cols.length>MAX_COLS;if(cortou)cols=cols.slice(-MAX_COLS);
  let teams=data.teams.slice();
  const extra=new Map(); // id -> {tag, cls, nota}
  let corte=-1,corteTxt="",metaTxt="";

  if(kind==="matchpoint"){
    const alvo=F.matchPointOf(t);
    // Queda em que cada time chegou à meta, somando queda a queda.
    const chegou=new Map();
    for(const tm of teams){let s=0;for(const n of done.slice().sort((a,b)=>a-b)){s+=num(tm.byRound[n]&&tm.byRound[n].points);if(s>=alvo&&!chegou.has(tm.id)){chegou.set(tm.id,n);}}}
    teams.sort((a,b)=>{const ra=chegou.get(a.id),rb=chegou.get(b.id);
      if(ra&&rb)return ra-rb||b.points-a.points;if(ra)return -1;if(rb)return 1;return 0;});
    let campeao=false;
    for(const tm of teams){
      const r=chegou.get(tm.id),pct=alvo?Math.min(100,Math.round(tm.points/alvo*100)):0;
      if(r&&!campeao){campeao=true;extra.set(tm.id,{cls:"is-champ",tag:`<b class="bh-pn-tag is-gold">Campeão · Q${r}</b>`});}
      else if(r)extra.set(tm.id,{cls:"is-mp",tag:`<b class="bh-pn-tag">Chegou na Q${r}</b>`});
      else extra.set(tm.id,{tag:`<progress class="bh-pn-bar" max="100" value="${pct}" aria-label="${pct}% da meta">${pct}%</progress>`});
    }
    metaTxt=`Meta do Match Point: <b>${alvo} pts</b>. Quem chegar primeiro é o campeão.`;
  }else if(kind==="eliminatoria"){
    // Quem jogou cada queda: os vivos de cada rodada (a mesma conta do lançamento).
    const caiu=new Map(),vivos=new Set(F.aliveIds(t,Math.min(total,ultima+1)));
    for(let r=1;r<=ultima&&r<total;r++){
      const antes=new Set(F.aliveIds(t,r)),depois=new Set(F.aliveIds(t,r+1));
      for(const id of antes)if(!depois.has(id)&&!caiu.has(id))caiu.set(id,r);
    }
    const ultimaDe=tm=>{let u=0;for(const n of done)if(tm.byRound[n])u=Math.max(u,n);return u;};
    teams.sort((a,b)=>{
      const fa=caiu.has(a.id),fb=caiu.has(b.id);
      if(fa!==fb)return fa?1:-1;
      if(fa&&fb)return (caiu.get(b.id)-caiu.get(a.id))||num(a.rank)-num(b.rank);
      return ultimaDe(b)-ultimaDe(a)||num(a.rank)-num(b.rank);
    });
    for(const tm of teams){
      if(tm.forming)continue;
      if(caiu.has(tm.id))extra.set(tm.id,{cls:"is-out",tag:`<span class="bh-pn-tag is-out">Fora na Q${caiu.get(tm.id)}</span>`});
      else if(vivos.has(tm.id))extra.set(tm.id,{tag:`<b class="bh-pn-tag is-live">${ultima>=total?"Final":"Vivo"}</b>`});
    }
    const n=teams.filter(tm=>!tm.forming&&!caiu.has(tm.id)).length;
    if(ultima&&n<teams.length){corte=n;corteTxt=ultima>=total?"Acabou a eliminação":`Seguem na Queda ${Math.min(total,ultima+1)}`;}
    metaTxt="Depois de cada queda só os melhores daquela queda seguem.";
  }else if(kind==="profissional"){
    const cut=Math.max(2,Math.min(8,num(F.rulesOf(t).cut)||4));
    if(teams.filter(tm=>!tm.forming).length>cut){corte=cut;corteTxt=`Os ${cut} primeiros vão para a chave final`;}
    metaTxt=`Fase de quedas: os ${cut} melhores jogam a chave final.`;
  }

  const liga=t.category==="liga";
  const th=cols.map(n=>`<th scope="col"${n===ultima?' class="is-now"':""}>Q${n}</th>`).join("");
  const linhas=teams.map((tm,i)=>{
    const ex=extra.get(tm.id)||{};
    const pos=i+1;
    const q=cols.map(n=>{const r=tm.byRound[n];return `<td class="bh-pn-q${n===ultima?" is-now":""}">${r?num(r.points):'<span class="bh-pn-dot">·</span>'}</td>`;}).join("");
    const nome=`<b>${h(tm.name)}</b>${tm.id===myReg?'<span class="bh-pn-me">Seu time</span>':""}${tm.forming?`<span class="bh-pn-forming">Montando ${num(tm.filled)}/${num(tm.size)}</span>`:""}`;
    const linha=`<tr class="bh-pn-row${pos<=3&&!tm.forming&&!ex.cls?" is-top"+pos:""}${ex.cls?" "+ex.cls:""}${tm.id===myReg?" is-me":""}${tm.forming?" is-forming":""}">
      <td class="bh-pn-pos">${pos}</td><td class="bh-pn-logo">${logo(tm)}</td><td class="bh-pn-sig"><span>${h(sigla(tm))}</span></td>
      <th scope="row" class="bh-pn-team">${nome}${ex.tag||""}</th>${q}
      ${liga?`<td class="bh-pn-n">${num(tm.played)}</td>`:""}<td class="bh-pn-n">${num(tm.wins)}</td><td class="bh-pn-n">${num(tm.kills)}</td><td class="bh-pn-pts">${num(tm.points)}</td></tr>`;
    return (i===corte?`<tr class="bh-pn-cut" aria-hidden="true"><td colspan="${cols.length+(liga?8:7)}"><span>${h(corteTxt)}</span></td></tr>`:"")+linha;
  }).join("");

  const nome={matchpoint:"Match Point",eliminatoria:"Eliminação por queda",profissional:"Fase de quedas"}[kind]||(liga?"Liga · pontos corridos":"Classificação por quedas");
  const kicker=`${t.title} · ${nome} · `+(ultima?`Após a queda ${ultima}${kind==="matchpoint"?"":" de "+total}`:"Antes da Queda 1");
  return `<div class="bh-pn" data-kind="${h(kind||(liga?"liga":"quedas"))}">
    ${cabeca(kicker,liga?"Tabela da":"Classificação",liga?"Liga":"Geral",metaTxt)}
    ${teams.length?`<div class="bh-pn-scroll"><table class="bh-pn-table">
      <thead><tr><th scope="col">#</th><th scope="col"><span class="bh-sr">Logo</span></th><th scope="col">Tag</th><th scope="col">Equipe</th>${th}
        ${liga?'<th scope="col" title="Quedas jogadas">J</th>':""}<th scope="col" title="Vitórias (booyah)">Vit.</th><th scope="col">Abates</th><th scope="col">Pts</th></tr></thead>
      <tbody>${linhas}</tbody></table></div>`:vazio}
    ${rodape(`${h(regraLinha(t))}${cortou?" · Mostrando as últimas "+MAX_COLS+" quedas":""}`,"Desempate: pontos → vitórias → abates · <b>BLACK HOLE</b>")}
  </div>`;
}

/* ---------------------------------------------------------------- mata-mata ---------------------------------- */
function mataMata(t,data,b,{myReg}){
  if(!b||!b.teams)return `<div class="bh-pn" data-kind="mata-mata">${cabeca(t.title+" · Mata-mata","Caminho na","Chave","")}${vazio}</div>`;
  const byId=new Map(data.teams.map(tm=>[tm.id,tm]));
  const final=b.rounds[b.rounds.length-1].matches[0];
  const stat=new Map(); // reg -> {jogos,vitorias,ate,fora}
  const of=reg=>{if(!stat.has(reg))stat.set(reg,{jogos:0,vit:0,ate:0,fora:0,ateNome:""});return stat.get(reg);};
  for(const r of b.rounds)for(const m of r.matches){
    for(const x of [m.a,m.b])if(x){const s=of(x.reg);if(r.round>s.ate){s.ate=r.round;s.ateNome=r.name;}}
    if(m.bye||!m.a||!m.b)continue;
    if(m.winner){of(m.a.reg).jogos++;of(m.b.reg).jogos++;of(m.winner).vit++;const perdeu=m.winner===m.a.reg?m.b.reg:m.a.reg;of(perdeu).fora=r.round;}
  }
  const vice=b.champion&&final?(final.a&&final.a.reg!==b.champion.reg?final.a:final.b):null;
  const lista=[...stat.entries()].map(([reg,s])=>({reg,s,name:(byId.get(reg)||{}).name||((b.rounds[0].matches.flatMap(m=>[m.a,m.b]).find(x=>x&&x.reg===reg))||{}).name||"Time"}))
    .sort((x,y)=>{
      const rank=v=>b.champion&&v.reg===b.champion.reg?0:vice&&v.reg===vice.reg?1:2;
      return rank(x)-rank(y)||(x.s.fora?1:0)-(y.s.fora?1:0)||y.s.ate-x.s.ate||y.s.vit-x.s.vit||String(x.name).localeCompare(String(y.name));
    });
  const fase=v=>{
    if(b.champion&&v.reg===b.champion.reg)return `<b class="bh-pn-tag is-gold">Campeão</b>`;
    if(vice&&v.reg===vice.reg)return `<b class="bh-pn-tag">Vice</b>`;
    if(v.s.fora){const r=b.rounds[v.s.fora-1];return `<span class="bh-pn-tag is-out">Caiu ${r?"na "+h(r.name):""}</span>`;}
    return `<b class="bh-pn-tag is-live">Na disputa · ${h(v.s.ateNome)}</b>`;
  };
  const linhas=lista.map((v,i)=>{
    const tm=byId.get(v.reg)||{name:v.name,guild:null};
    const cls=b.champion&&v.reg===b.champion.reg?" is-champ":v.s.fora?" is-out":"";
    return `<tr class="bh-pn-row${cls}${v.reg===myReg?" is-me":""}"><td class="bh-pn-pos">${i+1}</td><td class="bh-pn-logo">${logo(tm)}</td>
      <td class="bh-pn-sig"><span>${h(sigla(tm))}</span></td><th scope="row" class="bh-pn-team"><b>${h(v.name)}</b>${v.reg===myReg?'<span class="bh-pn-me">Seu time</span>':""}${fase(v)}</th>
      <td class="bh-pn-n">${v.s.jogos}</td><td class="bh-pn-n">${v.s.vit}</td><td class="bh-pn-pts">${v.s.vit}</td></tr>`;
  }).join("");
  const jogados=b.rounds.flatMap(r=>r.matches).filter(m=>m.a&&m.b&&!m.bye),feitos=jogados.filter(m=>m.winner).length;
  return `<div class="bh-pn" data-kind="mata-mata">
    ${cabeca(`${t.title} · Mata-mata · ${feitos} de ${jogados.length||0} jogos decididos`,"Caminho na","Chave","Quem vence o confronto avança; quem perde está fora.")}
    <div class="bh-pn-scroll"><table class="bh-pn-table is-mm"><thead><tr><th scope="col">#</th><th scope="col"><span class="bh-sr">Logo</span></th><th scope="col">Tag</th><th scope="col">Equipe</th>
      <th scope="col">Jogos</th><th scope="col">Vit.</th><th scope="col">Pts</th></tr></thead><tbody>${linhas}</tbody></table></div>
    ${rodape("Cada vitória na chave vale 1 ponto no painel","Ordem: campeão → vice → quem foi mais longe")}
  </div>`;
}

/*
 * Aba CHAVE do mata-mata (dono, 18 Dez 2026, referência: chaves de playoffs do VALORANT): a chave anda da esquerda para
 * a direita, uma coluna por fase com o nome no topo, cartões de time com logo, linhas finas ligando cada confronto ao
 * seguinte, quem venceu aceso e quem perdeu apagado; no fim, o cartão do campeão com o troféu girando.
 */
function chave(t,b,data,{myReg=null}={}){
  if(!b||!b.teams)return `<p class="bh-pn-vazio">A chave aparece quando houver um time confirmado.</p>`;
  const byId=new Map(((data&&data.teams)||[]).map(tm=>[tm.id,tm]));
  const slot=(x,m)=>{
    if(!x)return `<div class="bh-vb-team is-empty"><span class="bh-vb-logo" aria-hidden="true">×</span><b>${m&&m.bye?"Passa direto":"A definir"}</b><em>–</em></div>`;
    const tm=byId.get(x.reg)||{name:x.name,guild:null};
    const won=m.winner===x.reg&&!m.bye,lost=m.winner&&m.winner!==x.reg;
    return `<div class="bh-vb-team${won?" is-won":""}${lost?" is-lost":""}${x.reg===myReg?" is-me":""}"><span class="bh-vb-logo">${logo(tm)}</span><b>${h(x.name)}</b><em>${won?"✓":lost?"✕":"–"}</em></div>`;
  };
  const jogo=m=>`<div class="bh-vb-match${m.winner&&!m.bye?" is-done":""}${(m.a&&m.a.reg===myReg)||(m.b&&m.b.reg===myReg)?" is-me":""}">${slot(m.a,m)}${slot(m.b,m)}</div>`;
  const cols=b.rounds.map((r,i)=>{
    const ultima=i===b.rounds.length-1;
    const feitos=r.matches.filter(m=>m.winner&&!m.bye&&m.a&&m.b).length,reais=r.matches.filter(m=>m.a&&m.b&&!m.bye).length;
    const pares=[];for(let k=0;k<r.matches.length;k+=2)pares.push(r.matches.slice(k,k+2));
    return `<div class="bh-vb-col${ultima?" is-final":""}"><header><b>${h(r.name)}</b><small>${reais?`${feitos}/${reais} decididos`:"Aguardando"}</small></header>
      <div class="bh-vb-list">${ultima?`<div class="bh-vb-pair is-solo">${jogo(r.matches[0])}</div>`:pares.map(p=>`<div class="bh-vb-pair">${p.map(jogo).join("")}</div>`).join("")}</div></div>`;
  }).join("");
  const c=b.champion;
  const premio=t.prize_first&&t.prize_first!=="A definir"?`<small>${h(t.prize_first)}</small>`:"";
  const win=`<div class="bh-vb-col is-win"><header><b>Campeão</b><small>${c?"Decidido":"Em disputa"}</small></header><div class="bh-vb-list"><div class="bh-vb-pair is-solo">
    <div class="bh-vb-winner${c?" is-on":""}"><img src="${h(assetUrl("images/campeonato-trofeu-anim.webp"))}" alt="" width="160" height="160" loading="lazy" decoding="async">
      <span>Campeão</span><b>${c?h(c.name):"A definir"}</b>${premio}</div></div></div></div>`;
  return `<div class="bh-vb"><div class="bh-vb-scroll"><div class="bh-vb-grid">${cols}${win}</div></div></div>`;
}

function painel(t,data,{isMM=false,bracket=null,myReg=null}={}){
  const F=require("../../src/formatos");
  if(isMM)return mataMata(t,data,bracket,{myReg});
  return porQuedas(t,data,{myReg,kind:F.kindOf(t),F});
}
module.exports={painel,chave,_test:{regraLinha,sigla}};
