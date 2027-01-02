"use strict";
/*
 * Tela de início DENTRO do launcher (dono, 2 Jan 2027: "pode aplicar" o modelo). No navegador o "/" continua a tela de
 * sempre (homeEstatica); no launcher a pessoa já é jogador, então a tela mostra o que ela faz AGORA:
 *   esquerda  "Continuar de onde parou" (campeonato inscrito mais próximo, ou o último jogo jogado) e Novidades
 *   direita   destaque do jogo escolhido com JOGAR e CAMPEONATOS, e a fileira dos jogos
 *   embaixo   guilda, Partidas Valendo abertas agora e campeonatos com inscrição aberta
 * Só números de verdade: um bloco sem dado some ou mostra o convite para começar. Sem o menu do site em cima.
 */
const fs=require("fs");
const path=require("path");
const c=require("./index");
const store=require("../../src/store");
const community=require("../../src/community");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

const MES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const SEM=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const TZ="America/Sao_Paulo";

/** "Sáb 4 Jan · 20h" no horário de Brasília (padrão de data curta do site). */
function quandoCurto(iso){
  const d=new Date(iso);if(!Number.isFinite(d.getTime()))return "";
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:TZ,weekday:"short",day:"numeric",month:"numeric",hour:"numeric",minute:"2-digit",hourCycle:"h23"})
    .formatToParts(d).map(x=>[x.type,x.value]));
  const dia=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(p.weekday);
  const hora=p.minute==="00"?p.hour+"h":p.hour+"h"+p.minute;
  return `${SEM[dia]||""} ${p.day} ${MES[Number(p.month)-1]||""} · ${hora}`;
}
function falta(iso,now=Date.now()){
  const ms=new Date(iso).getTime()-now;if(!Number.isFinite(ms))return "";
  if(ms<=0)return "Agora";
  const min=Math.round(ms/60000),hr=Math.floor(min/60),dias=Math.floor(hr/24);
  return dias>0?`${dias}d ${hr%24}h`:hr>0?`${hr}h ${min%60}min`:`${min} min`;
}
const premio=v=>{const s=String(v||"").trim();return !s||/^a definir$/i.test(s)?"A definir":s;};

/** Campeonato mais próximo em que a pessoa é capitã de uma inscrição ativa (até 3 h depois do início). */
function proximoCampeonato(userId,now=Date.now()){
  if(!userId)return null;
  const limite=now-3*3600e3;
  const r=community.registrationsFor(userId)
    .filter(x=>["pending","confirmed","review"].includes(String(x.status))&&new Date(x.starts_at).getTime()>=limite)
    .sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at))[0];
  if(!r)return null;
  const t=store.row("SELECT id,title,game_id,starts_at,capacity,prize_first,status FROM tournaments WHERE id=?",r.tournament_id);
  if(!t||t.status==="cancelled")return null;
  const times=store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed','review')",t.id)?.n??0;
  return {...t,team:r.team_name,regStatus:r.status,times};
}

/** Até 3 campeonatos com inscrição aberta que ainda vão começar. */
function abertos(now=Date.now(),limit=3){
  return store.all("SELECT id,title,game_id,starts_at,prize_first FROM tournaments WHERE status='open' ORDER BY starts_at ASC LIMIT 40")
    .filter(t=>new Date(t.starts_at).getTime()>now).slice(0,limit);
}

function salasAbertas(){
  try{return store.all("SELECT game_id,COUNT(*) n FROM pv_partidas WHERE origem='sala' AND status='aberta' GROUP BY game_id");}
  catch{return [];}
}

/** Versão publicada do HIDRA Optimizer (só o índice; o pacote é conferido na rota de download). */
function hidraPublicado(){
  try{
    const base=path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hermes-app","HermesApp.json");
    const st=fs.statSync(base);const m=JSON.parse(fs.readFileSync(base,"utf8"));
    return /^\d+\.\d+\.\d+$/.test(String(m.version||""))?{versao:m.version,notas:String(m.notes||""),em:st.mtimeMs}:null;
  }catch{return null;}
}

function hojeOuData(ms,now=Date.now()){
  const dia=n=>new Intl.DateTimeFormat("en-CA",{timeZone:TZ}).format(new Date(n));
  if(dia(ms)===dia(now))return "Hoje";
  if(dia(ms)===dia(now-864e5))return "Ontem";
  const p=new Intl.DateTimeFormat("en-US",{timeZone:TZ,day:"numeric",month:"numeric"}).formatToParts(new Date(ms));
  const g=k=>p.find(x=>x.type===k)?.value;
  return `${g("day")} ${MES[Number(g("month"))-1]}`;
}

