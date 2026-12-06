"use strict";
// Auditoria (2026-12-06, lacunas A5): o filtro de links do chat se contornava com vírgula ou ponto
// no fim, barra invertida, pontos de outras escritas (。．｡), caracteres invisíveis e domínios fora
// da lista. Ao mesmo tempo, conversa normal em português NÃO pode ser barrada.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-links-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");
test.after(()=>store.db.close());

const BARRA=/só aceita links/;
const GOLPES=[
  // Contornos do filtro antigo.
  "https://golpe.com,","https://golpe.com.","olha isso https://golpe.com, corre","https://discord.gg\\convite",
  "https://evil。com","https://evil．com","https://evil｡com","https://golpe\u200b.com","golpe\u200b.com",
  "https://gol\u200dpe.xyz/premio","\u202ehttps://golpe.com","golpe\u2066.com\u2069","https:\\\\golpe.com","ＨＴＴＰＳ://ｇｏｌｐｅ.ｃｏｍ",
  // Domínios fora da lista antiga.
  "discord-nitro.gift","steamcommunity.de/x","pix-premio.com.ar","bit.do","login.dev","login.dev/x","ganhe skins em steamcommunity.de/premio agora",
  "resgate em discord-nitro.gift","bit.do/premio","t.me/golpe","wa.me/5511999999999","free-skins.top/resgate","premio.online/resgatar",
  "login.steam.de/entrar","golpe.tk","golpe.ml","golpe.ga","golpe.cf","golpe.gq","golpe.co","golpe.io","golpe.me/x",
  // Com esquema ou www., qualquer final conta.
  "https://golpe.qualquercoisa","http://pix.premio","www.golpe.zz","https://3232235777","https://youtube.com@golpe.xyz",
  "https://youtube.com.golpe.ru","https://yоutube.com/watch","http://golpe.com:8080/x",
  // Os que já eram barrados continuam.
  "ganhe skin em www.golpe.xyz/premio","entra no discord.gg/abc","https://golpe.com/premio",
  // Revisão (2026-12-06): final que também é palavra conta com //, caminho, consulta ou porta.
  "free-nitro.gg?gift=1","//evil.lol","evil.lol/","evil.lol?x","evil.lol#x","evil.lol:8080","evil.lol%2fx","1.2.3.4/login",
  "http://1.2.3.4","192.168.0.1:8080/x","goo.gl/x","discord.gg#abc","evil.lol\\x",
  // Finais que não são palavra contam mesmo sem http:// ou www.
  "evil.fr","evil.pt","evil.ai","evil.club","evil.page","evil.uk","evil.sh","evil.xyz","evil.ru","nitro.gift",
  "steamcommunity.ru","golpe.com.de","golpe.xyz.lol","Golpe.Com",
  // Link liberado não esconde outro: o que vem depois de vírgula ou dentro da consulta é conferido.
  "https://youtube.com/x,golpe.com","https://www.youtube.com/redirect?q=https://golpe.com","tiktok.com/@x,golpe.com",
  "https://twitch.tv/canal golpe.com","@golpe.com/premio","@golpe.lol/x","@free-nitro.gift","contato@golpe.com",
  "golpe.com/certeza","golpe.xyz.com certeza","golpe.com  agora certeza",
  // Revisão (2026-12-06): mais invisíveis no meio do endereço (o filtro só normaliza para conferir).
  "golpe\u034f.com","golpe\u061c.com","golpe\u115f.com","golpe\u1160.com","golpe\u2800.com","golpe\u3164.com","golpe\uffa0.com",
  "golpe\ufe0f.com","golpe\ufe00.com","golpe\udb40\udc41.com","evil.c\ufe0fom","evil.c\u034fom","https://evil.c\u034fom",
  "discord\u2800.gg/abc","https://golpe\udb40\udc7f.xyz/premio"
];
const LINKS_OK=[
  "live: https://twitch.tv/blackhole","https://www.youtube.com/watch?v=abc123","youtu.be/abc123","https://blackholecup.com.br/@nick",
  "https://m.youtube.com/@canal","kick.com/canal","segue lá: https://x.com/perfil,","veja https://twitch.tv/canal.",
  "https://www.instagram.com/blackhole/","tiktok.com/@blackhole","WWW.YOUTUBE.COM/watch?v=1",
  // Revisão (2026-12-06): o caminho de um link liberado e o @ de rede social não são outro link.
  "https://www.tiktok.com/@joao.dev/video/123","https://www.instagram.com/maria.tech/","https://www.youtube.com/@canal.dev",
  "segue lá no insta @joao.dev","https://www.instagram.com/time.gg/","https://www.instagram.com/joao.space/",
  "https://www.instagram.com/bia.cloud/","segue no tiktok: https://www.tiktok.com/@player.de/video/1","meu insta é @jogador.top",
  "meu insta é @pedro.oliveira.de","meu tiktok tiktok.com/@ana.win","tiktok.com/@ana.win/video/1","segue @lucas.bet no insta",
  "@joao_silva.dev","meu insta: @joao.dev.","youtube.com/watch?v=abc&t=1 e twitch.tv/canal"
];
// Frases comuns de chat (sem espaço depois do ponto, números, placar, gírias) que não podem ser barradas.
const CONVERSA=[
  "ok.vamos","fim.depois","kkk.mano","vlw.mano","partida 2.5","R$ 10,50","3x1.gg?","gg wp","boa.gg","ganhamos.gg",
  "ok.me chama no privado","fim.de semana tem campeonato","fim.do jogo foi tenso","eu.to indo","to online agora",
  "entra na live hoje","valeu.top demais","ficou top","bora.jogar","sim.pode ser","rank.diamante","3x0 foi fácil",
  "vamo.que vamo","beleza.até mais","kkkkk.boa","nao.sei","joguei 3.5 horas","kd 1.25 na última","mira.top",
  "1.5k de dano","versão 2.0.1","amanhã.de tarde","gl hf","boa.gl","ok.co-op hoje?","pix de R$ 5,00 cai na hora?",
  "o placar ficou 13.11","às 20.30 começa","cs.go ainda?","tá.online?","vou.pro lobby","sala.vip",
  "manda o arquivo.zip da config","gravei no video.mov","https: é mais seguro","usa http e https",
  // Revisão (2026-12-06): frases barradas por engano (ponto sem espaço antes de "De", "Do", "Me"...).
  "Obrigado.De nada","Perdemos.De novo","Eliminado.Do nada","Treinando.Do jeito certo","Bem-vindo.De volta","co-op.De novo",
  "Dr.Mira.De novo","kkkkkkkk.de verdade","Kkkkkkkkk.lol","tá bom.me chama depois","ok.me avisa","jogo.top demais",
  "minha internet.Live caiu","Terminei o campeonato.To cansado demais","jogo.tá travando.Me ajuda","Bem-vindos.Me chama",
  "Valeu.Vc é bom","Cheguei.Eu.To pronto","Perdi.Se liga","Fui.No lobby","Joguei.Na ranked","Ganhamos.Ae","Boa.Rs",
  "Oi.Td bem?","Valeu.Mt obrigado","Olha.Vi isso","Treino.Ao vivo","3x1.gg?!","Partida.Top?!","jogo.top?","Sim.Ok.Com certeza"
];

