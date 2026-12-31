"use strict";
/*
 * Cartões do Discord desenhados no servidor (dono, 29 Dez 2026): o cartão do banco (Meu saldo) e o cartão da fila
 * (time 1 VS time 2). Mesmo desenho dos cartões do bot da HIDRA, com a marca BLACK HOLE. Só desenha: não lê saldo nem banco.
 */
const fs=require("node:fs");
const path=require("node:path");
const P=require("../player-card");
const LOGO=path.join(__dirname,"..","..","web","images","icone-blackhole-192.png");
const reais=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}).replace(/\u00a0/g," ");
const limpo=s=>String(s??"").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim();
let logo=null;
async function base(w,h){
  const L=P.canvasLib();
  if(!L)throw new Error("desenho indisponível");
  if(!logo)try{logo=await L.loadImage(fs.readFileSync(LOGO));}catch{/* sem logo */}
  const c=L.createCanvas(w,h),x=c.getContext("2d");
  return {L,c,x};
}
function degrade(x,tipo,pontos,cores){
  const g=tipo==="r"?x.createRadialGradient(...pontos):x.createLinearGradient(...pontos);
  for(const [p,cor] of cores)g.addColorStop(p,cor);
  return g;
}
function escreve(x,t,px,py,{peso=700,tam=20,cor="#fff",lado="left",esp=0,max=0}={}){
  x.textAlign=lado;x.textBaseline="alphabetic";x.fillStyle=cor;x.letterSpacing=esp+"px";
  x.font=P.font(peso,tam);
  while(max&&tam>14&&x.measureText(t).width>max)x.font=P.font(peso,tam-=2);
  x.fillText(t,px,py);x.letterSpacing="0px";
}

/** Cartão do banco: nome, saldo e quanto dá para sacar (centavos). Devolve PNG. */
async function banco({nome,saldo,disponivel}){
  const W=1000,H=630,{c,x}=await base(W,H);
  P.round(x,1,1,W-2,H-2,38);x.save();x.clip();
  x.fillStyle=degrade(x,"l",[0,0,W,H],[[0,"#281936"],[.46,"#171320"],[1,"#0a0810"]]);x.fillRect(0,0,W,H);
  x.fillStyle=degrade(x,"r",[950,20,0,950,20,900],[[0,"rgba(181,135,223,.65)"],[.5,"rgba(98,64,127,.22)"],[1,"rgba(40,25,54,0)"]]);x.fillRect(0,0,W,H);
  // Buraco negro discreto no canto, atrás do texto.
  for(let r=150;r<=420;r+=30){x.strokeStyle=`rgba(216,182,248,${.13-(r-150)/3000})`;x.lineWidth=2;x.beginPath();x.ellipse(800,285,r,r*.3,-.32,0,Math.PI*2);x.stroke();}
  x.fillStyle=degrade(x,"r",[800,285,20,800,285,112],[[0,"rgba(5,3,10,.95)"],[.9,"rgba(5,3,10,.9)"],[.93,"rgba(216,182,248,.55)"],[1,"rgba(168,85,247,0)"]]);x.beginPath();x.arc(800,285,112,0,Math.PI*2);x.fill();
  x.strokeStyle="rgba(216,182,248,.075)";x.lineWidth=1;for(let i=-6;i<26;i++){x.beginPath();x.moveTo(i*52+320,0);x.lineTo(i*52,H);x.stroke();}
  x.restore();
  P.round(x,1,1,W-2,H-2,38);x.strokeStyle=degrade(x,"l",[0,0,W,H],[[0,"rgba(217,179,255,.65)"],[.55,"rgba(110,75,143,.32)"],[1,"rgba(200,143,255,.4)"]]);x.lineWidth=2;x.stroke();
  if(logo)x.drawImage(logo,54,50,84,84);
  escreve(x,"BLACK HOLE BANK",157,104,{peso:800,tam:33,cor:"#f9f5ff",esp:4});
  P.round(x,723,53,225,55,27);x.fillStyle="rgba(237,226,255,.075)";x.fill();x.strokeStyle="rgba(213,182,236,.42)";x.stroke();
  escreve(x,"VIOLET BLACK",836,88,{tam:21,cor:"#f4e8ff",lado:"center",esp:2});
  // Chip e aproximação.
  P.round(x,54,199,93,67,11);x.fillStyle=degrade(x,"l",[54,199,147,266],[[0,"#eee8ed"],[.4,"#777581"],[.7,"#c9c2cb"],[1,"#4c4a55"]]);x.fill();
  x.strokeStyle="rgba(69,65,75,.58)";x.lineWidth=3;P.round(x,77,212,47,40,7);x.stroke();
  x.strokeStyle="rgba(81,76,88,.42)";x.lineWidth=2;x.beginPath();x.moveTo(54,223);x.lineTo(147,223);x.moveTo(54,244);x.lineTo(147,244);x.moveTo(100,199);x.lineTo(100,266);x.stroke();
  x.strokeStyle="#e8d9f5";x.lineWidth=6;x.lineCap="round";for(const r of [14,27,40]){x.beginPath();x.arc(176,233,r,-.85,.85);x.stroke();}
  x.lineCap="butt";
  escreve(x,limpo(nome)||"Jogador",54,382,{peso:800,tam:65,max:892});
  x.strokeStyle="rgba(197,151,233,.27)";x.lineWidth=1;x.beginPath();x.moveTo(54,419);x.lineTo(946,419);x.stroke();
  const rot={tam:20,cor:"#bfa9ce",esp:2},val={peso:800,tam:41,max:385};
  escreve(x,"SALDO",54,484,rot);escreve(x,"DISPONÍVEL PARA SAQUE",465,484,rot);
  escreve(x,reais(saldo),54,548,val);escreve(x,reais(disponivel),465,548,val);
  x.fillStyle="#be7eff";x.beginPath();x.arc(907,572,9,0,Math.PI*2);x.fill();x.strokeStyle="rgba(190,126,255,.5)";x.lineWidth=2;x.beginPath();x.arc(907,572,18,0,Math.PI*2);x.stroke();
  return c.encode("png");
}