function inicioLauncher(viewer=require("../../src/request-context").current()?.session||null,now=Date.now()){
  const {jogosDoInicio}=require("./home");
  const eu=viewer&&viewer.userId||"";
  const {jogos}=jogosDoInicio(viewer);
  const nome=new Map(jogos.map(g=>[g.id,g.nome]));
  const j=jogos[0];
  const seta='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';

  // --- Continuar de onde parou
  const camp=proximoCampeonato(eu,now);
  let continuar;
  if(camp){
    const jogo=nome.get(camp.game_id)||"";
    continuar=`<div class="bh-lh-card bh-lh-cont">
      <span class="bh-lh-tag">${camp.regStatus==="confirmed"?"INSCRITO":camp.regStatus==="review"?"INSCRIÇÃO EM ANÁLISE":"FALTA PAGAR A INSCRIÇÃO"}</span>
      <h3>${h(camp.title)}${jogo?` <small>· ${h(jogo)}</small>`:""}</h3>
      <p>${camp.team?`Seu time <b>${h(camp.team)}</b> está na lista.`:"Sua inscrição está na lista."} Confira a sala de espera antes de começar.</p>
      <dl class="bh-lh-linha"><div><dt>Começa</dt><dd>${h(quandoCurto(camp.starts_at))}</dd></div><div><dt>Falta</dt><dd>${h(falta(camp.starts_at,now))}</dd></div>
        <div><dt>Prêmio</dt><dd>${h(premio(camp.prize_first))}</dd></div><div><dt>Times</dt><dd>${Number(camp.times)} / ${Number(camp.capacity)}</dd></div></dl>
      <a class="bh-lh-bt" href="/torneio/${Number(camp.id)}">ABRIR CAMPEONATO</a><a class="bh-lh-bt is-sec" href="/launcher/sala">Sala de espera</a>
    </div>`;
  }else if(eu&&/^Jogado/.test(j.quando)){
    continuar=`<div class="bh-lh-card bh-lh-cont">
      <span class="bh-lh-tag">ÚLTIMO JOGO</span>
      <h3>${h(j.nome)}</h3>
      <p>${h(j.quando)}. Nenhum campeonato inscrito por enquanto: entre numa Partida Valendo ou procure um campeonato.</p>
      <a class="bh-lh-bt" href="${h(j.jogar)}">JOGAR ${h(j.nome).toUpperCase()}</a><a class="bh-lh-bt is-sec" href="${h(j.camp)}">Ver campeonatos</a>
    </div>`;
  }else{
    continuar=`<div class="bh-lh-card bh-lh-cont">
      <span class="bh-lh-tag">COMECE AQUI</span>
      <h3>Escolha o seu jogo</h3>
      <p>Entre numa Partida Valendo, no Diário ou num campeonato. O que você jogar aparece aqui para continuar depois.</p>
      <a class="bh-lh-bt" href="${h(j.jogar)}">JOGAR ${h(j.nome).toUpperCase()}</a><a class="bh-lh-bt is-sec" href="/launcher/guilda">Minha guilda</a>
    </div>`;
  }

  // --- Novidades (reais: versão do HIDRA, salas abertas, campeonatos abertos)
  const nov=[];
  const hd=hidraPublicado();
  if(hd)nov.push({img:assetUrl("images/hidra-logo-roxa.webp"),logo:true,t:`HIDRA Optimizer ${hd.versao}`,d:hd.notas.slice(0,110)+(hd.notas.length>110?"…":""),q:hojeOuData(hd.em,now),href:"/otimizador"});
  const salas=salasAbertas().filter(s=>nome.has(s.game_id)).sort((a,b)=>b.n-a.n);
  if(salas[0])nov.push({img:assetUrl(`images/jogo-${salas[0].game_id}-thumb.webp`),t:`Partida Valendo no ${nome.get(salas[0].game_id)}`,
    d:`${salas[0].n} ${salas[0].n===1?"sala esperando":"salas esperando"} adversário agora.`,q:"Agora",href:`/jogo/${salas[0].game_id}/valendo`});
  const ab=abertos(now,40).filter(t=>nome.has(t.game_id)).slice(0,3);   // jogo fora da lista não tem capa
  for(const t of ab){
    if(nov.length>=3)break;
    nov.push({img:assetUrl(`images/jogo-${t.game_id}-thumb.webp`),t:`${t.title}`,d:`Inscrições abertas · ${quandoCurto(t.starts_at)}${premio(t.prize_first)!=="A definir"?" · "+premio(t.prize_first):""}`,
      q:nome.get(t.game_id)||"",href:`/torneio/${Number(t.id)}`});
  }
  const novidades=nov.length?`<h2 class="bh-lh-t">Novidades</h2>${nov.map(n=>`<a class="bh-lh-card bh-lh-nov" href="${h(n.href)}">
      <span class="bh-lh-th${n.logo?" is-logo":""}"><img src="${h(n.img)}" alt="" width="74" height="54" loading="lazy" decoding="async"></span>
      <span class="bh-lh-nt"><b>${h(n.t)}</b><small>${h(n.d)}</small></span><em>${h(n.q)}</em></a>`).join("")}`:"";

  const salasDoJogo=new Map(salas.map(s=>[s.game_id,Number(s.n)]));
  // --- Jogos: destaque + fileira (o script troca o destaque; sem script, cada capa é um link)
  const dados=g=>`data-lh-jogo="${h(g.id)}" data-nome="${h(g.nome)}" data-quando="${h(g.quando)}" data-jogar="${h(g.jogar)}" data-camp="${h(g.camp)}" data-img="${h(assetUrl(`images/jogo-${g.id}-destaque.webp`))}" data-salas="${Number(salasDoJogo.get(g.id)||0)}"`;
  const fila=jogos.map((g,i)=>`<a class="bh-lh-j${i?"":" is-on"}" href="${h(g.href)}" ${dados(g)}><img src="${h(assetUrl(`images/jogo-${g.id}-thumb.webp`))}" alt="" width="400" height="534" loading="lazy" decoding="async"><b>${h(g.nome)}</b></a>`).join("");
  const destaque=`<div class="bh-lh-dest" data-lh-dest data-jogo="${h(j.id)}">
      <img class="bh-lh-dimg" data-lh-img src="${h(assetUrl(`images/jogo-${j.id}-destaque.webp`))}" alt="" fetchpriority="high" decoding="async">
      <span class="bh-lh-on" data-lh-salas${salasDoJogo.get(j.id)?"":" hidden"}>${salasDoJogo.get(j.id)||0} ${salasDoJogo.get(j.id)===1?"sala aberta":"salas abertas"}</span>
      <div class="bh-lh-din"><small data-lh-quando>${h(j.quando)}</small><h1 data-lh-nome>${h(j.nome)}</h1>
        <a class="bh-lh-jogar" data-lh-jogar href="${h(j.jogar)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5v17L21 12z"/></svg>JOGAR</a><a class="bh-lh-camp" data-lh-camp href="${h(j.camp)}">CAMPEONATOS</a></div>
    </div>`;

  // --- Faixa de baixo
  const guilda=eu?community.guildsFor(eu)[0]:null;
  const totalSalas=salas.reduce((t,s)=>t+Number(s.n||0),0);
  const faixa=`<div class="bh-lh-faixa">
    ${guilda?`<a class="bh-lh-card bh-lh-f" href="/guilda/${Number(guilda.id)}"><span class="bh-lh-ic is-g">${guilda.logo_url?`<img src="${h(guilda.logo_url)}" alt="" width="42" height="42">`:"G"}</span><span><b>${h(guilda.name)}</b><small>${Number(guilda.member_count)} ${Number(guilda.member_count)===1?"membro":"membros"}${nome.get(guilda.game_id)?" · "+h(nome.get(guilda.game_id)):""}</small></span><em>Ver guilda ${seta}</em></a>`
      :`<a class="bh-lh-card bh-lh-f" href="/launcher/guilda"><span class="bh-lh-ic is-g">G</span><span><b>Você ainda não tem guilda</b><small>Crie a sua ou entre com convite</small></span><em>Guildas ${seta}</em></a>`}
    <a class="bh-lh-card bh-lh-f" href="${h(salas[0]?`/jogo/${salas[0].game_id}/valendo`:j.jogar)}"><span class="bh-lh-ic is-v">⚔</span><span><b>Partidas Valendo</b><small>${totalSalas?`${totalSalas} ${totalSalas===1?"sala esperando":"salas esperando"} adversário`:"Nenhuma sala aberta agora: crie a primeira"}</small></span><em>Entrar ${seta}</em></a>
    <a class="bh-lh-card bh-lh-f" href="/ranking"><span class="bh-lh-ic is-r">★</span><span><b>Ranking</b><small>${ab.length?`${ab.length} ${ab.length===1?"campeonato aberto":"campeonatos abertos"} para subir de posição`:"Veja quem está no topo"}</small></span><em>Ranking ${seta}</em></a>
  </div>`;

  const body=`<section class="bh-lh" data-jogo="${h(j.id)}">
    <div class="bh-lh-esq"><h2 class="bh-lh-t">Continuar de onde parou</h2>${continuar}<div class="bh-lh-novs">${novidades}</div></div>
    <div class="bh-lh-dir"><h2 class="bh-lh-t">Jogos</h2>${destaque}<div class="bh-lh-fila" role="group" aria-label="Jogos">${fila}</div></div>
    ${faixa}
  </section>`;
  return c.page({title:"BLACK HOLE ESPORTS",description:"BLACK HOLE ESPORTS — campeonatos e partidas valendo.",
    body,styles:["inicio-launcher.css"],scripts:["ui/inicio-launcher.js"],motion:false,reveal:false,rodape:false});
}

/** O launcher se identifica no User-Agent ("BlackHoleLauncher/1.0.36"). */
const doLauncher=req=>/\bBlackHoleLauncher\/\d/.test(String(req&&req.headers&&req.headers["user-agent"]||""));

module.exports={inicioLauncher,doLauncher,quandoCurto,falta};
