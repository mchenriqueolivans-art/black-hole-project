"use strict";
/*
 * Hidra AC — dashboard em imagem para o Discord da staff (dono, 2026-12-06: "enviar uma lista assim pro Discord com
 * dashboard, mostrando os avisos, o que foi desabilitado e encontrado").
 * Um PNG escuro no estilo do cartão do VirusTotal: título, jogador/PC/jogo, placar do VirusTotal quando houver,
 * a lista do que foi ENCONTRADO (com a gravidade) e do que foi DESABILITADO no PC. Mesmas fontes do cartão do /perfil.
 * Sem a biblioteca de desenho, devolve null e o aviso sai só em texto (como antes).
 */
const store=require("./store");
const card=require("./player-card");

const W=900;
const SEV={high:["#ff5b5b","GRAVE"],medium:["#ffae4d","MÉDIO"],low:["#9aa4b2","LEVE"],info:["#9aa4b2","INFO"]};
const OFF_CODES=new Set(["SERVICE_DISABLED","SERVICE_STOPPED","SERVICE_TURNED_OFF_DURING_RUN","SERVICE_THREADS_SUSPENDED",
  "PREFETCH_DISABLED","PCA_DISABLED","EVENTLOG_SERVICE_RESTART"]);

/** O que está desligado no PC agora: serviços obrigatórios parados (último sinal do app). */
function disabledOn(deviceId){
  const d=store.row("SELECT services_json FROM hidra_devices WHERE id=?",Number(deviceId));
  let list=[];try{list=JSON.parse(d?.services_json||"[]");}catch{list=[];}
  return list.filter(s=>s&&!s.running).map(s=>`${s.label||s.name}${s.start==="disabled"?" (desativado)":" (parado)"}`).slice(0,6);
}

/**
 * data: {title, subtitle, score?:{malicious,total,label}, rows?:[[k,v]], found:[{severity,text,detail}], off:[text], footer}
 * Devolve Buffer PNG ou null.
 */
