"use strict";
/*
 * Caderno de perguntas do suporte (dono, 2026-12-12): o bot anota as perguntas que ele NAO soube responder bem
 * (nao entendeu, sem certeza, confianca media, reclamacao, "nao resolveu") para a IA analisar depois e virar
 * topico novo em conhecimento.js. Quando a equipe responde no ticket logo depois, a resposta dela fica junto:
 * e o melhor material para ensinar o bot.
 *
 * Privacidade: sem Discord ID, sem nome de usuario; mencao, link, e-mail, CPF e numeros longos saem do texto.
 * Pergunta igual (mesmo texto normalizado) soma "vezes" em vez de repetir linha. Guarda no maximo 3000 linhas.
 */
const {parecido,saco,sensivel}=require("./conversa");
const MAX_LINHAS=3000;
const JANELA_EQUIPE=30*60_000; // resposta da equipe ate 30 min depois da pergunta anotada

let pronto=false;
function preparar(store){
  if(pronto)return;
  store.run(`CREATE TABLE IF NOT EXISTS suporte_perguntas(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chave TEXT NOT NULL UNIQUE,
    texto TEXT NOT NULL,
    motivo TEXT NOT NULL DEFAULT '',
    confianca TEXT NOT NULL DEFAULT '',
    topico TEXT NOT NULL DEFAULT '',
    resposta_bot TEXT NOT NULL DEFAULT '',
    resposta_equipe TEXT NOT NULL DEFAULT '',
    tipo_ticket TEXT NOT NULL DEFAULT '',
    vezes INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'nova' CHECK(status IN ('nova','analisada','ignorada')),
    primeira_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ultima_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  store.run("CREATE INDEX IF NOT EXISTS suporte_perguntas_status ON suporte_perguntas(status,vezes)");
  pronto=true;
}

/** Tira o que identifica alguem: mencao, link, e-mail, CPF/telefone/IDs (5+ digitos). */
function anonimo(txt){
  return String(txt||"").replace(/<a?:\w+:\d+>/g," ").replace(/<[@#][!&]?\d+>/g,"@alguem").replace(/https?:\/\/\S+|www\.\S+|discord\.gg\/\S+/gi,"[link]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,"[email]").replace(/\d[\d.\-\/ ]{4,}\d/g,"[numero]").replace(/\s+/g," ").trim().slice(0,500);
}
const chaveDe=t=>anonimo(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim().slice(0,200);

/** Vale anotar? So o que o bot nao respondeu com seguranca. */
function relevante(r){
  if(!r)return false;
  if(["nao_entendi","sem_certeza","reclamacao","nao_resolvido"].includes(r.motivo))return true;
  return r.confianca==="media";
}

/** Anota a pergunta. Devolve o id da linha (para ligar a resposta da equipe depois) ou 0. */
function anotar(store,{texto,r,tipo=""}){
  try{
    if(!relevante(r)||sensivel(texto))return 0; // senha ou CPF no texto: nao guarda nada
    const chave=chaveDe(texto);
    if(chave.split(" ").length<2)return 0; // "oi", "?", uma palavra solta: nao ensina nada
    preparar(store);
    const motivo=r.motivo||"confianca_media";
    store.run(`INSERT INTO suporte_perguntas(chave,texto,motivo,confianca,topico,resposta_bot,tipo_ticket)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(chave) DO UPDATE SET vezes=vezes+1,ultima_em=CURRENT_TIMESTAMP,motivo=excluded.motivo,
        confianca=excluded.confianca,topico=excluded.topico,resposta_bot=excluded.resposta_bot,
        status=CASE WHEN status='ignorada' THEN 'ignorada' ELSE 'nova' END`,
      chave,anonimo(texto),motivo,String(r.confianca||""),String(r.topico||""),anonimo(r.texto).slice(0,500),String(tipo||"").slice(0,20));
    const n=store.row("SELECT COUNT(*) n FROM suporte_perguntas").n;
    if(n>MAX_LINHAS)store.run(`DELETE FROM suporte_perguntas WHERE id IN (SELECT id FROM suporte_perguntas
      ORDER BY (status='nova') ASC,vezes ASC,ultima_em ASC LIMIT ?)`,n-MAX_LINHAS);
    return store.row("SELECT id FROM suporte_perguntas WHERE chave=?",chave)?.id||0;
  }catch(err){console.warn("[cerebro] anotar:",err.message);return 0;}
}

/** A equipe respondeu no ticket: guarda a resposta junto da ultima pergunta anotada (ate 30 min). */
function respostaDaEquipe(store,{id,em,texto,agora=Date.now()}){
  try{
    if(!id||!texto||agora-em>JANELA_EQUIPE||sensivel(texto))return false;
    preparar(store);
    const t=anonimo(texto);if(t.length<3)return false;
    store.run(`UPDATE suporte_perguntas SET resposta_equipe=CASE WHEN resposta_equipe='' THEN ? ELSE substr(resposta_equipe||' / '||?,1,1000) END
      WHERE id=?`,t,t,id);
    return true;
  }catch(err){console.warn("[cerebro] resposta da equipe:",err.message);return false;}
}

/** Para a analise: perguntas novas, mais repetidas primeiro. */
function pendentes(store,{limite=100}={}){
  preparar(store);
  return store.all(`SELECT id,texto,motivo,confianca,topico,resposta_bot,resposta_equipe,tipo_ticket,vezes,primeira_em,ultima_em
    FROM suporte_perguntas WHERE status='nova' ORDER BY vezes DESC,ultima_em DESC LIMIT ?`,limite);
}
function marcar(store,ids,status="analisada"){
  preparar(store);
  for(const id of ids)store.run("UPDATE suporte_perguntas SET status=? WHERE id=?",status,Number(id));
}

// -- O que a equipe ensina no ticket ("aprende: ...") ------------------------------------------------------------
const MAX_AULAS=500;
let aulasProntas=false,aulas=null; // aulas: cache [{id,saco,resposta}]
function prepararAulas(store){
  if(aulasProntas)return;
  store.run(`CREATE TABLE IF NOT EXISTS suporte_aprendido(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chave TEXT NOT NULL UNIQUE,
    pergunta TEXT NOT NULL,
    resposta TEXT NOT NULL,
    ativo INTEGER NOT NULL DEFAULT 1,
    em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  aulasProntas=true;
}
const ativas=store=>{prepararAulas(store);return aulas??=store.all("SELECT id,pergunta,resposta FROM suporte_aprendido WHERE ativo=1 ORDER BY id DESC LIMIT ?",MAX_AULAS).map(a=>({...a,saco:saco(a.pergunta)}));};
/** Guarda pergunta -> resposta. Ensinar de novo a mesma pergunta troca a resposta. */
function ensinar(store,pergunta,resposta){
  const p=anonimo(pergunta),chave=chaveDe(pergunta),r=String(resposta||"").replace(/<@[!&]?\d+>|@(everyone|here)/g,"").trim().slice(0,1200);
  if(saco(p).size<2||r.length<3||sensivel(pergunta)||sensivel(r))return false;
  prepararAulas(store);
  store.run(`INSERT INTO suporte_aprendido(chave,pergunta,resposta) VALUES(?,?,?)
    ON CONFLICT(chave) DO UPDATE SET resposta=excluded.resposta,ativo=1,em=CURRENT_TIMESTAMP`,chave,p,r);
  aulas=null;return true;
}
/** A aula mais parecida com o texto: {id,resposta,nota} ou null. */
function ensinada(store,texto){
  try{
    const alvo=saco(anonimo(texto));if(alvo.size<2)return null;
    let m=null;for(const a of ativas(store)){const nota=parecido(alvo,a.saco);if(!m||nota>m.nota)m={id:a.id,resposta:a.resposta,nota};}
    return m&&m.nota>=.6?m:null;
  }catch(err){console.warn("[cerebro] ensinada:",err.message);return null;}
}
/** Desliga (não apaga) a aula mais parecida. */
function esquecer(store,texto){
  const a=ensinada(store,texto);if(!a)return false;
  store.run("UPDATE suporte_aprendido SET ativo=0 WHERE id=?",a.id);aulas=null;return true;
}

module.exports={ensinar,ensinada,esquecer,anotar,respostaDaEquipe,pendentes,marcar,_test:{anonimo,chaveDe,relevante,reset:()=>{pronto=false;aulasProntas=false;aulas=null;}}};
