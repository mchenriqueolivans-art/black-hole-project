"use strict";
// Gerador de QR Code próprio (sem dependência externa): modo byte, correção de
// erro nível M, versões 1 a 10 (até 213 bytes — sobra para o link de um perfil).
// Saídas: matriz de módulos, SVG e PNG. Padrão ISO/IEC 18004.
const zlib=require("node:zlib");

const ECC_PER_BLOCK=[0,10,16,26,18,24,16,18,22,22,26]; // nível M, por versão
const BLOCKS=[0,1,1,1,2,2,4,4,4,5,5];
const MAX_VERSION=10;

function rawModules(version){
  let n=(16*version+128)*version+64;
  if(version>=2){const align=Math.floor(version/7)+2;n-=(25*align-10)*align-55;if(version>=7)n-=36;}
  return n;
}
const dataCodewords=version=>Math.floor(rawModules(version)/8)-ECC_PER_BLOCK[version]*BLOCKS[version];

// Aritmética de Reed-Solomon em GF(2^8), polinômio 0x11D.
function gfMul(x,y){let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x;}return z;}
function rsDivisor(degree){
  const result=new Array(degree).fill(0);result[degree-1]=1;
  let root=1;
  for(let i=0;i<degree;i++){
    for(let j=0;j<degree;j++){result[j]=gfMul(result[j],root);if(j+1<degree)result[j]^=result[j+1];}
    root=gfMul(root,2);
  }
  return result;
}
function rsRemainder(data,divisor){
  const result=new Array(divisor.length).fill(0);
  for(const b of data){
    const factor=b^result.shift();result.push(0);
    for(let i=0;i<divisor.length;i++)result[i]^=gfMul(divisor[i],factor);
  }
  return result;
}

/** Bytes do texto -> palavras-código já com correção de erro e intercaladas. */
function codewords(bytes,version){
  const capacity=dataCodewords(version),bits=[];
  const push=(value,length)=>{for(let i=length-1;i>=0;i--)bits.push((value>>>i)&1);};
  push(4,4);push(bytes.length,version<10?8:16);
  for(const b of bytes)push(b,8);
  push(0,Math.min(4,capacity*8-bits.length));
  push(0,(8-bits.length%8)%8);
  for(let pad=0xEC;bits.length<capacity*8;pad^=0xEC^0x11)push(pad,8);
  const data=[];
  for(let i=0;i<bits.length;i+=8){let b=0;for(let j=0;j<8;j++)b=(b<<1)|bits[i+j];data.push(b);}

  const blocks=BLOCKS[version],ecc=ECC_PER_BLOCK[version],raw=Math.floor(rawModules(version)/8);
  const shortBlocks=blocks-raw%blocks,shortLength=Math.floor(raw/blocks);
  const divisor=rsDivisor(ecc),parts=[];
  for(let i=0,k=0;i<blocks;i++){
    const chunk=data.slice(k,k+shortLength-ecc+(i<shortBlocks?0:1));k+=chunk.length;
    const remainder=rsRemainder(chunk,divisor);
    if(i<shortBlocks)chunk.push(0); // preenchimento: ignorado na intercalação
    parts.push(chunk.concat(remainder));
  }
  const result=[];
  for(let i=0;i<parts[0].length;i++)
    for(let j=0;j<parts.length;j++)
      if(i!==shortLength-ecc||j>=shortBlocks)result.push(parts[j][i]);
  return result;
}

const MASKS=[
  (x,y)=>(x+y)%2===0,(x,y)=>y%2===0,(x,y)=>x%3===0,(x,y)=>(x+y)%3===0,
  (x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,(x,y)=>x*y%2+x*y%3===0,
  (x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0
];

function build(version,data,mask){
  const size=version*4+17;
  const modules=Array.from({length:size},()=>new Array(size).fill(false));
  const reserved=Array.from({length:size},()=>new Array(size).fill(false));
  const set=(x,y,dark)=>{if(x<0||y<0||x>=size||y>=size)return;modules[y][x]=!!dark;reserved[y][x]=true;};

  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])
    for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      const distance=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,distance!==2&&distance!==4);
    }
  if(version>=2){
    const count=Math.floor(version/7)+2,step=Math.ceil((version*4+4)/(count*2-2))*2,positions=[6];
    for(let p=size-7;positions.length<count;p-=step)positions.splice(1,0,p);
    for(let i=0;i<count;i++)for(let j=0;j<count;j++){
      if((i===0&&j===0)||(i===0&&j===count-1)||(i===count-1&&j===0))continue;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)
        set(positions[i]+dx,positions[j]+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
    }
  }
  // Informação de formato (nível M = 00) + máscara, com BCH e XOR padrão.
  const format=mask; // (bits do nível M = 0) << 3 | máscara
  let remainder=format;
  for(let i=0;i<10;i++)remainder=(remainder<<1)^((remainder>>>9)*0x537);
  const formatBits=((format<<10)|remainder)^0x5412;
  const bit=i=>((formatBits>>>i)&1)!==0;
  for(let i=0;i<=5;i++)set(8,i,bit(i));
  set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
  for(let i=9;i<15;i++)set(14-i,8,bit(i));
  for(let i=0;i<8;i++)set(size-1-i,8,bit(i));
  for(let i=8;i<15;i++)set(8,size-15+i,bit(i));
  set(8,size-8,true);
  if(version>=7){
    let rem=version;
    for(let i=0;i<12;i++)rem=(rem<<1)^((rem>>>11)*0x1F25);
    const versionBits=(version<<12)|rem;
    for(let i=0;i<18;i++){
      const dark=((versionBits>>>i)&1)!==0,a=size-11+i%3,b=Math.floor(i/3);
      set(a,b,dark);set(b,a,dark);
    }
  }
  // Dados em zigue-zague, já com a máscara aplicada.
  let index=0;
  for(let right=size-1;right>=1;right-=2){
    if(right===6)right=5;
    for(let vertical=0;vertical<size;vertical++)for(let j=0;j<2;j++){
      const x=right-j,upward=((right+1)&2)===0,y=upward?size-1-vertical:vertical;
      if(reserved[y][x])continue;
      let dark=false;
      if(index<data.length*8){dark=((data[index>>>3]>>>(7-(index&7)))&1)!==0;}
      index++;
      modules[y][x]=dark!==MASKS[mask](x,y);
    }
  }
  return modules;
}

