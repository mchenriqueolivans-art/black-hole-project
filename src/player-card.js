"use strict";
/*
 * Cartão de jogador em PNG, desenhado no servidor (dono, 2026-12-06): o mesmo arquivo serve o
 * botão "Compartilhar cartão" do site e o /perfil do bot do Discord. Um desenho só.
 *
 * Fontes em src/card-fonts (todas SIL OFL): Archivo para o latim e Noto para o resto
 * (chinês/japonês/coreano, letras "estilizadas", símbolos e emoji), assim nome como "嘿" não
 * vira quadradinho. A imagem fica guardada alguns minutos para não redesenhar a cada pedido.
 */
const fs=require("node:fs");
const path=require("node:path");
const community=require("./community");
const hubData=require("./player-hub");

const W=1080,H=1350;
const TTL_MS=5*60*1000;
const MAX_CACHE=150;
const FONT_DIR=path.join(__dirname,"card-fonts");
const LOGO=path.join(__dirname,"..","web","images","icone-blackhole-192.png");
const TIER={comum:"#b4a6e0",rara:"#60a5fa",epica:"#c084fc",lendaria:"#f5c542"};

let lib=null,libError=null;
/** Carrega a biblioteca de desenho e as fontes uma vez só. Sem ela, o cartão fica indisponível (o resto do site segue). */
function canvasLib(){
  if(lib||libError)return lib;
  try{
    lib=require("@napi-rs/canvas");
    const reg=(file,family)=>{const p=path.join(FONT_DIR,file);if(fs.existsSync(p))lib.GlobalFonts.registerFromPath(p,family);};
    for(const w of [600,700,800]){
      reg(`archivo-latin-${w}-normal.woff2`,`BHA${w}`);
      reg(`archivo-latin-ext-${w}-normal.woff2`,`BHAX${w}`);
    }
    reg("NotoSans.ttf","BHNoto");
    reg("NotoSansCJKsc-Bold.otf","BHCJK");
    reg("NotoSansMath-Regular.ttf","BHMath");
    reg("NotoSansSymbols2-Regular.ttf","BHSym");
    reg("NotoEmoji.ttf","BHEmoji");
  }catch(e){
    libError=e;lib=null;
    console.warn("[cartão] desenho no servidor indisponível:",e.message);
  }
  return lib;
}
const available=()=>Boolean(canvasLib());
// Archivo primeiro; o que ela não tiver cai nas Noto, letra por letra.
const font=(weight,size)=>`${size}px BHA${weight}, BHAX${weight}, BHNoto, BHCJK, BHMath, BHSym, BHEmoji`;

/** Dados do cartão de um jogador (os mesmos números do perfil). null se não existir. */
function cardFor(discordId){
  const account=community.account(discordId);
  if(!account)return null;
  const ph=require("../web/components/player-hub");
  const guilds=community.guildsFor(discordId);
  const hub=hubData.hub(discordId);
  const showcase=hubData.showcaseFor(hubData.achievementsFor(discordId),hub.showcase);
  const career=hubData.careerOf(discordId);
  return {data:ph.cardInfo({account,guild:guilds[0]||null,hub,career,showcase}),avatar:community.avatarUrl(account)};
}

