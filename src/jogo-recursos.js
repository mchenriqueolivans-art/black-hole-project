"use strict";
/*
 * Funções de cada jogo (dono, 2 Jan 2027: "queria algo padrão do nosso projeto").
 *
 * Antes cada função tinha um "só El Rush" escrito à mão (Partida Valendo, Diário, criar pelo site,
 * criar sem taxa). Agora todas leem daqui. O padrão de cada jogo fica em PADRAO; o dono liga e desliga no
 * /admin/jogos e vale na hora, sem reiniciar o site (a escolha fica na tabela jogo_recursos).
 * O launcher lê a mesma lista em /launcher/jogos.json.
 */
const store=require("./store");
const {GAMES}=require("./games");

const RECURSOS=Object.freeze([
  Object.freeze({id:"valendo",nome:"Partida Valendo",desc:"Salas e fila valendo dinheiro, no site e no launcher."}),
  Object.freeze({id:"diario",nome:"Diário",desc:"Campeonato diário com mediadores."}),
  Object.freeze({id:"criarSite",nome:"Criar campeonato pelo site",desc:"Botão \"Crie seu campeonato\" no site. No launcher todos os jogos já criam."}),
  Object.freeze({id:"criarGratis",nome:"Criar campeonato sem taxa",desc:"Tira a taxa de R$ 1,00 da criação de campeonato."})
]);
const IDS=new Set(RECURSOS.map(r=>r.id));
// Como estava antes desta mudança: tudo ligado só no El Rush.
const PADRAO=Object.freeze({"el-rush":Object.freeze({valendo:true,diario:true,criarSite:true,criarGratis:true})});
const jogoValido=id=>GAMES.some(g=>g.id===id);

let tabelaPronta=false,cache=null;
function tabela(){
  if(tabelaPronta)return;
  // Sem migração numerada: várias sessões mexem nas migrações ao mesmo tempo; IF NOT EXISTS não briga com nenhuma.
  store.db.exec(`CREATE TABLE IF NOT EXISTS jogo_recursos(
    game_id TEXT NOT NULL,
    recurso TEXT NOT NULL,
    ligado INTEGER NOT NULL CHECK(ligado IN (0,1)),
    por TEXT,
    em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(game_id,recurso))`);
  tabelaPronta=true;
}
function escolhas(){
  if(cache)return cache;
  const m=new Map();
  try{tabela();for(const r of store.all("SELECT game_id,recurso,ligado FROM jogo_recursos"))m.set(r.game_id+"|"+r.recurso,Boolean(r.ligado));}
  catch{/* banco fora do ar: fica o padrão */}
  cache=m;return m;
}

/** O recurso está ligado nesse jogo? Jogo fora da lista (ou que saiu dela) nunca tem. */
function tem(gameId,recurso){
  const id=String(gameId||"");
  if(!IDS.has(recurso)||!jogoValido(id))return false;
  const k=id+"|"+recurso,e=escolhas();
  if(e.has(k))return e.get(k);
  return Boolean(PADRAO[id]&&PADRAO[id][recurso]);
}
/** Jogos com o recurso ligado, na ordem da lista do site. */
const jogosCom=recurso=>GAMES.filter(g=>tem(g.id,recurso)).map(g=>g.id);
/** Tudo de um jogo: {valendo:true,diario:false,...}. */
function doJogo(gameId){const o={};for(const r of RECURSOS)o[r.id]=tem(gameId,r.id);return o;}

function ligar(gameId,recurso,ligado,por){
  const id=String(gameId||"");
  if(!jogoValido(id))throw Object.assign(new Error("Jogo inválido."),{expose:true,status:400});
  if(!IDS.has(recurso))throw Object.assign(new Error("Função inválida."),{expose:true,status:400});
  tabela();
  store.run(`INSERT INTO jogo_recursos(game_id,recurso,ligado,por,em) VALUES(?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(game_id,recurso) DO UPDATE SET ligado=excluded.ligado,por=excluded.por,em=excluded.em`,id,recurso,ligado?1:0,por==null?null:String(por));
  cache=null;
  try{store.audit("jogo_recurso",null,por==null?null:String(por),`${id} ${recurso}=${ligado?"ligado":"desligado"}`);}catch{}
  return tem(id,recurso);
}

/** Um "Set" que sempre lê o estado atual: troca os antigos new Set(["el-rush"]) sem mudar quem chama .has(). */
function conjunto(recurso){
  return Object.freeze({
    has:id=>tem(id,recurso),
    get size(){return jogosCom(recurso).length;},
    [Symbol.iterator](){return jogosCom(recurso)[Symbol.iterator]();}
  });
}
/** Primeiro jogo com o recurso (para links e padrões que antes eram "el-rush"). */
const primeiro=(recurso,reserva="el-rush")=>jogosCom(recurso)[0]||reserva;

const _limparCache=()=>{cache=null;tabelaPronta=false;};
module.exports={RECURSOS,PADRAO,tem,jogosCom,doJogo,ligar,conjunto,primeiro,_limparCache};