/** Penalidade simplificada (sequências, blocos 2x2 e equilíbrio) para escolher a máscara. */
function penalty(modules){
  const size=modules.length;let result=0,dark=0;
  for(let y=0;y<size;y++){
    let runX=1,runY=1;
    for(let x=0;x<size;x++){
      if(modules[y][x])dark++;
      if(x>0){
        if(modules[y][x]===modules[y][x-1]){runX++;if(runX===5)result+=3;else if(runX>5)result++;}else runX=1;
        if(modules[x][y]===modules[x-1][y]){runY++;if(runY===5)result+=3;else if(runY>5)result++;}else runY=1;
      }
      if(x>0&&y>0&&modules[y][x]===modules[y][x-1]&&modules[y][x]===modules[y-1][x]&&modules[y][x]===modules[y-1][x-1])result+=3;
    }
  }
  return result+Math.floor(Math.abs(dark*20-size*size*10)/(size*size))*10;
}

/** Matriz quadrada de booleanos (true = módulo escuro), sem a margem. */
function matrix(text){
  const bytes=[...Buffer.from(String(text),"utf8")];
  let version=1;
  while(version<=MAX_VERSION&&bytes.length>dataCodewords(version)-(version<10?2:3))version++;
  if(version>MAX_VERSION)throw new Error("Texto longo demais para o QR Code.");
  const data=codewords(bytes,version);
  let best=null,bestScore=Infinity;
  for(let mask=0;mask<8;mask++){
    const candidate=build(version,data,mask),score=penalty(candidate);
    if(score<bestScore){best=candidate;bestScore=score;}
  }
  return best;
}

/** SVG com margem de 4 módulos, fundo branco e módulos pretos. */
function svg(text){
  const modules=matrix(text),size=modules.length,margin=4,total=size+margin*2;
  let path="";
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(modules[y][x])path+=`M${x+margin} ${y+margin}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** PNG em tons de cinza, com margem de 4 módulos. scale = pixels por módulo. */
function png(text,scale=16){
  const modules=matrix(text),size=modules.length,margin=4,side=(size+margin*2)*scale,stride=side+1;
  // Tudo branco, com o filtro "none" (0) no começo de cada linha. A margem fica assim.
  const raw=Buffer.alloc(stride*side,255);
  for(let y=0;y<side;y++)raw[y*stride]=0;
  // Cada linha de módulos vira uma linha de pixels montada UMA vez e copiada nas "scale" linhas
  // (auditoria, 2026-12-06: mais barato e com os mesmos bytes de antes).
  const line=Buffer.alloc(stride);
  for(let my=0;my<size;my++){
    line.fill(255);line[0]=0;
    const row=modules[my];
    for(let mx=0;mx<size;mx++)if(row[mx])line.fill(0,1+(mx+margin)*scale,1+(mx+margin+1)*scale);
    const top=(my+margin)*scale;
    for(let k=0;k<scale;k++)line.copy(raw,(top+k)*stride);
  }
  const chunk=(type,body)=>{
    const head=Buffer.alloc(4);head.writeUInt32BE(body.length);
    const typed=Buffer.concat([Buffer.from(type,"ascii"),body]);
    const crc=Buffer.alloc(4);crc.writeUInt32BE(zlib.crc32(typed)>>>0);
    return Buffer.concat([head,typed,crc]);
  };
  const header=Buffer.alloc(13);
  header.writeUInt32BE(side,0);header.writeUInt32BE(side,4);
  header[8]=8;header[9]=0;header[10]=0;header[11]=0;header[12]=0; // 8 bits, cinza
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",zlib.deflateSync(raw,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}

module.exports={matrix,svg,png};