/** Foto do Discord (só do CDN do Discord, em PNG, com tempo-limite). */
async function fetchAvatar(url){
  if(!/^https:\/\/cdn\.discordapp\.com\//.test(url||""))return null;
  try{
    const res=await fetch(url.replace(/\.webp(\?|$)/,".png$1"),{signal:AbortSignal.timeout(3000)});
    if(!res.ok)return null;
    const buf=Buffer.from(await res.arrayBuffer());
    return buf.length&&buf.length<5_000_000?buf:null;
  }catch{return null;}
}

function fit(ctx,text,max,size,weight){
  let s=size;
  do{ctx.font=font(weight,s);s-=2;}while(ctx.measureText(text).width>max&&s>18);
}
function round(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}

/** Desenha o cartão (1080x1350, formato 4:5 do story/feed) e devolve o PNG. */
async function draw(data,avatarBuf){
  const L=canvasLib();
  if(!L)throw new Error("Cartão indisponível no momento.");
  const canvas=L.createCanvas(W,H),ctx=canvas.getContext("2d");
  let avatar=null,logo=null;
  try{if(avatarBuf)avatar=await L.loadImage(avatarBuf);}catch{avatar=null;}
  try{logo=await L.loadImage(fs.readFileSync(LOGO));}catch{logo=null;}
  ctx.fillStyle="#000";ctx.fillRect(0,0,W,H);
  // Brilho do buraco negro.
  const g=ctx.createRadialGradient(W/2,330,40,W/2,330,720);
  g.addColorStop(0,"rgba(124,58,237,.55)");g.addColorStop(.45,"rgba(76,29,149,.22)");g.addColorStop(1,"rgba(0,0,0,0)");
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  ctx.strokeStyle="rgba(167,139,250,.18)";ctx.lineWidth=2;
  for(let r=250;r<=430;r+=60){ctx.beginPath();ctx.ellipse(W/2,330,r*1.35,r*.42,-.18,0,Math.PI*2);ctx.stroke();}
  // Moldura.
  round(ctx,36,36,W-72,H-72,44);ctx.strokeStyle="rgba(167,139,250,.35)";ctx.lineWidth=3;ctx.stroke();
  // Cabeçalho.
  ctx.textBaseline="middle";
  if(logo)ctx.drawImage(logo,84,82,52,52);
  ctx.fillStyle="#fff";ctx.font=font(800,30);ctx.textAlign="left";ctx.fillText("BLACK HOLE",logo?150:84,109);
  ctx.textAlign="right";ctx.fillStyle="#a78bfa";ctx.font=font(700,24);ctx.fillText("CARTÃO DE JOGADOR",W-84,109);
  // Foto.
  const cx=W/2,cy=360,R=150;
  const ring=ctx.createLinearGradient(cx-R,cy-R,cx+R,cy+R);ring.addColorStop(0,"#7c3aed");ring.addColorStop(1,"#c084fc");
  ctx.beginPath();ctx.arc(cx,cy,R+12,0,Math.PI*2);ctx.fillStyle=ring;ctx.fill();
  ctx.beginPath();ctx.arc(cx,cy,R+4,0,Math.PI*2);ctx.fillStyle="#000";ctx.fill();
  ctx.save();ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);ctx.clip();
  if(avatar)ctx.drawImage(avatar,cx-R,cy-R,R*2,R*2);
  else{
    ctx.fillStyle="#1d1236";ctx.fillRect(cx-R,cy-R,R*2,R*2);ctx.fillStyle="#d8ccff";ctx.textAlign="center";ctx.font=font(800,120);
    ctx.fillText([...String(data.name||"?").trim()][0]?.toUpperCase()||"?",cx,cy+6);
  }
  ctx.restore();
  // Nome, @ e guilda.
  ctx.textAlign="center";ctx.fillStyle="#fff";
  const name=data.name||"Jogador";
  fit(ctx,name,W-200,78,800);ctx.fillText(name,cx,592);
  const sub=[data.handle,data.guild].filter(Boolean).join("  ·  ");
  if(sub){ctx.fillStyle="#c4b5fd";fit(ctx,sub,W-220,34,600);ctx.fillText(sub,cx,652);}
  // Selo e funções.
  const y=720,pills=[];
  if(data.lfg)pills.push({t:"PROCURANDO TIME",c:"#4ade80"});
  for(const t of data.roles||[])pills.push({t:String(t).toUpperCase(),c:"#a78bfa"});
  if(pills.length){
    ctx.font=font(700,24);
    const widths=pills.map(p=>ctx.measureText(p.t).width+48);
    let x=cx-(widths.reduce((a,b)=>a+b,0)+(pills.length-1)*14)/2;
    pills.forEach((p,i)=>{
      round(ctx,x,y-24,widths[i],48,24);ctx.fillStyle=p.c==="#4ade80"?"rgba(74,222,128,.14)":"rgba(124,58,237,.28)";ctx.fill();
      ctx.strokeStyle=p.c;ctx.lineWidth=2;ctx.stroke();ctx.fillStyle="#fff";ctx.textAlign="center";ctx.fillText(p.t,x+widths[i]/2,y+1);
      x+=widths[i]+14;
    });
  }
  // Números.
  const sy=800,bw=(W-168-3*18)/4;
  (data.stats||[]).forEach((s,i)=>{
    const bx=84+i*(bw+18);
    round(ctx,bx,sy,bw,150,22);ctx.fillStyle="rgba(255,255,255,.04)";ctx.fill();ctx.strokeStyle="rgba(167,139,250,.25)";ctx.lineWidth=2;ctx.stroke();
    ctx.textAlign="center";ctx.fillStyle=i===1&&Number(s[0])>0?"#d6b26a":"#fff";ctx.font=font(800,64);
    ctx.fillText(Number(s[0]||0).toLocaleString("pt-BR"),bx+bw/2,sy+66);
    ctx.fillStyle="#9a8fb8";ctx.font=font(600,24);ctx.fillText(String(s[1]),bx+bw/2,sy+118);
  });
  // Vitrine de conquistas.
  const medals=data.medals||[];
  if(medals.length){
    ctx.fillStyle="#a78bfa";ctx.font=font(700,22);ctx.fillText("CONQUISTAS EM DESTAQUE",cx,1000);
    const step=280,start=cx-(medals.length-1)*step/2;
    medals.forEach((m,i)=>{
      const mx=start+i*step,my=1085,col=TIER[m.tier]||TIER.comum;
      ctx.beginPath();ctx.arc(mx,my,52,0,Math.PI*2);ctx.fillStyle="rgba(8,5,16,.95)";ctx.fill();
      ctx.lineWidth=4;ctx.strokeStyle=col;ctx.shadowColor=col;ctx.shadowBlur=24;ctx.stroke();ctx.shadowBlur=0;
      try{
        ctx.save();ctx.translate(mx-26,my-26);ctx.scale(52/24,52/24);ctx.strokeStyle=col;ctx.lineWidth=1.6;ctx.lineCap="round";ctx.lineJoin="round";
        ctx.stroke(new L.Path2D(m.icon));
      }catch{}finally{ctx.restore();}
      ctx.fillStyle="#fff";fit(ctx,m.name,250,26,700);ctx.fillText(m.name,mx,my+84);
      ctx.fillStyle=col;ctx.font=font(700,20);ctx.fillText(String(m.tierName||"").toUpperCase(),mx,my+116);
    });
  }
  // Rodapé.
  ctx.fillStyle="#fff";ctx.font=font(700,30);ctx.fillText(data.url||"blackholecup.com.br",cx,H-92);
  // encode() comprime o PNG fora da thread principal (toBuffer travava o site ~100 ms por cartão).
  return canvas.encode("png");
}