// Frases dos testes da revisão (arquivos phrases.txt, phrases2.txt, phrases3.txt e frases.js), menos as 4
// que têm link de fora da lista de verdade (essas estão em LINKS_DE_FORA).
const FRASES_REVISAO=[
  "bora jogar uma ranked agora?","alguém tá online pra fechar o squad?","perdi feio na última partida kkkkk",
  "gg wp galera, jogaram muito","amanhã às 20h tem treino, não esquece","quem vai no campeonato de sábado?",
  "me chama no privado depois","to sem mic hoje, vou só ouvir","valeu pela ajuda mano","Fui eliminado.De novo",
  "Terminei o campeonato.To cansado demais","Ganhei a partida.To feliz","Kkkkkkkkk.lol","kkkkkkkk.de verdade",
  "esperando.De boa","jogadores.Do jeito que tá não dá","o servidor caiu.De novo isso","Bom dia pessoal.Bora treinar",
  "Obrigado a todos.Me chamem pra próxima","Acabei de chegar.Do trabalho direto pro jogo","Cansado.Amanhã eu jogo",
  "Perdemos por 13.11 ontem","o placar foi 3.1 pra gente","o preço é R$ 10,00 ou 1.000 moedas",
  "versão 1.0.8 saiu hoje","patch 9.24 mudou o mapa","fica de olho no meu canal: twitch.tv/meucanal",
  "olha esse vídeo https://youtu.be/abc123","https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "https://www.tiktok.com/@joao.dev/video/123","https://www.instagram.com/maria.tech/",
  "https://www.instagram.com/time.gg/","segue lá no insta @joao.dev","meu insta é @jogador.top",
  "meu insta é @pedro.oliveira.de","obs.: chego às 21h","p.s. traz o fone","Sério...com certeza vou","ok.com certeza",
  "vamos.Com certeza a gente ganha","1x0.gg","a.k.a. o melhor sniper","e.g. usar smoke no B",
  "S.O.S. preciso de ajuda","blz.Te vejo lá","tmj.To indo","Partiu!Bora","http é o protocolo","a https: é segura",
  "ganhei 2 partidas.Do 1 ao 10 dou nota 9","Valeu,fera.Me add aí","jogo.tá travando.Me ajuda",
  "estou muito cansado.Vou dormir","cheguei.Já entro","Desculpa a demora.Me atrasei",
  "que jogo bom.Pro próximo vou melhor","o Pro player.Live hoje","3.pro","vou de AWP.Pro mid",
  "minha internet.Live caiu","amanhã.Live às 20h","assisti a live do fulano.Live boa demais",
  "nossa estratégia.Top demais","Partida.Top","jogada.top","Bem-vindo.De volta","Bem-vindos.Me chama",
  "Perdemos.De novo","Ganhamos.De virada","Eliminado.Do nada","Caiu a conexão.De novo","Atualizando.Demora",
  "Carregando.De novo travou","Treinando.Do jeito certo","Morri pro sniper.De novo","Obrigadão.De coração",
  "Parabéns time.De verdade","Obrigado.De nada","Beleza.Do lado de lá","kkkkkkkkkk.lol","kkkkkkkkkkkk.De verdade",
  "HAHAHAHAHA.De boa","Rapaziada.Bora","Rapaziada.Do lobby","Campeonato.De sábado","Inscrição.De graça?",
  "Inscricoes.Do campeonato","Jogadores.De Free Fire","Estrategia.De rush","Sensibilidade.Do mouse",
  "Configuração.Do jogo","Configuracao.Do jogo","treinamento.Do time","Bem-vindo.Do lado de cá","co-op.De novo",
  "Fortnite.Do zero","segue no tiktok: https://www.tiktok.com/@player.de/video/1",
  "https://www.youtube.com/@canal.dev","https://www.instagram.com/joao.space/","https://www.instagram.com/bia.cloud/",
  "meu tiktok tiktok.com/@ana.win","segue @lucas.bet no insta","R.I.P. minha rank","Q.G. da guilda",
  "Sr.Silva joga muito","Dr.Mira.De novo","Boa noite, galera! Quem joga hoje?","Tô chegando em 5 min, segura aí.",
  "Alguém tem dica de sensibilidade pro Valorant?","Ganhamos de 13 a 7, foi lindo demais.",
  "Vou ali comer e já volto.","Que horas começa o campeonato? 19h ou 20h?","Fechou, amanhã às 21:30 no Discord.",
  "Mano, a call tá cortando muito.","Desculpa, caí da partida. Minha net é ruim.",
  "Vocês viram a live ontem? Muito boa.","Parabéns pelo título, mereceram!","Bora treinar mira no mapa de treino.",
  "Preciso de mais um pro squad, alguém?","A inscrição custa R$ 5,00 por jogador?","Meu ID no Free Fire é 123456789.",
  "Obrigado pelo convite pra guilda!","Não consigo entrar, aparece erro 403.","Sobe pro lobby que eu te chamo.",
  "Eu jogo de suporte, mas faço entry também.","kkkkkkk que jogada foi essa","Valeu demais, tmj!",
  "O fps caiu pra 60 depois da atualização.","Uso 800 dpi e 0.35 de sensibilidade.",
  "Final às 22h, não atrasem por favor.","Fui MVP na última, 25 kills.","Hoje não dá, amanhã eu jogo com vocês.",
  "Partiu ranked? Faltam 2.","Cadê o líder da guilda?","Quem ganhou o 1º lugar?","Estou no Ouro 3, quase subindo.",
  "Esse patch deixou a AK muito forte.","Pô, perdemos no detalhe. Próxima a gente pega.","bora jogar mais tarde?",
  "to chegando em 5 min","alguém pra completar o squad?","partiu ranqueada","gg, jogou muito",
  "valeu pela call de ontem","vou comprar a skin nova amanhã","qual a senha da sala?","tá bom.me chama depois",
  "ok.me avisa","boa noite galera","perdi minha conexão, foi mal","ele é muito bom no sniper",
  "a puta que pariu, que jogada","que porra é essa kkk","ganhamos a 3ª queda!","amanhã 20h tem treino",
  "meu ping tá 200","assiste meu canal twitch.tv/fulano","o computador travou","computação gráfica é top",
  "vamos de sniper","jogo.top demais","manda o print","tô no mapa novo, bem legal","isso foi épico","fiz 12 kills!",
  "o mongolão do meu irmão","eu sou de São Paulo","vou pro Rio.no fim de semana","esse cara é retardado",
  "nosso time.vai vencer","já paguei a inscrição via pix","acabou a luz aqui"
];
const LINKS_DE_FORA=["cuidado com site falso tipo free-skins.com","nunca clique em bit.ly","link do grupo: chat.whatsapp.com/abc",
  "entra no discord.gg/xyz"];

