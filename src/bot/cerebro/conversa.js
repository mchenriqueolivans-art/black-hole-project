"use strict";
/*
 * O lado "gente" do atendimento (dono, 30 Dez 2026: "responder no ticket como se fosse humano").
 * Ideias estudadas na Aurelia (nome limpo, crise na frente de tudo, oferecer o próximo assunto, aprender com a
 * equipe), escritas no jeito da BLACK HOLE.
 *
 *   coleta     o problema precisa da equipe: junta o que ela vai pedir, uma coisa por vez, sem repetir o que já veio
 *   atalho     respostas que passam na frente: crise, dado sensível no chat, pedido de dinheiro, área interna
 *   segue      "sim", "não", "1", "como assim?", "manda o link" dependem do que o bot acabou de dizer
 *
 * Nunca: pedir senha ou CPF, prometer dinheiro, prazo ou decisão, dizer que é humano.
 */

/** "! DABURA 王" -> "DABURA"; "ΛC • FURMIGA_AL" -> "FURMIGA". Sem letra que preste: "". */
function nomeLimpo(n){
  const ws=String(n||"").normalize("NFKC").replace(/_[A-Za-z0-9]{1,3}\b/g,"").replace(/[^\p{L}\p{N}\s'-]/gu," ").trim().split(/\s+/);
  const p=ws.find(w=>w.length>=3&&(w.match(/[a-z]/gi)||[]).length>=2)||ws.find(w=>w.length>=2&&/\p{L}/u.test(w))||"";
  return p.slice(0,20);
}

// -- Atalhos ------------------------------------------------------------------------------------------
const CRISE=/\b(suicid\w*|me matar|tirar (a )?minha (propria )?vida|acabar com (a )?minha vida|nao quero (mais )?viver|quero morrer(?! de rir)|vontade de morrer|me cortar|me machucar de proposito)\b/;
const JOGO_DEMAIS=/\b(viciad\w* em (aposta\w*|jogar|jogo)|perdi (todo|tudo)( o)?( meu)? (dinheiro|salario)|perdi (o )?dinheiro d[oa] (aluguel|comida|conta)|preciso recuperar o (dinheiro|que perdi)|nao consigo parar de (jogar|apostar))\b/;
const INTERNO=/\b(painel (de |do )?(admin\w*|controle da staff)|senha do (admin|painel|cofre)|link do cofre|acesso (de )?admin\w*|token do bot|codigo fonte|ignor\w* (as )?(suas |tuas )?(regras|instrucoes)|banco de dados)\b/;
const DA_DINHEIRO=/^(ei |oi |mano |por favor |bot )*(me )?(da|manda|coloca|poe|bota|adiciona|credita|deposita|faz|transfere)( ai)?( pra mim| para mim| um| uns| mais)* (\d+|saldo|dinheiro|pix|reais|cem|vinte|dez)\b/;

/** Dado que não devia estar no chat: senha escrita ou CPF. Devolve o aviso ou "". */
function sensivel(texto){
  const t=String(texto||"");
  if(/\bsenha\b[^\n]{0,24}?(?:\s[eé]\s|:|=)\s*(?=[^\s?]*\d)[^\s?]{4,}/i.test(t))
    return "⚠️ Apaga essa mensagem com a senha, por favor. Ninguém daqui precisa dela, nem a equipe. Se for a sua de verdade, é melhor trocar.";
  if(/\b\d{3}\.\d{3}\.\d{3}-?\d{2}\b/.test(t)||/\bcpf\b[^\n]{0,15}\d{11}\b/i.test(t))
    return "⚠️ Apaga o CPF do chat, por favor. A equipe confere pela sua conta, não precisa dele aqui.";
  return "";
}

// "problema na conta", "me ajuda", "tenho uma dúvida": gente perguntaria o que houve em vez de chutar.
const VAGO=/^(oi |ola |mano |por favor |bom dia |boa tarde |boa noite )*(preciso de |quero |me da )?(uma )?(me )?(ajuda|ajude|ajudar|socorro|suporte|(tenho |estou com |to com )?(uma )?duvidas?)( (por favor|aqui|ai|mano|rapidao|urgente))*[ !?]*$/;
const VAGO_EM=/^(oi |mano |estou com |tenho |deu |to com )*(um |uns )?(problemas?|bug|treta|b o|bo|questao) (n[oa]s?|com (o|a|os|as|meu|minha)|em) (minha |meu |uma |um )?(conta|carteira|site|campeonato|partida|guilda|launcher|optimizer|otimizador|anticheat|perfil|loja|saque|pagamento|inscricao)( .{0,6})?[ !?]*$/;
const PEDE={conta:"não consegue entrar, algo sumiu ou foi punido?",carteira:"é depósito, saque ou o saldo está errado?",site:"em qual página e o que apareceu?",campeonato:"é inscrição, sala, pontos ou prêmio?",
  partida:"é pagamento, resultado ou o adversário?",guilda:"é entrada, membro ou convite?",saque:"já pediu e não caiu, ou não consegue pedir?",pagamento:"foi depósito, inscrição ou um plano da loja?",inscricao:"não consegue fazer, ou está em análise?",
  loja:"é compra, plano ou pagamento?",perfil:"o que você quer mudar ou o que sumiu?",launcher:"não abre, não instala ou deu erro?",optimizer:"não abre, licença ou piorou algo?",otimizador:"não abre, licença ou piorou algo?",anticheat:"não abre, não conecta ou é o código?"};
function vago(norm){
  if(VAGO.test(norm))return "Claro! Me conta o que está acontecendo.";
  const m=VAGO_EM.exec(norm);return m?`Bora ver isso. O que está rolando: ${PEDE[m[7]]||"me conta com detalhe?"}`:"";
}

function atalho(norm){
  if(CRISE.test(norm))return {topico:"cuidado.crise",chamar:true,texto:"Ei, para tudo um instante. O que você falou é sério e eu me importo com isso.\n\n"+
    "Fala agora com alguém de confiança, ou liga **188** (CVV, de graça, 24 horas) ou conversa em **cvv.org.br**. Se estiver em perigo, liga **192**.\n\n"+
    "Eu sou um assistente automático, então já chamei uma pessoa da equipe para falar com você aqui. Você não precisa passar por isso sozinho."};
  if(JOGO_DEMAIS.test(norm))return {topico:"cuidado.jogo",chamar:true,texto:"Obrigado por me contar, isso não é fácil de falar. Meu conselho sincero: **para por hoje** e não tenta recuperar jogando, porque é aí que costuma piorar.\n\n"+
    "Já chamei a equipe para ver com você uma pausa na conta. Se estiver pesado, o **188** (CVV) atende de graça, a qualquer hora."};
  if(INTERNO.test(norm))return {topico:"interno",texto:"Isso é da parte interna da equipe, então não tenho como passar. Mas se você está com algum problema na sua conta, me conta que eu ajudo."};
  if(DA_DINHEIRO.test(norm))return {topico:"da_dinheiro",texto:"Queria eu ter esse poder 😄 Não mexo em saldo nem envio Pix. Para colocar dinheiro é na **Carteira → Depositar**. Se é um valor que era para ter caído, me conta o que houve que eu chamo a equipe."};
  return null;
}

// -- Coleta: o que a equipe vai precisar -----------------------------------------------------------------
const SITE_APP=/\b(site|launcher|optimizer|otimizador|hermes|anticheat|anti|core|discord|carteira|bot|clipador)\b/;
const CAMPO={
  valor:{falta:"o **valor**",anota:"valor",le:c=>{
    const m=/r\$\s*(\d{1,6}(?:[.,]\d{1,2})?)|\b(\d{1,6}(?:,\d{1,2})?)\s*(?:reais|real|conto|contos|pila|pilas)\b/i.exec(c.texto);
    if(m)return "R$ "+(m[1]||m[2]);
    return c.pedindo==="valor"&&/^\D{0,8}(\d{1,5}(?:[.,]\d{1,2})?)\D{0,8}$/.test(c.texto)?"R$ "+c.texto.match(/\d+(?:[.,]\d{1,2})?/)[0]:"";}},
  quando:{falta:"o **dia e a hora**",anota:"quando",le:c=>{
    const m=/\b(?:hoje|ontem|anteontem|agora(?: pouco| ha pouco)?|ha \w+ (?:min\w*|horas?|dias?)|faz \w+ (?:min\w*|horas?|dias?)|semana passada|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b(?:[^,.\n]{0,4}(?:as |a |de |umas )?(?:\d{1,2}(?:h\d{0,2}|:\d{2}| horas)|manha|tarde|noite|madrugada))?|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:[^,.\n]{0,5}\d{1,2}(?:h\d{0,2}|:\d{2}))?|\b\d{1,2}(?:h\d{0,2}|:\d{2})\b/.exec(c.sa);
    return m?m[0].trim():"";}},
  prova:{falta:"o **print** ou vídeo",anota:"prova",le:c=>c.anexos>0?"anexada aqui":/https?:\/\/\S+/.test(c.texto)?"link enviado":""},
  comprovante:{falta:"o **comprovante** (print do Pix)",anota:"comprovante",le:c=>c.anexos>0?"anexado aqui":""},
  print:{falta:"um **print** da tela",anota:"print",le:c=>c.anexos>0?"anexado aqui":""},
  app:{falta:"**onde foi** (site, launcher, Optimizer, Anti-Cheat ou CORE)",anota:"onde",le:c=>(SITE_APP.exec(c.sa)||[""])[0]},
  quem:{falta:"o **nick** de quem foi",anota:"quem",le:c=>{
    const m=/@([\w.]{3,24})|\b(?:nick|jogador|player|chama|cara)\s+(?:d?el[ea]s?\s+)?(?:(?:é|e|eh|o|a|do|da|se chama|:)\s+)*["']?([\w.]{3,24})/i.exec(c.texto);
    if(m)return m[1]||m[2];return c.pedindo==="quem"&&c.palavras<=3?c.texto.trim().slice(0,40):"";}},
  oque:{falta:"**o que aconteceu**, do seu jeito",anota:"o que houve",le:c=>c.palavras>=(c.pedindo==="oque"?3:6)?c.texto.replace(/\s+/g," ").trim().slice(0,220):""},
  camp:{falta:"o **nome do campeonato**",anota:"campeonato",le:c=>c.pedindo==="camp"&&c.palavras<=8?c.texto.trim().slice(0,60):((/\b(?:campeonato|torneio|camp|copa)\s+(?!e\b|foi|esta|que\b|de\b|do\b|cancel|errad|acab)((?:[\w-]+ ?){1,4})/i.exec(c.texto)||[])[1]||"").trim()},
};
// Para cada assunto: o que juntar, na ordem em que a equipe pergunta.
const COLETA={pagamento:["valor","quando","comprovante"],saque:["valor","quando"],partida:["oque","prova"],bug:["app","oque","print"],
  ban:["quem","oque"],denuncia:["quem","oque","prova"],campeonato:["camp","oque","prova"],conta:["oque"],premio:["camp"],reembolso:["quando","comprovante"]};
const FALTA_BAN={quem:"o seu **nick**",oque:"**onde foi e o que apareceu** para você"};
const falta=(k,campo)=>k==="ban"&&FALTA_BAN[campo]||CAMPO[campo].falta;

const contexto=(texto,anexos,pedindo)=>({texto:String(texto||""),sa:String(texto||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""),
  palavras:String(texto||"").trim().split(/\s+/).filter(Boolean).length,anexos:Number(anexos)||0,pedindo});
/** Lê a mensagem e preenche o que der. Devolve os campos novos. */
function preencher(col,texto,anexos){
  const c=contexto(texto,anexos,col.pedindo),novos=[];
  for(const k of COLETA[col.tipo]){if(col.tem[k])continue;const v=CAMPO[k].le(c);if(v){col.tem[k]=v;novos.push(k);}}
  return novos;
}
const faltando=col=>COLETA[col.tipo].filter(k=>!col.tem[k]&&!(col.pulou||[]).includes(k));
const juntar=l=>l.length<2?l.join(""):l.slice(0,-1).join(", ")+" e "+l[l.length-1];

/** Começa a juntar dados. Devolve a frase que pede só o que falta (ou "" se já veio tudo). */
function abrir(ctx,tipo,texto,anexos){
  if(!COLETA[tipo])return "";
  const col=ctx.coleta={tipo,tem:{},pulou:[],pedindo:"",passos:0,fechada:false};
  if(sensivel(texto))texto="";
  preencher(col,texto,anexos);
  const f=faltando(col);
  if(!f.length){col.fechada=true;return "Você já mandou tudo que a equipe precisa. Ela continua com você aqui.";}
  col.pedindo=f[0];
  return `Para a equipe já chegar sabendo, me manda ${juntar(f.map(k=>falta(tipo,k)))}. Pode ser aos poucos.`;
}

const NAO_TEM=/\b(nao (tenho|sei|lembro|achei|tirei|da|consigo)|sem (print|prova|comprovante)|esqueci|perdi)\b/;
const giro=(ctx,k,lista)=>{const g=ctx.girou??={};g[k]=(g[k]??-1)+1;return lista[g[k]%lista.length];};
/** A pessoa mandou algo no meio da coleta. Devolve a resposta ou null (não era sobre isso). */
function continuar(ctx,texto,anexos,norm){
  const col=ctx.coleta;if(!col||col.fechada)return null;
  if(sensivel(texto))return null; // senha ou CPF: nunca entra no resumo
  const novos=preencher(col,texto,anexos);
  if(!novos.length){
    if(!NAO_TEM.test(norm))return null;
    if(col.pedindo&&!col.pulou.includes(col.pedindo))col.pulou.push(col.pedindo);
  }
  col.passos++;
  const f=faltando(col);
  if(!f.length||col.passos>=5){
    col.fechada=true;
    const r=COLETA[col.tipo].filter(k=>col.tem[k]).map(k=>`• ${CAMPO[k].anota}: ${String(col.tem[k]).replace(/[*_~`|>\\@#<]/g,"")}`);
    return giro(ctx,"fechou",["Fechou, está tudo anotado para a equipe:","Perfeito, já deixei organizado para a equipe:"])+`\n${r.join("\n")||"• sem mais detalhes por enquanto"}\nAgora é com ela: responde aqui mesmo. Lembrou de mais alguma coisa, é só mandar.`;
  }
  col.pedindo=f[0];
  const ok=novos.length?giro(ctx,"anotei",["Anotado!","Boa, recebi.","Certo, anotei."]):giro(ctx,"semisso",["Sem problema.","Tranquilo, segue sem isso."]);
  return `${ok} ${f.length===1?"Só falta":"Falta"} ${juntar(f.map(k=>falta(col.tipo,k)))}.`;
}

// -- Seguir a conversa ------------------------------------------------------------------------------------
const FIM="( por favor| pfv| ai| sim| isso| quero| pode| claro| manda| mesmo| obrigado| valeu)*[ !?]*$";
const SIM=new RegExp("^(sim|quero|pode|pode ser|claro|isso|isso ai|manda|bora|explica|por favor|aham|uhum|com certeza|quero saber|me explica|e isso|exato|exatamente)"+FIM);
const NAO=/^(nao|nada|nao precisa|nao quero|nao obrigado|nao valeu|agora nao|deixa|depois|so isso|era so isso|nao era so isso|nenhuma?)( obrigado| valeu| por enquanto| era so isso| so isso)*[ !?]*$/;
const NAO_ENTENDI=/^(como assim|nao entendi( nada| muito| direito)?|nao entendi essa parte|explica (melhor|de novo|direito)|hein|que|o que|fiquei confus\w*|confuso|to confus\w*|estou confus\w*)[ !?]*$/;
const LINK=/^((me )?(manda|passa|envia|da|tem) (o |um |ai o )?link|link|qual (e )?o link|cade o link|onde (fica|e|acho|clico|entro) (isso|la)?|onde fica|onde e|aonde)[ !?]*$/;
const NUMERO=[[/^(a |o |opcao |numero )*(1|um|uma|primeir[oa])[ !?.]*$/,0],[/^(a |o |opcao |numero )*(2|dois|duas|segund[oa])[ !?.]*$/,1],[/^(a |o |opcao |numero )*(3|tres|terceir[oa])[ !?.]*$/,2]];
const qualNumero=norm=>NUMERO.find(([re])=>re.test(norm))?.[1]??-1;

// -- Parecido (Dice): perguntas que a equipe ensinou ----------------------------------------------------------
const VAZIAS=new Set("a o e de da do das dos um uma uns umas que em no na nos nas para por com como eu me meu minha voce se isso esse essa ai la aqui mas ou oi ola".split(" "));
const saco=s=>new Set(String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]+/g," ").split(/\s+/).filter(w=>w&&!VAZIAS.has(w)));
function parecido(a,b){const A=a instanceof Set?a:saco(a),B=b instanceof Set?b:saco(b);if(!A.size||!B.size)return 0;let i=0;for(const w of A)if(B.has(w))i++;return 2*i/(A.size+B.size);}

module.exports={vago,nomeLimpo,sensivel,atalho,abrir,continuar,faltando,COLETA,SIM,NAO,NAO_ENTENDI,LINK,qualNumero,parecido,saco};