async function draw(data){
  const L=card.canvasLib();
  if(!L)return null;
  const {font,fit,round}=card;
  const found=(data.found||[]).slice(0,6),off=(data.off||[]).slice(0,6),rows=(data.rows||[]).slice(0,11);
  const H=150+(data.score?170:0)+rows.length*44+(rows.length?30:0)+(found.length?70+found.length*62:0)+(off.length?70+off.length*44:0)+80;
  const c=L.createCanvas(W,H),ctx=c.getContext("2d");
  round(ctx,0,0,W,H,28);ctx.fillStyle="#17141f";ctx.fill();
  ctx.strokeStyle="rgba(167,139,250,.25)";ctx.lineWidth=2;ctx.stroke();
  const line=y=>{ctx.fillStyle="rgba(255,255,255,.08)";ctx.fillRect(40,y,W-80,2);};
  // Cabeçalho com escudo.
  const red=(data.score&&data.score.malicious>0)||found.some(f=>f.severity==="high");
  ctx.save();ctx.translate(40,42);ctx.strokeStyle=red?"#ff5b5b":"#a78bfa";ctx.lineWidth=4;ctx.lineJoin="round";
  ctx.stroke(new L.Path2D("M24 2 44 10v14c0 12-8 20-20 24C12 44 4 36 4 24V10z"));
  ctx.lineCap="round";ctx.beginPath();ctx.moveTo(24,14);ctx.lineTo(24,28);ctx.moveTo(24,35);ctx.lineTo(24,36);ctx.stroke();ctx.restore();
  ctx.textAlign="left";ctx.fillStyle="#fff";fit(ctx,data.title||"Hidra AC",W-170,38,800);ctx.fillText(data.title||"Hidra AC",112,74);
  ctx.fillStyle="#a99fc4";fit(ctx,data.subtitle||"",W-170,24,600);ctx.fillText(data.subtitle||"",112,110);
  let y=140;line(y);y+=20;
  // Placar do VirusTotal.
  if(data.score){
    const {malicious,total}=data.score,pct=total?Math.round(malicious*100/total):0,col=malicious>=15?"#ff5b5b":malicious>=5?"#ffae4d":"#4ade80";
    ctx.fillStyle="#c9c2dc";ctx.font=font(600,24);ctx.fillText("Detecções no VirusTotal",40,y+30);
    ctx.fillStyle=col;ctx.font=font(800,84);ctx.fillText(`${malicious}/${total}`,40,y+116);
    ctx.fillStyle="#c9c2dc";ctx.font=font(600,22);ctx.fillText("antivírus acusaram o arquivo",40,y+150);
    const cx=W-110,cy=y+80;
    ctx.lineWidth=16;ctx.strokeStyle="rgba(255,255,255,.1)";ctx.beginPath();ctx.arc(cx,cy,58,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle=col;ctx.lineCap="round";ctx.beginPath();ctx.arc(cx,cy,58,-Math.PI/2,-Math.PI/2+Math.PI*2*pct/100);ctx.stroke();
    ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font=font(800,30);ctx.fillText(pct+"%",cx,cy+11);ctx.textAlign="left";
    y+=170;line(y);y+=20;
  }
  // Linhas chave: valor.
  for(const [k,v] of rows){
    ctx.fillStyle="#c9c2dc";ctx.font=font(600,24);ctx.fillText(String(k),40,y+30);
    ctx.textAlign="right";ctx.fillStyle="#fff";fit(ctx,String(v),W-360,24,700);ctx.fillText(String(v),W-40,y+30);ctx.textAlign="left";
    y+=44;
  }
  if(rows.length){y+=10;line(y);y+=20;}
  const section=(title,color)=>{ctx.fillStyle=color;ctx.font=font(800,28);ctx.fillText(title,40,y+34);y+=70;};
  if(found.length){
    section("Encontrado","#ff6b6b");
    for(const f of found){
      const [col,tag]=SEV[f.severity]||SEV.medium;
      ctx.font=font(700,18);const tw=ctx.measureText(tag).width+24;
      round(ctx,W-40-tw,y-6,tw,32,16);ctx.fillStyle=col+"33";ctx.fill();ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.stroke();
      ctx.fillStyle=col;ctx.textAlign="center";ctx.fillText(tag,W-40-tw/2,y+16);ctx.textAlign="left";
      ctx.fillStyle="#fff";fit(ctx,f.text,W-140-tw,24,700);ctx.fillText(f.text,40,y+16);
      if(f.detail){ctx.fillStyle="#8f86a8";fit(ctx,f.detail,W-80,18,600);ctx.fillText(f.detail,40,y+44);}
      y+=62;
    }
  }
  if(off.length){
    if(found.length){line(y-10);y+=10;}
    section("Desabilitado no PC","#ffae4d");
    for(const t of off){ctx.fillStyle="#ffae4d";ctx.font=font(800,24);ctx.fillText("⏻",40,y+16);ctx.fillStyle="#fff";fit(ctx,t,W-120,24,600);ctx.fillText(t,76,y+16);y+=44;}
  }
  ctx.fillStyle="#8f86a8";fit(ctx,data.footer||"Quem decide é a staff · só \"Hacker confirmado\" bane sozinho",W-80,20,600);
  ctx.fillText(data.footer||"Quem decide é a staff · só \"Hacker confirmado\" bane sozinho",40,H-36);
  return c.encode("png");
}

/** Monta o dashboard de um aviso do Hidra (lista do notifyStaff). */
function forAlert({player,device,game,list}){
  const off=disabledOn(device.id);
  for(const f of list)if(OFF_CODES.has(f.code)&&!off.includes(f.label))off.push(f.label);
  return draw({title:list.some(f=>f.severity==="high")?"Alerta grave do Hidra":"Alerta do Hidra na partida",
    subtitle:`${player} · ${device.device_name||"PC"} · ${game||"sem jogo aberto"}`,
    found:list.filter(f=>!OFF_CODES.has(f.code)).map(f=>({severity:f.severity,text:f.label||f.code,detail:f.detail})),off});
}

/** Dashboard de um arquivo acusado no VirusTotal. */
function forFile({name,player,device,malicious,total,label,engines=[],bank="Desconhecido"}){
  return draw({title:"Arquivo suspeito identificado",subtitle:`HIDRA · VirusTotal${player?" · "+player:""}${device?" · "+device:""}`,
    score:{malicious,total},rows:[["Arquivo",name||"—"],["Classificação",label||"—"],["Banco HIDRA",bank],
      ["Ação recomendada",malicious>=5?"Conferir os prints e decidir":"Acompanhar"],
      ...engines.slice(0,5).map(([e,r])=>[e,"⚠ "+r])]});
}

module.exports={draw,forAlert,forFile,disabledOn};