// No máximo 2 desenhos ao mesmo tempo no processo (site e bot juntos). A vaga vale só para o
// desenho: a foto do Discord é buscada antes, fora da vaga (rede não gasta CPU). Sem vaga, o pedido
// espera até 1,5 s numa fila curta (até 8); depois disso, ou com a fila cheia, recebe "ocupado"
// (busy): o site responde 503 com Retry-After e o /perfil do bot cai no cartão em texto.
const MAX_DRAWS=2,MAX_WAITING=8;
const limits={waitMs:1500};
const hooks={draw};   // os testes trocam por um desenho lento
let drawing=0;
const waiting=[];
function busyError(){const e=new Error("Muitos cartões sendo desenhados agora.");e.busy=true;return e;}
function takeSlot(){
  if(drawing<MAX_DRAWS){drawing++;return Promise.resolve();}
  if(limits.waitMs<=0||waiting.length>=MAX_WAITING)return Promise.reject(busyError());
  return new Promise((resolve,reject)=>{
    const w={resolve,timer:null};
    w.timer=setTimeout(()=>{const i=waiting.indexOf(w);if(i>=0)waiting.splice(i,1);reject(busyError());},limits.waitMs);
    waiting.push(w);
  });
}
// Ao terminar, a vaga passa direto para o primeiro da fila (drawing não muda).
function releaseSlot(){
  const next=waiting.shift();
  if(next){clearTimeout(next.timer);next.resolve();}
  else drawing--;
}
const cache=new Map(),pending=new Map();
/** PNG do cartão de um jogador (guardado por 5 minutos). null se o jogador não existir. */
async function pngFor(discordId,{now=Date.now()}={}){
  const id=String(discordId||"");
  const hit=cache.get(id);
  if(hit&&now-hit.at<TTL_MS)return hit.png;
  if(pending.has(id))return pending.get(id);
  const card=cardFor(id);
  if(!card)return null;
  // pending.set fica síncrono: dois pedidos do mesmo jogador nunca desenham duas vezes.
  const job=(async()=>{
    const avatar=await fetchAvatar(card.avatar);
    await takeSlot();
    let png;
    try{png=await hooks.draw(card.data,avatar);}finally{releaseSlot();}
    cache.delete(id);
    if(cache.size>=MAX_CACHE)cache.delete(cache.keys().next().value);
    cache.set(id,{png,at:Date.now()});
    return png;
  })().finally(()=>pending.delete(id));
  pending.set(id,job);
  return job;
}
const forget=id=>cache.delete(String(id));
const stats=()=>({drawing,waiting:waiting.length});

module.exports={pngFor,draw,cardFor,forget,available,W,H,MAX_DRAWS,MAX_WAITING,limits,hooks,stats,
  // Dashboard do Hidra no Discord (src/hidra-card.js) usa as mesmas fontes e ajudantes.
  canvasLib,font,fit,round};
