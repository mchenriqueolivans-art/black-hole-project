"use strict";
/*
 * Senha de saque (dono, 29 Dez 2026: "Proteção primeiro"). Quem invadir a conta do Discord de alguém não consegue tirar o
 * dinheiro: para sacar, doar o saldo ou alugar jogador é preciso a senha de 6 números.
 *  - Sem espera (dono, 31 Dez 2026: "pode deixar o saque pra sacar na hora"): cadastrou, já pode sacar. O dono da conta
 *    recebe um aviso no privado. SENHA_SAQUE_ESPERA_HORAS=24 volta à espera de antes.
 *  - A senha fica só como hash scrypt com sal. Nunca vai para log, auditoria ou tela.
 *  - 5 senhas erradas seguidas travam por 1 hora (a contagem fica no banco: reiniciar o site não zera).
 *  - Esqueceu: a equipe zera no Cofre (aba Jogadores).
 * Jogar, pagar inscrição e receber prêmio não pedem senha.
 */
const crypto=require("node:crypto");
const store=require("./store");

const ESPERA_MS=Math.min(168,Math.max(0,Number(process.env.SENHA_SAQUE_ESPERA_HORAS)||0))*3600e3,TRAVA_MS=3600e3,MAX_ERROS=5;
const SCRYPT={N:16384,r:8,p:1,maxmem:64*1024*1024};
const COMUNS=new Set(["123123","112233","121212","101010","102030","696969","131313","123321","159753","147258","142536","010203"]);

function fail(message,codigo){const e=new Error(message);e.expose=true;e.status=400;e.codigo=codigo;throw e;}
const linha=id=>store.row("SELECT * FROM account_senha_saque WHERE discord_id=?",String(id))||null;
const cpfDe=id=>require("./referrals").boundCpf(id);
const quando=ms=>new Date(ms).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(","," às");
function hash(senha){const sal=crypto.randomBytes(16);return sal.toString("base64")+"$"+crypto.scryptSync(senha,sal,32,SCRYPT).toString("base64");}
function confere(senha,guardada){
  const [sal,chave]=String(guardada).split("$"),quero=Buffer.from(chave||"","base64");
  if(quero.length!==32)return false;
  return crypto.timingSafeEqual(quero,crypto.scryptSync(senha,Buffer.from(sal,"base64"),32,SCRYPT));
}
function facil(s,cpf){
  if(/^(\d)\1{5}$/.test(s)||/^(\d\d)\1\1$/.test(s)||COMUNS.has(s))return true;
  if("01234567890".includes(s)||"09876543210".includes(s))return true;
  return Boolean(cpf)&&cpf.includes(s);
}

/** Situação para as telas: {cadastrada, liberaEm (ms, 0 = já liberado), travadaAte (ms, 0 = livre)}. */
function estado(id,now=Date.now()){
  const r=linha(id);
  if(!r||!cpfDe(id))return {cadastrada:false,liberaEm:0,travadaAte:0};
  const libera=Number(r.criada_em)+ESPERA_MS;
  return {cadastrada:true,liberaEm:libera>now?libera:0,travadaAte:Number(r.travada_ate)>now?Number(r.travada_ate):0};
}

/** Primeiro uso: liga o CPF (se ainda não tem) e cria a senha. A espera, se houver, conta daqui. */
function cadastrar(id,{cpf,senha,repetir}={},now=Date.now()){
  id=String(id);
  const R=require("./referrals"),nova=String(senha??"").trim();
  store.tx(()=>{
    if(estado(id,now).cadastrada)fail("Sua conta já tem senha de saque. Esqueceu? Abra um ticket no Discord.","existe");
    const preso=R.boundCpf(id),digitos=String(cpf??"").replace(/\D/g,""),usado=preso||digitos;
    if(!R.validCpf(usado))fail("Informe um CPF válido. O saque é só para chave Pix CPF.","cpf");
    if(preso&&digitos&&digitos!==preso)fail(`Sua conta já está ligada ao CPF ${R.maskCpf(preso)}.`,"cpf");
    if(!/^\d{6}$/.test(nova))fail("A senha de saque precisa ter 6 números.","formato");
    if(nova!==String(repetir??"").trim())fail("As duas senhas não são iguais.","diferente");
    if(facil(nova,usado))fail("Senha fácil demais. Escolha outros 6 números.","facil");
    if(!preso){
      if(store.row("SELECT 1 x FROM account_pix_cpf WHERE cpf=?",usado))fail("Esse CPF já está ligado a outra conta.","cpf");
      store.run("INSERT INTO account_pix_cpf(discord_id,cpf) VALUES(?,?)",id,usado);
      store.audit("account.cpf.bound",null,id,R.maskCpf(usado));
    }
    store.run(`INSERT INTO account_senha_saque(discord_id,hash,criada_em,erros,travada_ate) VALUES(?,?,?,0,0)
      ON CONFLICT(discord_id) DO UPDATE SET hash=excluded.hash,criada_em=excluded.criada_em,erros=0,travada_ate=0`,id,hash(nova),now);
    store.audit("wallet.senha.criada",null,id,"");
  });
  const libera=ESPERA_MS?now+ESPERA_MS:0;
  avisar(id,`🔐 **CPF e senha de saque cadastrados na sua carteira da Black Hole.**\n${libera?`O saldo pode sair a partir de **${quando(libera)}** (horário de Brasília).`:"Você já pode sacar."}\n\n⚠️ **Não foi você?** Abra um ticket agora: a equipe segura o seu dinheiro.`);
  return {liberaEm:libera};
}

