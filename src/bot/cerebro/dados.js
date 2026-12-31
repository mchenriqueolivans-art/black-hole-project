"use strict";
/*
 * Dados ao vivo do site para o cerebro do suporte (dono, 2026-12-12): jogadores, guildas e campeonatos.
 * So le o que ja e publico no site (pagina da guilda, /@nick, /perfil, /torneio). Nada de Discord ID, e-mail,
 * carteira, CPF ou dado de pagamento. Rascunho e campeonato de teste nunca aparecem.
 *
 * criarConsulta(store,{guildId}) -> {campeonatos(), guildas(texto), jogadores(texto)}
 * O cerebro recebe isso pronto (o teste injeta uma consulta falsa).
 */
const {SITE}=require("./conhecimento");

const semAcento=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
// Nome vem do jogador: tira markdown, link mascarado [x](url), endereco (://, www., discord.gg) e mencao.
const limpo=s=>String(s||"").replace(/[*_~`|>\\@#<[\]()]/g," ").replace(/[a-z]+:\/\/\S*|www\.\S*|discord\.gg\S*|\S+\.(?:com|net|gg|xyz|br|io|ly)\b\S*/gi,"")
  .replace(/\s+/g," ").trim().slice(0,40);
/**
 * Nome só com letras e números, para comparar. Letra enfeitada vira letra comum (𝕭𝖑𝖆𝖈𝖐 = black) e "A N T I" vira "anti".
 * Nome que é só enfeite fica vazio, e vazio nunca pode valer como "citou a guilda" (30 Dez 2026: "quem era ?" achava duas).
 */
const nomeLimpo=s=>String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()
  .replace(/\b[a-z0-9](?: [a-z0-9]\b){2,}/g,m=>m.replace(/ /g,""));
// Guilda com nome dos nossos apps ou de palavra do dia a dia: só com "guilda X" / "time X" (senão "como baixo o anti cheat" vira ficha).
const NOME_COMUM=/^(anti ?cheats?|hidra( .*)?|optimizer|otimizador|core|launcher|security|black ?hole|suporte|pix|saque|carteira|campeonato|partida|fila|sala|site|loja|bot)$/;
const CACHE_MS=60_000;
const RESERVADOS=/(dabura|defeat|^l4|l4x|hidra|blackhole|suporte|admin|staff|moderador|organizacao|oficial)/;
const chave=s=>" "+semAcento(s).replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim()+" ";

function nomeJogo(id){try{return require("../../games").findGame(id)?.name||"";}catch{return "";}}
function dia(iso){try{return require("../../security").fmtDayTime(iso);}catch{return "";}}

function criarConsulta(store,{guildId="",agora=Date.now}={}){
  let cacheG={em:0,lista:[]};
  function todasGuildas(){
    if(agora()-cacheG.em<CACHE_MS)return cacheG.lista;
    const lista=store.all(`SELECT g.id,g.name,g.tag,g.game_id,u.display_name lider,
        (SELECT COUNT(*) FROM esports_guild_members m WHERE m.guild_id=g.id) membros
      FROM esports_guilds g LEFT JOIN user_accounts u ON u.discord_id=g.owner_discord_id
      WHERE g.game_id!='legacy'`).map(g=>({...g,_nome:nomeLimpo(g.name),_tag:semAcento(g.tag)}));
    cacheG={em:agora(),lista};return lista;
  }
  const cartaoGuilda=g=>({tipo:"guilda",id:g.id,nome:limpo(g.name),tag:limpo(g.tag),jogo:nomeJogo(g.game_id),
    lider:limpo(g.lider),membros:Number(g.membros)||0,link:`${SITE}/guilda/${Number(g.id)}`});

  /** Guildas citadas no texto: [TAG], "guilda X", "tag X" ou o nome inteiro da guilda. */
  function guildas(texto,{maiusculas=false,minNome=3}={}){
    const bruto=String(texto||""),norm=" "+nomeLimpo(bruto)+" ";
    const tagsCitadas=new Set();
    for(const m of bruto.matchAll(/\[([^\]\s]{2,8})\]/g))tagsCitadas.add(semAcento(m[1]));
    for(const m of semAcento(bruto).matchAll(/\b(?:tag|cla|clan)\s+([a-z0-9]{2,8})\b/g))tagsCitadas.add(m[1]);
    // TAG escrita em maiusculo no meio da frase ("o time DKS esta de hack"): so em denuncia, para nao pegar "PC", "FPS"
    if(maiusculas)for(const m of bruto.matchAll(/\b([A-Z0-9]{2,6})\b/g))if(/[A-Z]/.test(m[1]))tagsCitadas.add(semAcento(m[1]));
    const achadas=[];
    for(const g of todasGuildas()){
      const porNome=g._nome.length>=minNome&&norm.includes(" "+g._nome+" ")
        &&(!NOME_COMUM.test(g._nome)||new RegExp("\\b(guildas?|time|equipe|cla|clan|tag) (da |do |a |o |chamad[ao] )?"+g._nome+" ").test(norm));
      const porTag=tagsCitadas.has(g._tag);
      if(porNome||porTag)achadas.push({g,peso:porNome?2:1});
    }
    return achadas.sort((a,b)=>b.peso-a.peso).slice(0,3).map(x=>cartaoGuilda(x.g));
  }

  function cartaoJogador(id){
    const u=store.row("SELECT discord_id,display_name,username,game_name FROM user_accounts WHERE discord_id=?",String(id));
    if(!u)return null;
    let handle="";try{handle=require("../../player-hub").hub(u.discord_id)?.handle||"";}catch{}
    const guildas=store.all(`SELECT g.name,g.tag,g.game_id,m.role FROM esports_guild_members m JOIN esports_guilds g ON g.id=m.guild_id
      WHERE m.discord_id=? AND g.game_id!='legacy' ORDER BY g.name LIMIT 5`,u.discord_id)
      .map(g=>({nome:limpo(g.name),tag:limpo(g.tag),jogo:nomeJogo(g.game_id),lider:g.role==="owner"}));
    const nicks=store.all("SELECT game_id,nickname FROM player_profiles WHERE discord_id=? LIMIT 5",u.discord_id)
      .map(p=>({jogo:nomeJogo(p.game_id),nick:limpo(p.nickname)})).filter(p=>p.nick);
    return {tipo:"jogador",nome:limpo(u.display_name||u.username),guildas,nicks,
      link:handle?`${SITE}/@${handle}`:`${SITE}/perfil/${u.discord_id}`};
  }
  function idPorNome(n){
    // Nome de lider/staff nunca e buscado por nome: qualquer um poderia se chamar "DABURA" e virar ficha de lider.
    if(RESERVADOS.test(semAcento(n).replace(/[^a-z0-9]+/g,"")))return "";
    let id="";try{id=require("../../player-hub").byHandle(n)||"";}catch{}
    if(!id)id=store.row(`SELECT discord_id FROM user_accounts WHERE username=? COLLATE NOCASE OR display_name=? COLLATE NOCASE
      OR game_name=? COLLATE NOCASE LIMIT 1`,n,n,n)?.discord_id||"";
    if(!id)id=store.row("SELECT discord_id FROM player_profiles WHERE nickname=? COLLATE NOCASE LIMIT 1",n)?.discord_id||"";
    // nome com enfeite no Discord ("DABURA ⚡", "dabura.bh"): comeca com o nome (4+ letras)
    if(!id&&n.length>=4){const p=n.replace(/[%_\\]/g,"\\$&")+"%";
      id=store.row(`SELECT discord_id FROM user_accounts WHERE display_name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\'
        OR game_name LIKE ? ESCAPE '\\' ORDER BY last_login_at DESC LIMIT 1`,p,p,p)?.discord_id||"";}
    return id?String(id):"";
  }
  /**
   * Jogadores citados: <@id>, @nick, "jogador X", "perfil do X", "nick X", "quem e o X" (fortes) e
   * mensagem curta que e so um nome ("dabura") (fraco: so vale se a pergunta nao for de outro assunto).
   */
  function jogadores(texto){
    const bruto=String(texto||""),sa=semAcento(bruto),fortes=new Set(),nomes=new Set();
    for(const m of bruto.matchAll(/<@!?(\d{16,22})>/g))fortes.add(m[1]);
    for(const m of bruto.matchAll(/(?:^|\s)@([A-Za-z0-9_.]{3,20})\b/g))nomes.add(m[1]);
    for(const m of sa.matchAll(/\b(?:jogador|player|nick|nickname|perfil d[oae]|usuario|membro)\s+(?:chamado |que se chama )?["']?([a-z0-9_.]{3,24})/g))nomes.add(m[1]);
    const NAO=/^(voce|vc|tu|o|a|lider|dono|donos|lideres|responsavel|bot|hidra|black|suporte|equipe|staff)$/;
    for(const m of sa.matchAll(/\bquem (?:e|eh|seria|sao) (?:o |a |os |as )?([a-z0-9_.]{3,24})/g))if(!NAO.test(m[1]))nomes.add(m[1]);
    for(const n of nomes){if(fortes.size>=3)break;const id=idPorNome(n);if(id)fortes.add(id);}
    const CONVERSA=/^(quem|era|foi|que|qual|quais|como|onde|quando|porque|esse|essa|isso|esta|aqui|ali|sim|nao|nada|tudo|bem|bom|boa|beleza|valeu|obrigado|entendi|certo|show|top|mano|cara|vou|ver|agora|depois|hoje|ontem|ola|opa|salve|tchau|falou)$/; // palavra de conversa nao e nome
    const fracos=new Set();
    const palavras=sa.replace(/[^a-z0-9_. ]+/g," ").trim().split(/\s+/).filter(Boolean);
    if(!fortes.size&&palavras.length&&palavras.length<=2&&palavras.join(" ").length<=24){
      for(const n of [palavras.join(" "),...palavras])if(n.length>=3&&!NAO.test(n)&&!CONVERSA.test(n)){const id=idPorNome(n);if(id){fracos.add(id);break;}}
    }
    return [...[...fortes].map(id=>({id,fraco:false})),...[...fracos].map(id=>({id,fraco:true}))].slice(0,3)
      .map(x=>{const c=cartaoJogador(x.id);return c&&{...c,fraco:x.fraco};}).filter(Boolean);
  }

  /** Campeonatos com inscricao aberta ou em andamento (sem resultado oficial), so do servidor do site. */
  function campeonatos(){
    return store.all(`SELECT t.id,t.title,t.game_id,t.starts_at,t.status,t.capacity,
        (SELECT COUNT(*) FROM registrations r WHERE r.tournament_id=t.id AND r.status='confirmed') confirmadas
      FROM tournaments t
      WHERE t.guild_id=? AND t.status IN ('open','closed') AND COALESCE(t.test_mode,0)=0
        AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)
      ORDER BY t.status='closed' DESC,t.starts_at LIMIT 6`,String(guildId))
      .map(t=>({id:t.id,titulo:limpo(t.title),jogo:nomeJogo(t.game_id),quando:dia(t.starts_at),
        aoVivo:t.status==="closed",vagas:`${Number(t.confirmadas)||0}/${Number(t.capacity)||0}`,link:`${SITE}/torneio/${Number(t.id)}`}));
  }

  /** Campeonato citado pelo nome ("VCT CHAMPIONSHIP"): titulo inteiro no texto, ou o texto (4+ letras) dentro do titulo. */
  let cacheT={em:0,lista:[]};
  function campeonatosPorNome(texto){
    if(agora()-cacheT.em>=CACHE_MS){
      const lista=store.all(`SELECT t.id,t.title,t.game_id,t.starts_at,t.status,t.capacity,
          (SELECT COUNT(*) FROM registrations r WHERE r.tournament_id=t.id AND r.status='confirmed') confirmadas,
          EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id) oficial
        FROM tournaments t WHERE t.guild_id=? AND t.status IN ('open','closed') AND COALESCE(t.test_mode,0)=0
        ORDER BY t.id DESC LIMIT 300`,String(guildId)).map(t=>({...t,_n:chave(t.title)}));
      cacheT={em:agora(),lista};
    }
    const n=chave(texto);if(n.trim().length<4)return [];
    const achados=cacheT.lista.filter(t=>t._n.trim().length>=4&&(n.includes(t._n)||t._n.includes(n)));
    achados.sort((a,b)=>(b._n===n)-(a._n===n)||(a.oficial-b.oficial)||(b.id-a.id));
    return achados.slice(0,3).map(t=>({id:t.id,titulo:limpo(t.title),jogo:nomeJogo(t.game_id),quando:dia(t.starts_at),
      situacao:t.oficial?"encerrado":t.status==="closed"?"aoVivo":"aberto",vagas:`${Number(t.confirmadas)||0}/${Number(t.capacity)||0}`,
      link:`${SITE}/torneio/${Number(t.id)}`}));
  }

  /** Preços da loja, iguais aos do checkout (tabela products): nunca escritos à mão no cérebro. */
  function precos(qual=""){
    const filtro=qual==="security"?"slug LIKE 'hidra-controle-%'":qual==="optimizer"?"slug LIKE 'hermes-%'":"(slug LIKE 'hermes-%' OR slug LIKE 'hidra-controle-%')";
    return store.all(`SELECT slug,name,price_cents FROM products WHERE active=1 AND price_cents>0 AND ${filtro} ORDER BY slug LIKE 'hidra-controle-%',price_cents LIMIT 12`)
      .map(p=>({nome:limpo(String(p.name).replace(/hermes/gi,"HIDRA").replace(/hidra controle/gi,"HIDRA Security")),centavos:Number(p.price_cents)}));
  }

  return {guildas,jogadores,campeonatos,campeonatosPorNome,precos};
}

// -- Texto das respostas ------------------------------------------------------------------------------
function textoGuilda(g){
  return `🛡️ **${g.nome}** [${g.tag}]${g.jogo?` · ${g.jogo}`:""}\n`+
    `Líder: **${g.lider||"—"}** · ${g.membros} ${g.membros===1?"membro":"membros"}\n${g.link}`;
}
function textoJogador(j){
  const linhas=[`👤 **${j.nome}**`];
  if(j.nicks.length)linhas.push("Nick: "+j.nicks.map(n=>`${n.nick}${n.jogo?` (${n.jogo})`:""}`).join(", "));
  linhas.push(j.guildas.length?"Guilda: "+j.guildas.map(g=>`${g.nome} [${g.tag}]${g.lider?" · líder":""}`).join(", "):"Sem guilda no momento.");
  linhas.push(j.link);
  return linhas.join("\n");
}
function textoCampeonatos(lista){
  if(!lista.length)return `Agora não tem campeonato aberto nem em andamento. Os próximos aparecem na página de cada jogo em ${SITE} (aba **Campeonatos**).`;
  const vivos=lista.filter(t=>t.aoVivo),abertos=lista.filter(t=>!t.aoVivo);
  const partes=[];
  if(vivos.length)partes.push("🔴 **Em andamento**\n"+vivos.map(t=>`• **${t.titulo}**${t.jogo?` · ${t.jogo}`:""}\n${t.link}`).join("\n"));
  if(abertos.length)partes.push("🟢 **Inscrições abertas**\n"+abertos.map(t=>`• **${t.titulo}**${t.jogo?` · ${t.jogo}`:""}${t.quando?` · ${t.quando}`:""} · vagas ${t.vagas}\n${t.link}`).join("\n"));
  return partes.join("\n\n");
}

function textoCampeonato(t){
  const sit={aoVivo:"🔴 Em andamento",aberto:"🟢 Inscrições abertas",encerrado:"🏁 Encerrado (resultado oficial na página)"}[t.situacao];
  return `🏆 **${t.titulo}**${t.jogo?` · ${t.jogo}`:""}\n${sit}${t.quando?` · ${t.quando}`:""}`+
    `${t.situacao==="encerrado"?"":` · vagas ${t.vagas}`}\n${t.link}`;
}

const textoPrecos=lista=>lista.map(p=>`• ${p.nome}: **${(p.centavos/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}).replace(/\u00a0/g," ")}**`).join("\n");

module.exports={textoPrecos,criarConsulta,textoGuilda,textoJogador,textoCampeonatos,textoCampeonato};
