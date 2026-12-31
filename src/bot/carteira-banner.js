"use strict";
// Banner "Carteira" da Black Hole no painel do Discord: desenhado uma vez, com as fontes do cartão de jogador.
let png=null;
function imagem(){
  if(png)return png;
  const P=require("../player-card"),L=P.canvasLib();
  if(!L)throw new Error("desenho indisponível");
  const W=1086,H=362,c=L.createCanvas(W,H),x=c.getContext("2d"),X=800,Y=181;
  x.fillStyle="#05030a";x.fillRect(0,0,W,H);
  const luz=x.createRadialGradient(X,Y,60,X,Y,520);
  luz.addColorStop(0,"rgba(139,92,246,.6)");luz.addColorStop(.4,"rgba(76,29,149,.28)");luz.addColorStop(1,"rgba(0,0,0,0)");
  x.fillStyle=luz;x.fillRect(0,0,W,H);
  for(let i=0;i<70;i++){x.fillStyle=`rgba(216,204,255,${.12+(i*37%50)/100})`;x.beginPath();x.arc(i*397%W,i*211%H,.6+(i%3)*.5,0,Math.PI*2);x.fill();}
  // Anéis inclinados: a metade de trás, o buraco e a metade da frente por cima.
  const anel=(a,b)=>{for(let r=104;r<=232;r+=8){const f=1-(r-104)/136;x.strokeStyle=`rgba(${150+f*90|0},${95+f*110|0},255,${.12+f*.62})`;x.lineWidth=1.5+f*4;x.beginPath();x.ellipse(X,Y,r,r*.27,-.2,a,b);x.stroke();}};
  anel(Math.PI,Math.PI*2);
  x.shadowColor="#a855f7";x.shadowBlur=44;x.fillStyle="#000";x.beginPath();x.arc(X,Y,84,0,Math.PI*2);x.fill();
  x.lineWidth=4;x.strokeStyle="#e9d5ff";x.stroke();x.shadowBlur=0;
  anel(0,Math.PI);
  x.textAlign="left";x.textBaseline="middle";
  x.fillStyle="#fff";x.font=P.font(800,76);x.fillText("Carteira",64,160);
  x.fillStyle="#c4b5fd";x.font=P.font(700,32);x.fillText("Black Hole",68,226);
  return png=c.toBuffer("image/png");
}
module.exports={imagem};