/**
 * Confere a senha antes de qualquer saída do saldo. Chamar FORA de store.tx: o erro precisa ficar contado mesmo quando a
 * operação é desfeita.
 */
function exigir(id,senha,now=Date.now()){
  id=String(id);
  const e=estado(id,now);
  if(!e.cadastrada)fail("Primeiro cadastre seu CPF e sua senha de saque na carteira.","sem-senha");
  if(e.travadaAte)fail(`Muitas senhas erradas. Tente de novo em ${Math.ceil((e.travadaAte-now)/60000)} min.`,"travada");
  if(e.liberaEm)fail(`Por segurança, o saldo só pode sair a partir de ${quando(e.liberaEm)}.`,"espera");
  const s=String(senha??"").trim();
  if(!s)fail("Digite sua senha de saque.","vazia");
  const r=linha(id);
  if(!/^\d{6}$/.test(s)||!confere(s,r.hash)){
    const erros=Number(r.erros)+1;
    if(erros>=MAX_ERROS){
      store.run("UPDATE account_senha_saque SET erros=0,travada_ate=? WHERE discord_id=?",now+TRAVA_MS,id);
      store.audit("wallet.senha.travada",null,id,MAX_ERROS+" senhas erradas");
      avisar(id,"⚠️ **Erraram 5 vezes a senha de saque da sua carteira da Black Hole.** Os saques ficam travados por 1 hora.\n\n**Não foi você?** Abra um ticket agora.");
      fail("Senha errada. Por segurança, travou por 1 hora.","travada");
    }
    store.run("UPDATE account_senha_saque SET erros=? WHERE discord_id=?",erros,id);
    store.audit("wallet.senha.errada",null,id,`tentativa ${erros}/${MAX_ERROS}`);
    fail(`Senha errada. Restam ${MAX_ERROS-erros} ${MAX_ERROS-erros===1?"tentativa":"tentativas"}.`,"errada");
  }
  if(Number(r.erros))store.run("UPDATE account_senha_saque SET erros=0 WHERE discord_id=?",id);
  return true;
}

/** Cofre: zera a senha (e, se pedido, desliga o CPF). Saque aberto que ainda não está sendo pago volta para o saldo. */
function zerar(actor,id,{tirarCpf=false}={}){
  id=String(id);
  const recusados=store.tx(()=>{
    const tinha=store.run("DELETE FROM account_senha_saque WHERE discord_id=?",id).changes;
    const cpf=tirarCpf?store.run("DELETE FROM account_pix_cpf WHERE discord_id=?",id).changes:0;
    if(!tinha&&!cpf)fail("Esse jogador não tem senha de saque.","sem-senha");
    const r=require("./referrals").rejectOpenWithdrawals(id,String(actor),"senha de saque zerada");
    store.audit("wallet.senha.zerada",null,String(actor),JSON.stringify({jogador:id,cpf:Boolean(cpf)}));
    return r;
  });
  avisar(id,`🔐 **A equipe zerou a sua senha de saque da Black Hole${tirarCpf?" e desligou o CPF":""}.** Cadastre de novo na carteira.${ESPERA_MS?` O saldo volta a poder sair ${ESPERA_MS/3600e3} h depois.`:""}`);
  return {recusados};
}

/** Aviso no privado. DM fechada ou bot fora do ar nunca atrapalha. */
function avisar(id,texto){
  setImmediate(async()=>{
    try{
      const client=require("./discord").client;
      if(!client||!client.isReady())return;
      await (await client.users.fetch(String(id))).send({content:texto,allowedMentions:{parse:[]}});
    }catch(error){console.warn("[senha de saque] aviso no privado:",String(error&&(error.code||error.message)||"erro").slice(0,60));}
  });
}
module.exports={estado,cadastrar,exigir,zerar,quando,ESPERA_MS,TRAVA_MS,MAX_ERROS};
