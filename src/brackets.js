"use strict";
/*
 * Chave de mata-mata (campeonato com format='mata-mata'), desenhada espelhada na tela.
 * Os times confirmados entram em ordem de inscrição; a chave tem o tamanho da próxima
 * potência de 2 e quem fica sem adversário passa direto (BYE). A organização marca o
 * vencedor de cada jogo no painel; trocar um vencedor apaga o que dependia dele.
 * O formato 'quedas' (pontos por queda) continua no placar que já existia (store.standings).
 */
const store=require("./store");

const fail=message=>{const error=new Error(message);error.expose=true;throw error;};
function teams(tid){
  // Profissional (12 Dez): a chave \u00e9 s\u00f3 dos 4 melhores das quedas, em ordem de pontos (1\u00ba x 4\u00ba, 2\u00ba x 3\u00ba).
  const t=store.tournament(Number(tid));
  const F=require("./formatos");
  if(t&&F.kindOf(t)==="profissional"){
    const ids=F.finalists(t);
    const rows=store.all("SELECT id,team_name,captain_discord_id FROM registrations WHERE tournament_id=? AND status='confirmed'",Number(tid));
    return ids.map(id=>rows.find(r=>r.id===id)).filter(Boolean);
  }
  // Chave congelada no início (rodada de testes, 19 Dez 2026): um time que sai ou entra depois de começar remontava a
  // chave inteira (resultados sumiam e os confrontos mudavam). Depois de começar, a ordem é a gravada; quem não está
  // mais confirmado continua no lugar e perde por W.O.
  sementes();
  const fixas=store.all("SELECT registration_id id FROM bracket_seeds WHERE tournament_id=? ORDER BY seed",Number(tid));
  if(fixas.length){
    const rows=new Map(store.all("SELECT id,team_name,captain_discord_id,status FROM registrations WHERE tournament_id=?",Number(tid)).map(r=>[r.id,r]));
    return fixas.map(x=>rows.get(x.id)).filter(Boolean).map(r=>({...r,wo:r.status!=="confirmed"}));
  }
  const list=store.all("SELECT id,team_name,captain_discord_id FROM registrations WHERE tournament_id=? AND status='confirmed' ORDER BY id",Number(tid));
  if(t&&t.status==="closed"&&list.length){
    // Sorteio na hora de começar (rodada de testes, 19 Dez 2026): na ordem de inscrição os primeiros a entrar
    // ganhavam sempre o BYE. Antes de começar a prévia segue a inscrição; ao começar a ordem é sorteada e congelada.
    const crypto=require("crypto");
    const sorteada=list.slice();
    for(let i=sorteada.length-1;i>0;i--){const j=crypto.randomInt(i+1);[sorteada[i],sorteada[j]]=[sorteada[j],sorteada[i]];}
    store.tx(()=>{sorteada.forEach((r,i)=>store.run("INSERT OR IGNORE INTO bracket_seeds(tournament_id,seed,registration_id) VALUES(?,?,?)",Number(tid),i+1,r.id));});
    const gravadas=store.all("SELECT registration_id id FROM bracket_seeds WHERE tournament_id=? ORDER BY seed",Number(tid));
    const rows=new Map(store.all("SELECT id,team_name,captain_discord_id FROM registrations WHERE tournament_id=?",Number(tid)).map(r=>[r.id,r]));
    return gravadas.map(x=>rows.get(x.id)).filter(Boolean);
  }
  return list;
}
let tabela=false;
function sementes(){
  if(tabela)return;
  store.db.exec("CREATE TABLE IF NOT EXISTS bracket_seeds(tournament_id INTEGER NOT NULL,seed INTEGER NOT NULL,registration_id INTEGER NOT NULL,PRIMARY KEY(tournament_id,seed))");
  tabela=true;
}
function seedOrder(size){
  // 1 contra o último, 2 contra o penúltimo... distribuído para os melhores só se cruzarem no fim.
  let order=[1];
  while(order.length<size){
    const n=order.length*2;
    order=order.flatMap(x=>[x,n+1-x]);
  }
  return order;
}
const roundName=(matches)=>matches===1?"Final":matches===2?"Semifinal":matches===4?"Quartas":matches===8?"Oitavas":`Rodada de ${matches*2}`;
function build(tid){
  const list=teams(tid);
  const size=Math.max(2,2**Math.ceil(Math.log2(Math.max(2,list.length))));
  const bySeed=new Map(list.map((t,i)=>[i+1,t]));
  const saved=new Map(store.all("SELECT round,slot,a_reg,b_reg,winner_reg FROM bracket_matches WHERE tournament_id=?",Number(tid)).map(m=>[m.round+":"+m.slot,m]));
  const team=id=>{const t=list.find(x=>x.id===id);return t?{reg:t.id,name:t.team_name,captain:t.captain_discord_id,...(t.wo?{wo:true}:{})}:null;};
  const rounds=[];
  const seeds=seedOrder(size);
  let current=[];
  for(let i=0;i<size;i+=2){
    const a=bySeed.get(seeds[i]),b=bySeed.get(seeds[i+1]);
    current.push({a:a?team(a.id):null,b:b?team(b.id):null});
  }
  let r=1;
  while(current.length){
    for(let s=0;s<current.length;s++){
      const m=current[s];
      m.round=r;m.slot=s;
      const row=saved.get(r+":"+s),stored=row&&row.winner_reg;
      // O resultado gravado só vale para o MESMO confronto (sem "fantasma" de um jogo que mudou; rodada 19 Dez 2026).
      const mesmoPar=row&&(row.a_reg==null||(m.a&&m.b&&[row.a_reg,row.b_reg].sort().join()===[m.a.reg,m.b.reg].sort().join()));
      if(stored&&mesmoPar&&((m.a&&m.a.reg===stored)||(m.b&&m.b.reg===stored)))m.winner=stored;
      else if(m.a&&m.b&&Boolean(m.a.wo)!==Boolean(m.b.wo)){   // saiu depois de começar: perde por W.O.
        m.winner=m.a.wo?m.b.reg:m.a.reg;m.wo=true;
        if(current.length>1)m.bye=true;                      // na final o campeão vale (a final teve os dois times)
      }
      else if(m.a&&!m.b&&r===1)m.winner=m.a.reg,m.bye=true;
      else if(m.b&&!m.a&&r===1)m.winner=m.b.reg,m.bye=true;
      else m.winner=null;
    }
    rounds.push({round:r,name:roundName(current.length),matches:current});
    if(current.length===1)break;
    const next=[];
    for(let s=0;s<current.length;s+=2){
      const w=m=>m.winner?team(m.winner):null;
      next.push({a:w(current[s]),b:w(current[s+1])});
    }
    current=next;r++;
  }
  const final=rounds[rounds.length-1].matches[0];
  // Campeão só com a final jogada (os dois times): com 1 time ele "passa direto" (BYE) e não é campeão.
  return {size,teams:list.length,rounds,champion:final&&final.winner&&final.a&&final.b&&!final.bye?team(final.winner):null};
}
function setWinner(tid,round,slot,regId,actor){
  return store.tx(()=>{
    const b=build(tid);
    const r=b.rounds.find(x=>x.round===Number(round));
    const m=r&&r.matches[Number(slot)];
    if(!m||!m.a||!m.b)fail("Este jogo ainda não tem os dois times.");
    const reg=Number(regId);
    if(reg!==m.a.reg&&reg!==m.b.reg)fail("Escolha um dos dois times do jogo.");
    store.run(`INSERT INTO bracket_matches(tournament_id,round,slot,a_reg,b_reg,winner_reg,decided_by,decided_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(tournament_id,round,slot) DO UPDATE SET a_reg=excluded.a_reg,b_reg=excluded.b_reg,winner_reg=excluded.winner_reg,decided_by=excluded.decided_by,decided_at=excluded.decided_at`,
      Number(tid),m.round,m.slot,m.a.reg,m.b.reg,reg,String(actor||""));
    // Trocar o vencedor apaga os jogos seguintes que dependiam do resultado antigo.
    if(m.winner&&m.winner!==reg)apagarCaminho(tid,m.round,m.slot);
    store.audit("bracket.winner",Number(tid),String(actor||""),`${m.round}:${m.slot}:${reg}`);
    return build(tid);
  });
}
/** Apaga só os jogos que dependiam deste: a mesma posição subindo a chave (o outro lado da chave fica). */
function apagarCaminho(tid,round,slot){
  let s=Number(slot);
  for(let r=Number(round)+1;r<=12;r++){s=Math.floor(s/2);store.run("DELETE FROM bracket_matches WHERE tournament_id=? AND round=? AND slot=?",Number(tid),r,s);}
}
function clearWinner(tid,round,slot,actor){
  store.run("DELETE FROM bracket_matches WHERE tournament_id=? AND round=? AND slot=?",Number(tid),Number(round),Number(slot));
  apagarCaminho(tid,round,slot);
  store.audit("bracket.cleared",Number(tid),String(actor||""),`${round}:${slot}`);
  return build(tid);
}
module.exports={build,setWinner,clearWinner,seedOrder};