const VAGAS={1:[[0,0,96]],2:[[-105,0,74],[105,0,74]],3:[[-165,0,62],[0,0,62],[165,0,62]],4:[[-105,-52,45],[105,-52,45],[-105,74,45],[105,74,45]]};
/** Cartão da fila. times: [[{nome,foto}],[...]]; vaga vazia aparece como AGUARDANDO. vencedor: 1, 2 ou null. */
async function partida({porTime,times,status,vencedor=null}){
  const W=1200,H=500,{L,c,x}=await base(W,H),n=VAGAS[porTime]?porTime:1;
  P.round(x,2,2,W-4,H-4,28);x.save();x.clip();
  x.fillStyle=degrade(x,"l",[0,0,W,H],[[0,"#100819"],[.55,"#1b1029"],[1,"#09070f"]]);x.fillRect(0,0,W,H);
  for(const cx of [260,940]){x.fillStyle=degrade(x,"r",[cx,210,0,cx,210,370],[[0,"rgba(140,54,214,.3)"],[1,"rgba(140,54,214,0)"]]);x.fillRect(0,0,W,H);}
  x.restore();
  P.round(x,2,2,W-4,H-4,28);x.strokeStyle=degrade(x,"l",[0,0,W,0],[[0,"#a86aff"],[.5,"#524069"],[1,"#a86aff"]]);x.lineWidth=3;x.stroke();
  x.strokeStyle="rgba(182,135,230,.28)";x.lineWidth=2;x.beginPath();x.moveTo(25,122);x.lineTo(1175,122);x.moveTo(25,455);x.lineTo(1175,455);x.stroke();
  if(logo)x.drawImage(logo,34,28,66,66);
  escreve(x,"BLACK HOLE",115,70,{peso:800,tam:32,esp:3});
  escreve(x,"MATCHMAKING",116,95,{tam:14,cor:"#b99dcc",esp:4});
  escreve(x,status,1166,70,{tam:18,cor:"#d7b3f5",lado:"right",esp:2});
  for(let l=0;l<2;l++){
    const bx=l?641:31,cx=l?905:295,ganhou=vencedor===l+1;
    P.round(x,bx,145,528,297,22);x.fillStyle="rgba(255,255,255,.035)";x.fill();x.strokeStyle=ganhou?"rgba(242,231,255,.9)":"rgba(118,81,151,.65)";x.lineWidth=2;x.stroke();
    escreve(x,`TIME ${l+1}${ganhou?"  •  VENCEU":""}`,bx+20,180,{tam:19,cor:ganhou?"#fff":"#d5adef",esp:2});
    for(let i=0;i<n;i++){
      const [dx,dy,r]=VAGAS[n][i],px=cx+dx,py=(n===4?276:280)+dy,j=(times[l]||[])[i];
      const nome=j?limpo(j.nome)||"Jogador":"AGUARDANDO";
      x.beginPath();x.arc(px,py,r+5,0,Math.PI*2);x.fillStyle=j?"#a94dff":"#29203b";x.fill();x.strokeStyle=j?"#ddbbff":"#615674";x.lineWidth=3;x.stroke();
      let foto=null;if(j&&j.foto)try{foto=await L.loadImage(j.foto);}catch{/* fica a letra */}
      x.save();x.beginPath();x.arc(px,py,r-3,0,Math.PI*2);x.clip();x.fillStyle=j?"#3c2458":"#171421";x.fillRect(px-r,py-r,r*2,r*2);
      if(foto)x.drawImage(foto,px-r,py-r,r*2,r*2);
      x.restore();
      if(!foto){const t=Math.round(r*(j?.72:.55));escreve(x,j?[...nome][0].toUpperCase():"+",px,py+t*.36,{tam:t,lado:"center",cor:j?"#fff":"#8d7ea0"});}
      escreve(x,nome,px,py+r+(n===4?25:34),{peso:j?700:600,tam:n===4?18:n===3?20:23,lado:"center",cor:j?"#f8f3ff":"#8c819b",max:n===1?420:n===3?155:198});
    }
  }
  x.beginPath();x.arc(600,284,53,0,Math.PI*2);x.fillStyle="#1a0a2a";x.fill();x.strokeStyle="rgba(174,101,243,.65)";x.lineWidth=2;x.stroke();
  escreve(x,"VS",600,299,{peso:800,tam:43,lado:"center"});
  escreve(x,"BLACKHOLECUP.COM.BR",600,484,{tam:16,cor:"#c3a4d8",lado:"center",esp:3});
  return c.encode("png");
}
module.exports={banco,partida,limpo,reais};