test("golpes e contornos são barrados",()=>{
  for(const text of GOLPES)assert.throws(()=>social.checkLinks(text),BARRA,JSON.stringify(text));
});
test("links dos sites liberados continuam passando",()=>{
  for(const text of LINKS_OK)assert.doesNotThrow(()=>social.checkLinks(text),JSON.stringify(text));
});
test("conversa normal em português não é barrada",()=>{
  assert.ok(CONVERSA.length>=30);
  for(const text of CONVERSA)assert.doesNotThrow(()=>social.checkLinks(text),JSON.stringify(text));
});
test("frases da revisão: nenhuma frase normal é barrada; link de fora da lista continua barrado",()=>{
  assert.ok(FRASES_REVISAO.length>=170);
  const barradas=FRASES_REVISAO.filter(text=>{try{social.checkLinks(text);return false;}catch{return true;}});
  assert.deepEqual(barradas,[]);
  for(const text of LINKS_DE_FORA)assert.throws(()=>social.checkLinks(text),BARRA,JSON.stringify(text));
});
test("texto longo feito para travar o filtro termina rápido",()=>{
  const textos=["a.".repeat(250),"a-".repeat(250)+".com","@a.".repeat(160),"https://".repeat(60),"a.b/".repeat(120),"1.".repeat(250)];
  for(const text of textos){
    const t0=process.hrtime.bigint();
    try{social.checkLinks(text);}catch{}
    assert.ok(Number(process.hrtime.bigint()-t0)/1e6<100,"demorou: "+text.slice(0,20));
  }
});
test("pelo envio do chat: o contorno é barrado e a mensagem normal passa",()=>{
  const ids=["8700000000000000001","8700000000000000002"];
  for(const id of ids)community.syncDiscordProfile({id,username:"lk"+id.slice(-1),global_name:"Links "+id.slice(-1)});
  social.requestFriend(ids[0],null,ids[1]);social.answerFriend(ids[1],null,ids[0],true);
  const T0=Date.UTC(2027,0,10,12,0,0);
  assert.throws(()=>social.send(ids[0],null,ids[1],"pega o premio em https://evil。com",T0),BARRA);
  assert.throws(()=>social.send(ids[0],null,ids[1],"https://golpe.com,",T0+1000),BARRA);
  assert.equal(typeof social.send(ids[0],null,ids[1],"3x1.gg? ok.vamos",T0+2000).id,"number");
  // Emoji composto passa e é gravado inteiro (o filtro tira os invisíveis só para conferir).
  const emoji="boa \u2764\ufe0f\u200d\ud83d\udd25 \ud83c\udff3\ufe0f\u200d\ud83c\udf08 \ud83c\udff4\udb40\udc67\udb40\udc62\udb40\udc65\udb40\udc6e\udb40\udc67\udb40\udc7f";
  const sent=social.send(ids[0],null,ids[1],emoji,T0+3000);
  assert.equal(store.row("SELECT body FROM chat_messages WHERE id=?",sent.id).body,emoji);
});
