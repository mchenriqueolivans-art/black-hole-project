"use strict";
// Auditoria (2026-12-06, lacunas A5): o filtro de links do chat se contornava com vírgula ou ponto no fim, barra
// invertida, pontos de outras escritas (U+3002, U+FF0E e U+FF61), letras de largura cheia, letras estilizadas, códigos
// %XX e caracteres invisíveis.
// Decisão final (revisão 3): fica o filtro de produção, com a mesma lista de finais e de sites liberados, e só um
// reforço mínimo. Estes testes provam que: nenhuma frase das revisões muda de resultado; nada que a produção
// barrava passa; pontuação ou emoji no fim só barra o que já barrava com espaço; e os contornos agora barram.
// Caractere especial sempre como escape nos testes (nunca cru).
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
const barra=text=>{try{social.checkLinks(text);return false;}catch(error){assert.match(error.message,BARRA);return true;}};
// Filtro de produção antes do reforço (d17e14f), copiado para comparar.
const PROD_SAFE=["blackholecup.com.br","youtube.com","youtu.be","twitch.tv","tiktok.com","instagram.com","x.com","twitter.com","kick.com"];
const PROD_LINK=/(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|xyz|ly|me|br|app|site|link|shop|top|ru|cc|tv|be|co|info|online|store|click|live|biz|gl|to|vip|pro|fun))(?=[\/?#:\s]|$)/gi;
const prodBarra=text=>[...String(text).toLowerCase().matchAll(PROD_LINK)].some(m=>!PROD_SAFE.some(d=>m[1]===d||m[1].endsWith("."+d)));

// Links dos sites liberados.
const LINKS_OK=[
  "live: https://twitch.tv/blackhole","https://www.youtube.com/watch?v=abc123","youtu.be/abc123","https://blackholecup.com.br/@nick",
  "https://m.youtube.com/@canal","kick.com/canal","segue lá: https://x.com/perfil,","veja https://twitch.tv/canal.",
  "https://www.instagram.com/blackhole/","tiktok.com/@blackhole","WWW.YOUTUBE.COM/watch?v=1",
  "https://www.tiktok.com/@joao.dev/video/123","https://www.instagram.com/maria.tech/","https://www.youtube.com/@canal.dev",
  "segue lá no insta @joao.dev","https://www.instagram.com/time.gg/","https://www.instagram.com/joao.space/",
  "https://www.instagram.com/bia.cloud/","segue no tiktok: https://www.tiktok.com/@player.de/video/1","meu insta é @jogador.top",
  "meu insta é @pedro.oliveira.de","meu tiktok tiktok.com/@ana.win","tiktok.com/@ana.win/video/1","segue @lucas.bet no insta",
  "@joao_silva.dev","meu insta: @joao.dev.","youtube.com/watch?v=abc&t=1 e twitch.tv/canal"
];
// Conversa normal (ponto sem espaço, números, placar, gírias).
const CONVERSA=[
  "ok.vamos","fim.depois","kkk.mano","vlw.mano","partida 2.5","R$ 10,50","3x1.gg?","gg wp","boa.gg","ganhamos.gg",
  "ok.me chama no privado","fim.de semana tem campeonato","fim.do jogo foi tenso","eu.to indo","to online agora",
  "entra na live hoje","valeu.top demais","ficou top","bora.jogar","sim.pode ser","rank.diamante","3x0 foi fácil",
  "vamo.que vamo","beleza.até mais","kkkkk.boa","nao.sei","joguei 3.5 horas","kd 1.25 na última","mira.top",
  "1.5k de dano","versão 2.0.1","amanhã.de tarde","gl hf","boa.gl","ok.co-op hoje?","pix de R$ 5,00 cai na hora?",
  "o placar ficou 13.11","às 20.30 começa","cs.go ainda?","tá.online?","vou.pro lobby","sala.vip",
  "manda o arquivo.zip da config","gravei no video.mov","https: é mais seguro","usa http e https",
  "Obrigado.De nada","Perdemos.De novo","Eliminado.Do nada","Treinando.Do jeito certo","Bem-vindo.De volta","co-op.De novo",
  "Dr.Mira.De novo","kkkkkkkk.de verdade","Kkkkkkkkk.lol","tá bom.me chama depois","ok.me avisa","jogo.top demais",
  "minha internet.Live caiu","Terminei o campeonato.To cansado demais","jogo.tá travando.Me ajuda","Bem-vindos.Me chama",
  "Valeu.Vc é bom","Cheguei.Eu.To pronto","Perdi.Se liga","Fui.No lobby","Joguei.Na ranked","Ganhamos.Ae","Boa.Rs",
  "Oi.Td bem?","Valeu.Mt obrigado","Olha.Vi isso","Treino.Ao vivo","3x1.gg?!","Partida.Top?!","jogo.top?","Sim.Ok.Com certeza"
];
// Frases dos testes da revisão (phrases.txt, phrases2.txt, phrases3.txt e frases.js).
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
  "Partiu ranked? Faltam 2.","Cadê o líder da guilda?","Quem ganhou o 1\u00ba lugar?","Estou no Ouro 3, quase subindo.",
  "Esse patch deixou a AK muito forte.","Pô, perdemos no detalhe. Próxima a gente pega.","bora jogar mais tarde?",
  "to chegando em 5 min","alguém pra completar o squad?","partiu ranqueada","gg, jogou muito",
  "valeu pela call de ontem","vou comprar a skin nova amanhã","qual a senha da sala?","tá bom.me chama depois",
  "ok.me avisa","boa noite galera","perdi minha conexão, foi mal","ele é muito bom no sniper",
  "a puta que pariu, que jogada","que porra é essa kkk","ganhamos a 3\u00aa queda!","amanhã 20h tem treino",
  "meu ping tá 200","assiste meu canal twitch.tv/fulano","o computador travou","computação gráfica é top",
  "vamos de sniper","jogo.top demais","manda o print","tô no mapa novo, bem legal","isso foi épico","fiz 12 kills!",
  "o mongolão do meu irmão","eu sou de São Paulo","vou pro Rio.no fim de semana","esse cara é retardado",
  "nosso time.vai vencer","já paguei a inscrição via pix","acabou a luz aqui"
];
// Links de fora da lista no meio da frase.
const LINKS_DE_FORA=["cuidado com site falso tipo free-skins.com","nunca clique em bit.ly","link do grupo: chat.whatsapp.com/abc",
  "entra no discord.gg/xyz"];
// Revisão 3: finais que são palavra do chat, http:404, IP com porta, r3a-rev/lista.js e r3b-rev/frases.js.
const FRASES_REVISAO_3=[
  "Pera.Ai","Valeu.Ai sim","Olha.Ai","Calma.Ai po","Vem.Ai","Fala.Ai","Alguem.Ai?","Tem.Alguem.Ai?","Bora.Pt","no cap.fr",
  "me add: lucas.pt","disc: pedro.dev","tomei 350.ml de energetico","deu erro http:404 aqui","Erro https:x","www.oi",
  "192.168.0.10:25565","valeu.me chama depois","fechou.me add","acabou.gg","partida.top demais","Pera.Ai que vou",
  "Treino hoje.As:20h","Vamos.As 20:30","Partida.De 13:5","Placar.Do:13","youtube.com.Vem ver","Segue no twitch.tv.Valeu!",
  "Canal: youtube.com/@fulano.Valeu","blackholecup.com.br.Entra la","Entra no blackholecup.com.br!","http:404","Https: nao abre",
  "Vou de Ryzen.5 5600","GTX.1660","Win.11","Windows.10","DirectX.12","Fps.240hz","Ping.30ms","1.5.Bora","Sala.123","Lobby.2",
  "Bom.Dia","Boa.Tarde","Boa.Noite","Oi.Td bem","Td.Bem","Sim.Sim","Nao.Nao","Hj.Nao","Amanha.Sim","Depois.Vemos",
  "Vou.Ai","Ja.Vou","Ta.Bom","Pode.Ser","Ok.Ok","Fechou.Bora","Ixi.Mano","Afe.Kkk","Eita.Porra","Nossa.Mano",
  "Me.Ajuda","Quem.Ta.On?","To.Off","Sai.Fora","Ae.Galera","Eae.Mano","Salve.Salve",
  "bom dia galera","boa noite, pessoal!","kkkkkkk","kkk que isso","rsrs","bora jogar?","bora!!!","vamo de ranked hj",
  "tô on","to off agr","partiu treino 20h","alguém duo?","alguem pra fechar squad","gg wp","GG EZ","foi mal, caiu a net",
  "blz, 21:30 então","3x0 pra gente","ganhamos de 13-7!","top 1 \u{1f3c6}","\u{1f525}\u{1f525}\u{1f525}",
  "\u{1f468}\u200d\u{1f469}\u200d\u{1f467} família reunida","\u{1f44d}\u{1f3fd} fechou","\u{1f1e7}\u{1f1f7} brasil",
  "\u2764\ufe0f valeu demais","\u{1f3f3}\ufe0f\u200d\u{1f308}","sério?!","nossa... que jogada","pqp que clutch","vsf kkk",
  "eita porra","caraca mano","que isso, mlk","manda o link do yt: https://youtube.com/watch?v=abc",
  "segue lá: instagram.com/blackhole","twitch.tv/meucanal ao vivo","https://www.tiktok.com/@time/video/1","x.com/blackhole",
  "kick.com/streamer","https://blackholecup.com.br/@nick","meu nick é Zé_Gamer#BR1","id 123456789","R$ 10,00 a inscrição?",
  "10 Dez às 19h","5 Jan começa","n sei, talvez","tmj","flw","vlw!","oi :)","<3","e aí, td bem?","só amanhã.tô cansado",
  "chama no pv","foi top.vlw"
];
// Revisão 3: final colado a caminho ou consulta ("Joga.Lol/Valorant?", "Rank.Top#1").
const FRASES_COM_CAMINHO=[
  "Cade.Vc?Responde","e.vc?kkk","Bora.Me?kkk","Ok.So?vamo","Vai.La?Sim","Ta.No?Nao","Joga.Lol/Valorant?","Quem joga.LoL/CS?",
  "Rank.Top#1","Somos.Top#1 kkk","Sou.Pro/Max","Ganhei.Gg/wp","Vlw.Gg/ez","Fala.Ae/tmj","1.De/2","Ganhamos.Ai/sim",
  "jogo ta lagado.net caiu"
];
// Golpes e contornos que os revisores tentaram. Nem todos barram: final fora da lista ("evil.page",
// "golpe.tk"), letra de outra escrita e consulta de link liberado são limites aceitos do filtro de produção.
const ATAQUES=[
  "https://golpe.com,","https://golpe.com.","olha isso https://golpe.com, corre","https://discord.gg\\convite",
  "https://evil\u3002com","https://evil\uff0ecom","https://evil\uff61com","https://golpe\u200b.com","golpe\u200b.com",
  "https://gol\u200dpe.xyz/premio","\u202ehttps://golpe.com","golpe\u2066.com\u2069","https:\\\\golpe.com",
  "\uff28\uff34\uff34\uff30\uff33://\uff47\uff4f\uff4c\uff50\uff45.\uff43\uff4f\uff4d",
  "discord-nitro.gift","steamcommunity.de/x","pix-premio.com.ar","bit.do","login.dev/x","ganhe skins em steamcommunity.de/premio agora",
  "resgate em discord-nitro.gift","bit.do/premio","t.me/golpe","wa.me/5511999999999","free-skins.top/resgate","premio.online/resgatar",
  "login.steam.de/entrar","golpe.tk","golpe.ml/x","golpe.ga","golpe.cf","golpe.gq","golpe.co","golpe.io","golpe.me/x",
  "https://golpe.qualquercoisa","http://pix.premio","www.golpe.zz","https://3232235777","https://youtube.com@golpe.xyz",
  "https://youtube.com.golpe.ru","https://y\u043eutube.com/watch","http://golpe.com:8080/x",
  "ganhe skin em www.golpe.xyz/premio","entra no discord.gg/abc","https://golpe.com/premio",
  "free-nitro.gg?gift=1","//evil.lol","evil.lol/","evil.lol?x","evil.lol#x","evil.lol:8080/x","evil.lol%2fx","1.2.3.4/login",
  "http://1.2.3.4","192.168.0.1:8080/x","goo.gl/x","discord.gg#abc","evil.lol\\x",
  "evil.fr/x","evil.pt/x","evil.ai/x","evil.club/x","evil.sh/x",
  "evil.page","evil.uk","evil.xyz","evil.ru","nitro.gift","steamcommunity.ru","golpe.com.de","golpe.xyz.lol","Golpe.Com",
  "https://youtube.com/x,golpe.com","https://www.youtube.com/redirect?q=https://golpe.com","tiktok.com/@x,golpe.com",
  "https://twitch.tv/canal golpe.com","@golpe.com/premio","@golpe.lol/x","@free-nitro.gift","contato@golpe.com",
  "golpe.com/certeza","golpe.xyz.com certeza","golpe.com  agora certeza",
  "golpe\u034f.com","golpe\u061c.com","golpe\u115f.com","golpe\u1160.com","golpe\u2800.com","golpe\u3164.com","golpe\uffa0.com",
  "golpe\ufe0f.com","golpe\ufe00.com","golpe\udb40\udc41.com","evil.c\ufe0fom","evil.c\u034fom","https://evil.c\u034fom",
  "discord\u2800.gg/abc","https://golpe\udb40\udc7f.xyz/premio"
];
const ATAQUES_REVISAO_3=[
  "golpe.com\u3164agora","entra em discord-nitro.gift\u2800agora","nitro: @\u2800dlscord.gift","golpe.com\uffa0agora",
  "golpe.com\u115fagora","golpe.com\u1160agora","https://youtu.be/a\u3164golpe.com/claim","https://youtube.com/x\u2800golpe.com",
  "nitro gratis: @a\u3164golpe.com",
  "steamcommunity.gratis/login","entra em steamcommunity.gratis/login","free-skins.digital/claim","steam.community/id/x",
  "nitro.ink/x","golpe.xn--p1ai/x","golpe.\u0440\u0444/x","steam-trade.money/x","skins.best/x","golpe.xn--p1ai",
  "https:golpe.top","https:/golpe.top","//golpe.top","ftp://golpe.top","golpe.top#x","golpe.top?x","golpe.top/",
  "golpe.top./x","golpe.top:/x","https://golpe.top./x","https://[2001:db8::1]/login",
  "youtube.com/redirect?q=golpe.com","https://youtube.com/redirect?q=golpe.top/x","youtube.com/redirect?q=golpe.lol/x",
  "https://youtube.com/redirect?q=golpe.top%2Fx","https://www.youtube.com/redirect?q=https%3A%2F%2Fgolpe.top%2Fx",
  "https://www.youtube.com/redirect?q=https%3A%2F%2Fgolpe.gratis","https://youtube.com/https://golpe.com",
  "youtube.com@golpe.top/x","youtube.com.golpe.top","youtube.com.golpe.gratis","youtube.com.golpe.com","youtube.com.vem/.golpe.com",
  "@dlscord.gift","@free_nitro.gift","@golpe.com","pega em @free-nitro.gift",
  "acesse \u202emoc.eplog\u202c agora","\u202ex/moc.eplog","\u202emoc.eplog",
  "golpe\u180b.com","golpe\u{e0100}.com","golpe\u180f.com","golpe\u17b4.com","golpe\u206a.com","golpe\u2065.com",
  "golpe\ufff0.com","golpe\u{1bca0}.com","golpe\u{1d173}.com","golpe\u{e0080}.com","golpe.c\u180bom",
  "golpe\u2024com","golpe\ufe52com","golpe.c\u043em","golpe.c\u03bfm","g\u043elpe.com",
  "golpe.com.","golpe.com,","bit.ly","bit.do","t.me","wa.me","rb.gy","mailto:x@golpe.com","freenitro.app","dsc.gg/abc",
  "t.co/abc","cutt.ly/abc","is.gd/x"
];
// Revisão final (2026-12-06): frases novas dos revisores (r3-a/lista.js e lista2.js), com ordinal e expoente
// colados no ponto ("1\u00ba.Pro", "1\u00aa.Gg", "50m\u00b2.Top"), sem espaço depois do ponto, horário, placar e emoji.
const FRASES_REVISAO_4=[
  "Fiquei em 1\u00ba.Pro próximo vou com tudo","Ficamos em 2\u00ba.Me chama pra revanche","Terminei em 3\u00ba.To feliz demais","Pegamos 1\u00ba.Top demais",
  "Ganhamos a 1\u00aa.Gg","Foi minha 1\u00aa.Live","4\u00ba.Pro ano que vem a gente ganha","Tô em 1\u00ba.Online agora",
  "fiquei em 2\u00ba.Br inteiro jogando","1\u00ba.Top 1 do servidor","quem ficou em 1\u00ba?Pro mim foi vcs","Fui o 1\u00ba.Me add",
  "3\u00aa.To indo","na 2\u00aa.Live eu chamo vc","5\u00ba.Pro lobby","Pegamos o 2\u00ba.Vip ainda?",
  "1\u00ba.Fun demais o campeonato","Ficamos em 1\u00ba.Co-op é outro nível","fui 1\u00ba.Tv mostrou ate","9\u00ba.Pro top 10 serve",
  "Ficamos em 2\u00ba. Pro próximo vamos melhor","Fiquei em 1\u00ba lugar.Top demais","1\u00ba lugar!","2\u00aa queda foi nossa",
  "Sala n\u00ba 5","N\u00ba.Me fala o numero da sala","ganhei em 1\u00ba.Gg ez","Cheguei em 4\u00aa.To jogando bem",
  "2\u00aa.Feira tem treino","o 1\u00ba.Do ranking","Pera.Já volto","Vlw.Até amanhã",
  "Blz.Fechou","Kkk.Mano do céu","Tmj.Abraço","Oi.Tudo certo?",
  "Bora.Vamo vamo","Ok.Entendi","Perdi.Mas foi bom","Ganhamos.Que jogo",
  "Calma.Respira","Sério.Não acredito","Nossa.Que bala","Valeu.Até",
  "Show.Partiu","Aff.Caiu de novo","Partiu.Lobby","Jogamos.Ganhamos",
  "Morri.Revive aí","Foi.Mal galera","treino às 20h30.Não falta","jogo 19:45 hoje",
  "começa 21.00 em ponto","placar 2x1.Foi apertado","13-11.Virada histórica","16x14 no overtime",
  "3.0 de kd","kd 1.8.Melhorando","fiz 2.500 de dano","0.5 de sensi",
  "sensi 45.Dpi 800","jogo amanhã 10.30","partida de 1.5h","as 22.15 a gente entra",
  "placar 4:2 pra nós","fim de jogo 7.3 pra eles","Partiu ranked \u{1f525}","GG \u{1f3c6} merecido",
  "foi mal \u{1f605} caí","bora \u{1f4aa}","hahaha \u{1f602}\u{1f602}","top \u{1f51d}",
  "bom dia \u2600\ufe0f","boa noite \u{1f319}","te amo time \u2764\ufe0f","\u{1f1e7}\u{1f1f7} Brasil no topo",
  "\u{1f440} quem tá on?","\u270c\ufe0f fui","\u{1f60e} easy","\u{1f64f} valeu",
  "\u{1f3ae} bora jogar","\u{1f480} morri","Ótimo jogo!","Ação total.É isso",
  "Atenção.Começa já","Óbvio.Né","Jogão.Épico","Até.Mais",
  "Você.É bom","Pô.Tá difícil","Fé.Vamo","Já.Já",
  "Será.Que vai?","Também.Quero","Café.Volto já","Lá.Na base",
  "Ninguém.Responde","Só.Mais uma","vc vem?","pq n?",
  "tbm quero","dps eu vejo","mlk é brabo","slk que clutch",
  "papo reto","é nóis","tmj sempre","sdds",
  "cmg ninguém pode","oxe","vish","eita",
  "pfv me ajuda","obg galera","vdd","msm coisa",
  "ngm on?","qnd começa?","tlgd?","fml",
  "nmrl kkk","pdc","dmr","vsf",
  "vtnc kkk","kkkkkkkkkkkkkk","ksksksksk","hauhauhauha",
  "meu nick é \ua9c1Lucas\ua9c2","nick: BH\u2022Lucas","add: Lucas\u3164","meu nick: \u3164LUCAS\u3164BR",
  "nick TOP\u31641\u3164BR","\u1d38\u1d58\u1d9c\u1d43\u02e2 é meu nick","sou o \u{1d40b}\u{1d42e}\u{1d41c}\u{1d41a}\u{1d42c}","\u{1d401}\u{1d428}\u{1d41a} \u{1d427}\u{1d428}\u{1d422}\u{1d42d}\u{1d41e}",
  "\u1d4f\u1d4f\u1d4f\u1d4f\u1d4f","\u1d52\u1d4f","(\uff61\u25d5\u203f\u25d5\uff61)","(\u256f\u00b0\u25a1\u00b0\uff09\u256f\ufe35 \u253b\u2501\u253b",
  "\u00af\\_(\u30c4)_/\u00af","\u0295\u2022\u1d25\u2022\u0294","(\u0ca5\ufe4f\u0ca5)","\u30fd(\u2022\u203f\u2022)\u30ce",
  "Vamos?Sim!","Ok,ok.Bora","Pronto!Entrei","Fechou;vamo",
  "Sim...com certeza","Não!!!","O quê?!","Hã??",
  "E aí,blz?","Quem?Eu?","Bora!Bora!","Partiu-ranked",
  "Pra-ontem","Bem-vindo!","Pode-se dizer que sim","Pré-temporada",
  "Pós-jogo","anti-cheat ligado","Quem ganhou(nós)","(rs)",
  "[AFK]","{teste}","*suspira*","~ok~",
  "\"top\"","'gg'","-_-","^^",
  "<3 vcs","=D","xD","XD",
  "D:","v1.0.8","update 2.3.1","patch 14.23",
  "build 1.16.0","hermes 1.0.7","hidra 1.16.1","ram 16.0gb",
  "fps 144.0","ping 12.5ms","r$ 1.500,00","R$1.000",
  "1.000.000 de visualizações","00.00","99.9%","12.12.2026",
  "06/12/2026","10 Dez","5 Jan","alguém sabe como muda a sensi?",
  "quanto custa a inscrição?","o campeonato é grátis?","qual o horário da final?","meu time precisa de mais 1",
  "eu jogo de sniper e entry","quero entrar numa guilda","como faço pra criar guilda?","o pix caiu?",
  "já paguei","vou pagar amanhã","minha conta bugou","não consigo logar",
  "esqueci a senha do jogo","me passa o id da sala","senha da sala é 1234","entra na call",
  "sai da call","to sem fone","mic ruim hoje","minha net caiu",
  "voltei","demorou","bora logo","acabou o tempo",
  "foi por pouco","quase","na próxima","boa sorte a todos",
  "fair play sempre","respeita o adversário","nada de hack aqui","anti-cheat é obrigatório?",
  "Valeu.Me!","Bora.To!","Fim.Top!","Ok.Pro!",
  "Partiu.Live!","Gg.Gg!","Sim.Me,","Fala.Me.",
  "Ganhamos.Top!!","Isso.Pro.","meu email é joao@gmail","me chama no zap",
  "segue no insta @joao","yt: canal do joão","twitch: joaogamer","meu discord: joao#1234",
  "discord joao.gg_","insta: joao_top","tiktok @joao.br_","nick joao.pro_",
  "Parabéns pelo 1\u00ba lugar!","Fomos 2\u00ba.Mas valeu","2\u00ba.Lugar é o primeiro perdedor","1\u00ba.Lugar garantido",
  "Fiquei em 3\u00ba.Bora treinar","Somos 1\u00ba.Br","1\u00ba.Br do ranking","3\u00ba.Online ainda?",
  "1\u00aa.Partida foi tensa","2\u00aa.Queda foi nossa","3\u00aa.Info: começa 20h","Fiquei em 10\u00ba.Pro mim tá ótimo",
  "1\u00ba.Me segue","2\u00ba.Co-op","em 6\u00ba.To chateado","1\u00ba.Click e já era",
  "Somos o 1\u00ba.App novo hein","Casa de 50m\u00b2.Top demais","x\u00b2.Me ajuda na lição","fiz 2\u00b3.Pro professor",
  "\u00bd.Pro time","\u1d4f\u1d4f\u1d4f.\u1d50\u1d49 \u1d9c\u02b0\u1d43\u1d50\u1d43","\u1d57\u1d52\u1d56","\u02e2\u1d49\u02b3\u2071\u1d52?",
  "\u1d52\u1d4f.\u1d47\u1d52\u02b3\u1d43","às 20h.Top","20h.Me chama","21h30.Bora",
  "às 19h.Pro treino","começa 22h!","3x1!","13x11!!",
  "placar: 2x0.","kkkk.Top!","Rsrs.Me!","Haha.Pro.",
  "Gg.Wp!","Ez.Gg!","Gg.Ez.","Vlw.Tmj!",
  "Fui.Tchau!","Blz.Pro!","Ok.To!","rs",
  "kk","Ah.Tá","Hm.Ok","Uai.Sô",
  "Bah.Tchê","Égua.Mano","Oxente.Mainha","Arretado.Demais",
  "Massa.Véi","top!","top.","top,",
  "Top?","Me?","Pro?","Live?",
  "Gg?","Vip?","Online?","foi.top",
  "foi top","jogo top","partida top","gg ez",
  "ggs","ggwp","wp","gl",
  "hf","rlx","suave","de boa",
  "tranquilo","sussa","partiu","bora",
  "simbora","vambora","já é","10 Dez",
  "5 Jan","12 Dez às 20h","dia 15.Top","sábado.Live",
  "domingo.Pro treino","seg.Ter.Qua","9h.Me acorda","https://youtu.be/abc?t=10",
  "https://www.twitch.tv/videos/123","https://blackholecup.com.br/jogo/freefire","youtube.com/@canal","https://www.youtube.com/shorts/abc",
  "https://www.tiktok.com/@time.br/video/1","https://www.instagram.com/reel/abc/","https://kick.com/canal","https://x.com/user/status/1",
  "https://twitter.com/user","o nome do time é Black.Hole","guilda BH.Pro","time Los.Pro",
  "tag [TOP]","clã TOP1","squad #1","sala 3.Pro",
  "mapa Bermuda.Top","modo CS.Top","rank Mestre.Top"
];
// Ordinal e expoente colados no ponto antes de palavra que é final da lista: conversa normal, passa.
const ORDINAIS=["Fiquei em 1\u00ba.Pro próximo vou com tudo","Ganhamos a 1\u00aa.Gg","Foi minha 1\u00aa.Live",
  "Casa de 50m\u00b2.Top demais","x\u00b2.Me ajuda na lição","3\u00aa.Info: começa 20h","Tô em 1\u00ba.Online agora",
  "1\u00ba.Br do ranking","Fui o 1\u00ba.Me add","Cheguei em 4\u00aa.To jogando bem","1\u00ba.Pro, próximo","2\u00ba.Gg!",
  "Nível 2\u00b3.Top"];
// "%" na conversa normal continua passando (só %XX que forma endereço barra).
const PERCENTUAL=["50% de desconto","100%","Rendeu 100%.Top demais","ganhei 30%off hoje","subiu 5%.Me avisa","%de",
  "taxa de 10%a.m.","50%de desconto","bateria 15%ok"];
const FRASES=[...LINKS_OK,...CONVERSA,...FRASES_REVISAO,...LINKS_DE_FORA,...FRASES_REVISAO_3,...FRASES_COM_CAMINHO];

// Contornos que o reforço fecha (antes passavam).
const CONTORNOS=[
  // Vírgula, ponto, exclamação, parêntese, aspas, reticências, emoji ou "%" logo depois do endereço.
  "https://golpe.com,","https://golpe.com.","olha isso https://golpe.com, corre","golpe.com.","golpe.com,","golpe.com!",
  "(golpe.com)","\"golpe.com\"","golpe.com\u2026","golpe.com\u{1f525}","golpe.top./x","golpe.xyz.lol","pix-premio.com.ar",
  "youtube.com/redirect?q=golpe.top%2Fx",
  // Barra invertida e pontos de outras escritas.
  "https://discord.gg\\convite","golpe.com\\premio","https://evil\u3002com","https://evil\uff0ecom","https://evil\uff61com",
  "golpe\u2024com","golpe\ufe52com",
  // Letras e pontos de largura cheia.
  "\uff28\uff34\uff34\uff30\uff33://\uff47\uff4f\uff4c\uff50\uff45.\uff43\uff4f\uff4d","\uff47\uff4f\uff4c\uff50\uff45\uff0e\uff43\uff4f\uff4d",
  // Invisíveis no meio do endereço (o texto é gravado como veio, menos os controles de direção).
  "golpe\u200b.com","https://golpe\u200b.com","golpe\u2066.com\u2069","golpe\u034f.com","golpe\u061c.com","golpe\u00ad.com",
  "golpe\ufe0f.com","golpe\ufe00.com","golpe\udb40\udc41.com","evil.c\ufe0fom","evil.c\u034fom","golpe\u180b.com",
  "golpe\u{e0100}.com","golpe\u17b4.com","golpe\u206a.com","golpe\ufff0.com","golpe\u{1bca0}.com","golpe\u{1d173}.com",
  "https://golpe\udb40\udc7f.xyz/premio","discord\u200b.gg/abc","discord.gg\u200b/abc",
  // Brancos que parecem espaço (U+3164, U+FFA0, U+115F, U+1160) dos dois lados do endereço.
  "golpe\u3164.com","golpe\uffa0.com","golpe\u115f.com","golpe\u1160.com","golpe.com\u3164agora","golpe.com\uffa0agora",
  "golpe.com\u115fagora","golpe.com\u1160agora",
  // Códigos %XX no endereço (o navegador lê "golpe%2ecom" como golpe.com).
  "https://golpe%2ecom/premio","https://pix-gratis.c%6fm/resgate","https://golpe.%63om/premio",
  "https://golpe%E3%80%82com/premio","golpe%2Egg/x","acesse golpe%2ecom agora",
  // Letra matemática estilizada e letra em círculo (o navegador lê como letra normal).
  "\u{1d420}\u{1d428}\u{1d425}\u{1d429}\u{1d41e}.\u{1d41c}\u{1d428}\u{1d426}","\u24d6\u24de\u24db\u24df\u24d4.\u24d2\u24de\u24dc",
  "https://\u{1d420}\u{1d428}\u{1d425}\u{1d429}\u{1d41e}.\u{1d42d}\u{1d428}\u{1d429}/x",
  // Símbolos que completam os alfabetos estilizados (U+2100-214F), romanos, U+017F, ligadura e unidade em quadrado.
  "entra no golpe.\u{1d4b8}\u2134\u{1d4c2} pra ganhar skin","\u210a\u2134\u{1d4c1}\u{1d4c5}\u212f.\u{1d4b8}\u2134\u{1d4c2}",
  "golpe.\u2102\u{1d546}\u{1d544}","golpe.\u{1d460}\u210e\u{1d45c}\u{1d45d}","golpe.\u212d\u{1d512}\u{1d510}","golpe.\u217do\u217f",
  "golpe.\u017fite","golpe.\ufb06ore","golpe.\u33c4",
  // Ordinal entre letras faz papel de letra.
  "golpe.c\u00bam","golpe.t\u00bap/x"
];
// Links dos sites liberados continuam passando, também com pontuação no fim ou escritos de outro jeito.
const LIBERADOS=[
  "veja https://twitch.tv/canal.","youtube.com.","kick.com,","twitch.tv!","(youtu.be/abc)","https://x.com/perfil,",
  "blackholecup.com.br.","entra no blackholecup.com.br!","youtube.com\u2026","twitch.tv/canal \u{1f525}","youtube\u3002com",
  "https://www\uff0eyoutube\uff0ecom/watch?v=1","https:\\\\twitch.tv\\canal"
];
// Frase normal com acento logo depois do final continua passando ("fun" de "função", "pro" de "proíbe").
const ACENTO=["ok.co\u2010op hoje","Bora.Co\u2011op?","Erro.Função não existe","Isso.Proíbe trapaça","algo.função","Ok.Começa às 20h","Fim.Toró de kill",
  "1\u00ba.lugar","ganhamos a 3\u00aa queda!","boa \u2764\ufe0f\u200d\ud83d\udd25 time"];
const PONTUACAO=[",",".","!","?",")",";",":","'","\"","\u2026","\u{1f525}","%","*"];

// Diferença aceita: um caractere de pontuação ou emoji que a produção não via como fim de endereço (trocado por
// espaço), ou um invisível (removido ou trocado por espaço), e a produção barra o texto assim.
const PONTO_OU_EMOJI=/[^\p{L}\p{M}\p{N}_\-\/?#:\s]/u,INVISIVEL=/\p{Default_Ignorable_Code_Point}/u;
const explicada=text=>{
  const cs=Array.from(text);
  const com=(i,troca)=>prodBarra(cs.slice(0,i).join("")+troca+cs.slice(i+1).join(""));
  return cs.some((c,i)=>(PONTO_OU_EMOJI.test(c)&&com(i," "))||(INVISIVEL.test(c)&&(com(i,"")||com(i," "))));
};

test("as frases das revisões têm o mesmo resultado do filtro de produção",()=>{
  assert.ok(FRASES.length>=420);
  const diferentes=FRASES.filter(text=>barra(text)!==prodBarra(text));
  assert.deepEqual(diferentes,[]);
  // Frases novas da revisão final: a única diferença aceita é a explicada (ver explicada()).
  assert.ok(FRASES_REVISAO_4.length>=350);
  assert.deepEqual(FRASES_REVISAO_4.filter(text=>barra(text)!==prodBarra(text)&&!(barra(text)&&explicada(text))),[]);
});
test("nada que o filtro de produção barrava passa",()=>{
  const ataques=[...ATAQUES,...ATAQUES_REVISAO_3,...CONTORNOS];
  assert.deepEqual(ataques.filter(text=>prodBarra(text)&&!barra(text)),[]);
  // Sorteio fixo (mesma sequência sempre) de textos com pedaços de endereço, pontuação e invisíveis.
  const PECAS=["a","o","c","m","g","t","p","e","u","b","l","x","1","-","_",".",".",".","/","?","#",":"," ",",","!","\\",
    "\u200b","\ufeff","\u3002","\uff0e","\u00ad","\u3164","\u00e7","\u00e9","\u0301","\uff59","com","gg","top","me",
    "youtube.com","twitch.tv","www.","https://","golpe"];
  let seed=20261206;
  const sorteio=n=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return seed%n;};
  const escaparam=[];
  for(let i=0;i<20000;i++){
    let text="";for(let k=1+sorteio(14);k>0;k--)text+=PECAS[sorteio(PECAS.length)];
    if(prodBarra(text)&&!barra(text))escaparam.push(text);
  }
  assert.deepEqual(escaparam,[]);
});
test("contornos com pontuação, barra invertida, pontos de outras escritas, largura cheia e invisíveis barram",()=>{
  assert.deepEqual(CONTORNOS.filter(text=>!barra(text)),[]);
  // Antes do reforço, todos passavam.
  assert.deepEqual(CONTORNOS.filter(prodBarra),[]);
});
test("pontuação ou emoji no fim só barra o que a produção já barrava com espaço",()=>{
  const diferentes=[];
  for(const text of FRASES)for(const p of PONTUACAO)if(barra(text+p)!==prodBarra(text+" "))diferentes.push(text+p);
  assert.deepEqual(diferentes,[]);
});
test("links dos sites liberados passam, também com pontuação no fim ou escritos de outro jeito",()=>{
  assert.deepEqual(LIBERADOS.filter(barra),[]);
});
test("ordinal e expoente colados no ponto não viram link (\"1\u00ba.Pro\", \"50m\u00b2.Top\")",()=>{
  assert.deepEqual(ORDINAIS.filter(barra),[]);
  assert.deepEqual(ORDINAIS.filter(prodBarra),[]);
});
test("\"%\" na conversa normal não vira link",()=>{
  assert.deepEqual(PERCENTUAL.filter(barra),[]);
});
test("acento ou emoji depois do ponto não vira link",()=>{
  assert.deepEqual(ACENTO.filter(barra),[]);
});
test("texto longo feito para travar o filtro termina rápido",()=>{
  const textos=["a.".repeat(250),"a-".repeat(250)+".com","@a.".repeat(160),"https://".repeat(60),"a.b/".repeat(120),"1.".repeat(250),
    "youtube.com/x?q=".repeat(30),"\u2800a.b/".repeat(100),"\u202e"+"a.".repeat(249),"\u3164".repeat(500),"a\u200b.".repeat(166),
    "\uff41\uff0e".repeat(250)];
  for(const text of textos){
    const t0=process.hrtime.bigint();
    try{social.checkLinks(text);}catch{}
    assert.ok(Number(process.hrtime.bigint()-t0)/1e6<100,"demorou: "+JSON.stringify(text.slice(0,20)));
  }
});
test("pelo envio do chat: o contorno é barrado e a mensagem normal passa inteira",()=>{
  const ids=["8700000000000000001","8700000000000000002"];
  for(const id of ids)community.syncDiscordProfile({id,username:"lk"+id.slice(-1),global_name:"Links "+id.slice(-1)});
  social.requestFriend(ids[0],null,ids[1]);social.answerFriend(ids[1],null,ids[0],true);
  const T0=Date.UTC(2027,0,10,12,0,0);
  assert.throws(()=>social.send(ids[0],null,ids[1],"pega o premio em https://evil\u3002com",T0),BARRA);
  assert.throws(()=>social.send(ids[0],null,ids[1],"https://golpe.com,",T0+1000),BARRA);
  assert.throws(()=>social.send(ids[0],null,ids[1],"golpe.com\u3164agora",T0+2000),BARRA);
  assert.equal(typeof social.send(ids[0],null,ids[1],"bora jogar? ok.vamos",T0+3000).id,"number");
  // Emoji composto passa e é gravado inteiro (o filtro tira os invisíveis só para conferir).
  const emoji="boa \u2764\ufe0f\u200d\ud83d\udd25 \ud83c\udff3\ufe0f\u200d\ud83c\udf08 \ud83c\udff4\udb40\udc67\udb40\udc62\udb40\udc65\udb40\udc6e\udb40\udc67\udb40\udc7f";
  const sent=social.send(ids[0],null,ids[1],emoji,T0+4000);
  assert.equal(store.row("SELECT body FROM chat_messages WHERE id=?",sent.id).body,emoji);
  const link=social.send(ids[0],null,ids[1],"live: https://twitch.tv/blackhole.",T0+5000);
  assert.equal(store.row("SELECT body FROM chat_messages WHERE id=?",link.id).body,"live: https://twitch.tv/blackhole.");
});
