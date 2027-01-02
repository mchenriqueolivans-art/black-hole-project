"use strict";
/*
 * Asset URLs tied to their contents, rather than manually managed releases.
 * Square Cloud caches CSS/JS aggressively; changing the ?v hash forces the
 * browser/CDN to retrieve the corresponding new version after deployment.
 *
 * This module owns only public, allowlisted static assets. It intentionally
 * never exposes .env, SQLite databases, backups or source files.
 *
 * Fase 4: bibliotecas de animação e fonte ficam em web/vendor e web/fonts
 * (versões fixas, servidas pelo próprio site — sem CDN, compatível com a CSP).
 * Arquivos de texto saem comprimidos (brotli/gzip) e respondem 304 por ETag.
 */
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const zlib=require("node:zlib");
const CSS="text/css; charset=utf-8",JS="text/javascript; charset=utf-8",HTML="text/html; charset=utf-8",WAV="audio/wav";
const PUBLIC_FILES=Object.freeze({
  // dragão 3D do /otimizador (quadros pré-renderizados, 13 Dez 2026)
  ...Object.fromEntries([["a",90],["b",45],["c",60]].flatMap(([l,n])=>Array.from({length:n},(_,i)=>["images/dragao2/"+l+String(i).padStart(3,"0")+".webp","image/webp"]))),
  "ui/dragao.js":JS,
  "openai-business-profile-2a3c253d2554884e3c93017b638e6056568df00e0c728447b5e85abd2d5c49ca.html":HTML,
  "style.css":CSS,
  "landing.css":CSS,
  "login.css":CSS,
  "final.css":CSS,
  "home-motion.js":JS,
  "scoreboard-client.js":JS,
  // Contagem regressiva do campeonato (página do torneio). Script local, sem CDN.
  "tournament-countdown.js":JS,
  // Design system (Fase 4)
  "tokens.css":CSS,
  "ui.css":CSS,
  "auth.css":CSS,
  "account.css":CSS,
  "admin.css":CSS, "financeiro.css":CSS, "jogador-adm.css":CSS, // dashboard financeiro do painel (dono, 21 Dez 2026)
  "score.css":CSS,
  "pages.css":CSS,
  "identity.css":CSS,
  "shop.css":CSS,
  "box.css":CSS,
  "loja-vitrine.css":CSS,
  "checkout.css":CSS,
  "player.css":CSS,
  "player-hub.css":CSS,
  // Recortes gerados por test/css-recortes.js (2026-12-14): a /loja baixa só os efeitos .bh-look-* do
  // player-hub.css e a escolha do módulo em /jogo/:id só as regras dela do game.css. As folhas inteiras continuam.
  "look.css":CSS,
  "afiliados.css":CSS,
  "missoes.css":CSS,
  "perfil.css":CSS,
  "images/fundo-nebulosa.webp":"image/webp",
  "ui/ranking.js":JS,
  "game-choose.css":CSS,
  "images/hermes-logo-96.webp":"image/webp",
  "images/launcher-logo.webp":"image/webp",
  "images/textura-nebulosa-azulado.webp":"image/webp",
  "images/campeonato-trofeu-anim.webp":"image/webp", // troféu girando do PAINEL (dono, 18 Dez 2026; 160 px, 60 quadros)
  "images/jogo-capa-hero-600.webp":"image/webp",
  "images/jogo-el-rush-600.webp":"image/webp",
  "images/jogo-el-rush-banner.webp":"image/webp",
  "images/crie-hero.webp":"image/webp",
  "images/gloria-trofeu.webp":"image/webp",
  "images/gloria-trofeu-900.webp":"image/webp",
  "images/crie-hero-1100.webp":"image/webp",
  "images/jogo-el-rush-banner-800.webp":"image/webp",
  "images/jogo-el-rush-cover.webp":"image/webp",
  "images/jogo-el-rush.webp":"image/webp",
  "images/jogo-el-rush-chip.webp":"image/webp",
  "images/jogo-el-rush-thumb.webp":"image/webp",
  "images/heroi-el-rush.webp":"image/webp",
  "images/jogo-capa-hero-cover.webp":"image/webp",
  "images/jogo-fate-trigger-600.webp":"image/webp",
  "images/jogo-fate-trigger-cover.webp":"image/webp",
  "images/jogo-fortnite-600.webp":"image/webp",
  "images/jogo-fortnite-cover.webp":"image/webp",
  "images/jogo-free-fire-600.webp":"image/webp",
  "images/jogo-free-fire-cover.webp":"image/webp",
  "images/jogo-gta-vi-600.webp":"image/webp",
  "images/jogo-gta-vi-cover.webp":"image/webp",
  "images/jogo-superhero-600.webp":"image/webp",
  "images/jogo-superhero-cover.webp":"image/webp",
  "images/jogo-valorant-600.webp":"image/webp",
  "images/jogo-valorant-cover.webp":"image/webp",
  "images/painel-anticheat-simbolo-128.webp":"image/webp",
  "images/painel-core-simbolo-128.webp":"image/webp",
  "images/painel-optimizer-simbolo-128.webp":"image/webp",
  "images/tipo-fate-trigger-contra-squad-800.webp":"image/webp",
  "images/tipo-fate-trigger-contra-squad-320.webp":"image/webp",
  "images/tipo-fate-trigger-convite-800.webp":"image/webp",
  "images/tipo-fate-trigger-convite-320.webp":"image/webp",
  "images/tipo-fate-trigger-eliminatoria-800.webp":"image/webp",
  "images/tipo-fate-trigger-eliminatoria-320.webp":"image/webp",
  "images/tipo-fate-trigger-liga-800.webp":"image/webp",
  "images/tipo-fate-trigger-liga-320.webp":"image/webp",
  "images/tipo-fate-trigger-quedas-800.webp":"image/webp",
  "images/tipo-fate-trigger-quedas-320.webp":"image/webp",
  "images/tipo-fate-trigger-relampago-800.webp":"image/webp",
  "images/tipo-fate-trigger-relampago-320.webp":"image/webp",
  "images/tipo-fate-trigger-treino-800.webp":"image/webp",
  "images/tipo-fate-trigger-treino-320.webp":"image/webp",
  "images/tipo-fortnite-contra-squad-800.webp":"image/webp",
  "images/tipo-fortnite-contra-squad-320.webp":"image/webp",
  "images/tipo-fortnite-convite-800.webp":"image/webp",
  "images/tipo-fortnite-convite-320.webp":"image/webp",
  "images/tipo-fortnite-eliminatoria-800.webp":"image/webp",
  "images/tipo-fortnite-eliminatoria-320.webp":"image/webp",
  "images/tipo-fortnite-liga-800.webp":"image/webp",
  "images/tipo-fortnite-liga-320.webp":"image/webp",
  "images/tipo-fortnite-quedas-800.webp":"image/webp",
  "images/tipo-fortnite-quedas-320.webp":"image/webp",
  "images/tipo-fortnite-relampago-800.webp":"image/webp",
  "images/tipo-fortnite-relampago-320.webp":"image/webp",
  "images/tipo-fortnite-treino-800.webp":"image/webp",
  "images/tipo-fortnite-treino-320.webp":"image/webp",
  "images/tipo-free-fire-contra-squad-800.webp":"image/webp",
  "images/tipo-free-fire-contra-squad-320.webp":"image/webp",
  "images/tipo-free-fire-convite-800.webp":"image/webp",
  "images/tipo-free-fire-convite-320.webp":"image/webp",
  "images/tipo-free-fire-eliminatoria-800.webp":"image/webp",
  "images/tipo-free-fire-eliminatoria-320.webp":"image/webp",
  "images/tipo-free-fire-liga-800.webp":"image/webp",
  "images/tipo-free-fire-liga-320.webp":"image/webp",
  "images/tipo-free-fire-quedas-800.webp":"image/webp",
  "images/tipo-free-fire-quedas-320.webp":"image/webp",
  "images/tipo-free-fire-relampago-800.webp":"image/webp",
  "images/tipo-free-fire-relampago-320.webp":"image/webp",
  "images/tipo-free-fire-treino-800.webp":"image/webp",
  "images/tipo-free-fire-treino-320.webp":"image/webp",
  "images/tipo-superhero-contra-squad-800.webp":"image/webp",
  "images/tipo-superhero-contra-squad-320.webp":"image/webp",
  "images/tipo-superhero-eliminatoria-800.webp":"image/webp",
  "images/tipo-superhero-eliminatoria-320.webp":"image/webp",
  "images/tipo-superhero-liga-800.webp":"image/webp",
  "images/tipo-superhero-liga-320.webp":"image/webp",
  "images/tipo-superhero-quedas-800.webp":"image/webp",
  "images/tipo-superhero-quedas-320.webp":"image/webp",
  "images/tipo-superhero-relampago-800.webp":"image/webp",
  "images/tipo-superhero-relampago-320.webp":"image/webp",
  "images/tipo-superhero-treino-800.webp":"image/webp",
  "images/tipo-superhero-treino-320.webp":"image/webp",
  "images/tipo-valorant-convite-800.webp":"image/webp",
  "images/tipo-valorant-convite-320.webp":"image/webp",
  "images/tipo-valorant-duelo-800.webp":"image/webp",
  "images/tipo-valorant-duelo-320.webp":"image/webp",
  "images/tipo-valorant-eliminatoria-800.webp":"image/webp",
  "images/tipo-valorant-eliminatoria-320.webp":"image/webp",
  "images/tipo-valorant-liga-800.webp":"image/webp",
  "images/tipo-valorant-liga-320.webp":"image/webp",
  "images/tipo-valorant-relampago-800.webp":"image/webp",
  "images/tipo-valorant-relampago-320.webp":"image/webp",
  "images/tipo-valorant-treino-800.webp":"image/webp",
  "images/tipo-valorant-treino-320.webp":"image/webp",
  "images/vct-champions-istanbul.webp":"image/webp",
  // Meu perfil › Aparência (2026-12-06).
  "ui/aparencia.js":JS,
  "ui/missoes.js":JS,
  "ui/box.js":JS,
  "guildas.css":CSS,
  "referrals.css":CSS,
  "doar.css":CSS,
  "home.css":CSS,
  "images/jogo-el-rush-faixa.webp":"image/webp","images/jogo-free-fire-faixa.webp":"image/webp","images/jogo-valorant-faixa.webp":"image/webp","images/jogo-gta-vi-faixa.webp":"image/webp","images/jogo-fortnite-faixa.webp":"image/webp","images/jogo-fate-trigger-faixa.webp":"image/webp","images/jogo-superhero-faixa.webp":"image/webp", // faixa do jogo no ranking do celular (30 Dez 2026)
  "images/jogo-el-rush-destaque.webp":"image/webp","images/jogo-free-fire-destaque.webp":"image/webp","images/jogo-valorant-destaque.webp":"image/webp","images/jogo-gta-vi-destaque.webp":"image/webp","images/jogo-fortnite-destaque.webp":"image/webp","images/jogo-fate-trigger-destaque.webp":"image/webp","images/jogo-superhero-destaque.webp":"image/webp", // jogo em destaque da aba Jogos no celular
  "inicio.css":CSS,
  "ui/adianta.js":JS, // próximas abas antes do toque (30 Dez 2026)
  "ui/inicio.js":JS, // carrossel de jogos da tela de início (30 Dez 2026)
  "inicio-launcher.css":CSS,
  "guildas-lista.css":CSS,
  "ui/guildas-lista.js":JS, // busca da tela de guildas (2 Jan 2027)
  "ui/inicio-launcher.js":JS, // início dentro do launcher (2 Jan 2027)
  "home-luas.css":CSS,
  "home-nova.css":CSS, // página "Conhecer o site" do computador (31 Dez 2026)
  "guild-times.css":CSS,
  "games.css":CSS,
  "ranking.css":CSS,
  "game.css":CSS,
  // Sala do time, popup de convite, bolha do chat e chave (2026-12-01).
  "sala.css":CSS,
  "chave-live.css":CSS,
  "sala-estilos.css":CSS,"sala-lobby.css":CSS, // sala de espera do launcher (dono, 17 Dez 2026)
  "sala-time.css":CSS, // sala do time no jeito do lobby (dono, 21 Dez 2026)
  "campeonato-painel.css":CSS,"chave-app.css":CSS, // aba PAINEL e a chave aberta pelo troféu do launcher (dono, 18 Dez 2026)
   // Sala do time: topo do estilo 1 + faixa do estilo 4 (dono, 2026-12-10)
  "fonts/sala/barlow-condensed-600.woff2":"font/woff2",
  "fonts/sala/barlow-condensed-800i.woff2":"font/woff2",
  "fonts/sala/big-shoulders-800.woff2":"font/woff2",
  "fonts/sala/jetbrains-mono-500.woff2":"font/woff2",
  // Central do campeonato por quedas (dono, 2026-12-02).
  "cup-center.css":CSS,
  "ui/cup-center.js":JS,
  "social.css":CSS,
  "carteira.css":CSS,
  "pix.css":CSS,"ui/pix.js":JS, // página do Pix (29 Dez 2026)
  // Hidra AC (anti-cheat dos campeonatos, 2026-12-01): página do jogador e painel.
  "hidra.css":CSS,
  // Hermes Optimizer: login do app e licenças (2026-12-03).
  "hermes.css":CSS,"launcher-login.css":CSS,"diario.css":CSS,
  "launcher.css":CSS,
  "launcher-guilda.css":CSS,
  // Hidra Controle (painel do responsável pelo campeonato, 16 Dez 2026).
  "hidra-painel.css":CSS,
  "painel-campeonato.css":CSS,
  "ui/hidra-controle-vivo.js":JS,
  "ui/painel-campeonato.js":JS,
  // Criar campeonato pelo jogador (17 Dez 2026).
  "criar.css":CSS,
  "valendo.css":CSS,
  "crie.css":CSS,
  "ui/criar.js":JS,
  "ui/financeiro.js":JS,
  "ui/valendo-som.js":JS, // sons da Partida Valendo (29 Dez 2026)
  "sons/pv-clique.mp3":"audio/mpeg","sons/pv-achou.mp3":"audio/mpeg","sons/pv-comeca.mp3":"audio/mpeg","sons/pv-fundo.mp3":"audio/mpeg",
  "ui/valendo-cena.js":JS, // botão das animações e troca de modo em cubo (30 Dez 2026)
  "ui/valendo-vivo.js":JS, // personagem com vento no lobby (30 Dez 2026)
  "ui/valendo-combinar.js":JS, // pagar para outro jogador: quanto cada um paga e recebe (31 Dez 2026)
  "ui/valendo-chat.js":JS, // chat da partida (31 Dez 2026)
  "ui/valendo.js":JS,"ui/diario.js":JS,"ui/diario-abertura.js":JS,
  // Sons da interface e subida de elo (dono, 30 Dez 2026).
  "ui/sons.js":JS,"ui/elo.js":JS,"elo.css":CSS,
  "sons/passa.wav":WAV,"sons/clica.wav":WAV,"sons/aba.wav":WAV,"sons/site-passa.wav":WAV,"sons/site-clica.wav":WAV,"sons/site-aba.wav":WAV,"sons/elo.wav":WAV,"sons/elo-ferro.wav":WAV,"sons/elo-bronze.wav":WAV,"sons/elo-prata.wav":WAV,"sons/elo-esmeralda.wav":WAV,"sons/elo-diamante.wav":WAV,"sons/elo-imortal.wav":WAV,"sons/elo-radiante.wav":WAV,
  // Overlay de divulgação para lives (OBS) e o gerador do link (2026-12-05).
  "overlay.css":CSS,
  "ui/overlay.js":JS,
  // Fontes dos estilos de letra das telas da live (uma por estilo; ver web/fonts/overlay/LEIA-ME.md).
  "fonts/overlay/orbitron.woff2":"font/woff2",
  "fonts/overlay/bebas-neue.woff2":"font/woff2",
  "fonts/overlay/press-start-2p.woff2":"font/woff2",
  "fonts/overlay/audiowide.woff2":"font/woff2",
  "fonts/sora-latin.woff2":"font/woff2", // Loja · Airdrops (dono, 2026-12-08: Audiowide + Sora)
  "fonts/overlay/playfair-display.woff2":"font/woff2",
  "fonts/overlay/permanent-marker.woff2":"font/woff2",
  "fonts/overlay/russo-one.woff2":"font/woff2",
  "fonts/overlay/exo-2.woff2":"font/woff2",
  "fonts/overlay/space-grotesk.woff2":"font/woff2",
  "fonts/overlay/rubik-glitch.woff2":"font/woff2",
  "motion/core.js":JS,
  "motion/blackhole.js":JS,
  "motion/void-hole.js":JS,
  "motion/void-intro.js":JS,
  "motion/login-scene.js":JS,
  "ui/code-input.js":JS,
  "ui/interactions.js":JS,
  "ui/account.js":JS,
  "ui/login.js":JS,
  "ui/identity.js":JS,
  "ui/config.js":JS,
  "ui/registration.js":JS,
  "ui/hidra-painel.js":JS,
  "ui/hidra-calma.js":JS,
  "ui/hidra-codigo.js":JS,
  "ui/hidra-telagem.js":JS,
  "ui/player.js":JS,
  "ui/player-hub.js":JS,
  "ui/career.js":JS,
  "ui/guildas.js":JS,
  "ui/afiliado.js":JS,
  "ui/loja.js":JS,
  "ui/loja-vitrine.js":JS,
  "ui/checkout.js":JS,
  "ui/loja-promo.js":JS,
  "ui/cursor-fogo.js":JS,
  "ui/parallax.js":JS,
  "ui/home-scroll.js":JS,
  "ui/home-luas.js":JS,
  "ui/home-nova.js":JS,
  "ui/games-ring.js":JS,
  "ui/ranking-ring.js":JS,
  "ui/guild-ring.js":JS,
  "ui/afiliados.js":JS,
  "ui/doar.js":JS,
  "ui/convites.js":JS,
  "ui/carteira.js":JS,"ui/abrir-launcher.js":JS,
  "ui/cofre.js":JS,
  "ui/chat.js":JS,
  "ui/launcher-guilda.js":JS,
  // Cofre colaborativo do Hidra (/hidra/cofre), dono 2026-12-07.
  "ui/cofre-colab.js":JS,
  "ui/admin-quedas.js":JS, // prévia dos pontos em Quedas e placar (2026-12-03)
  "ui/admin-campeonato.js":JS, // Criar/Editar campeonato: campos que combinam e resumo ao vivo (P6)
  "ui/sala.js":JS,
  "ui/sala-org.js":JS,
  "ui/sala-nova.js":JS,
  "ui/chave.js":JS,
  "ui/campeonato-abas.js":JS,
  "ui/jogo-tipos.js":JS,
  "ui/caixas.js":JS, // Loja · Pacotes e caixas (demonstração, 2026-12-07)
  "login-gateway.css":CSS,
  "images/loja-singularidade.webp":"image/webp",
  "images/hidra-ac-dragao.webp":"image/webp",
  "security.css":CSS,
  "aff-perks.css":CSS,
  "pay-handoff.css":CSS,
  // Arte dos módulos Campeonatos e Guildas (mesma em todos os jogos; dono, 2026-12-11).
  "images/modulo-campeonatos.webp":"image/webp",
  "images/modulo-guildas.webp":"image/webp",
  "images/modulo-valendo.webp":"image/webp",
  "images/inicio-f-free-fire.webp":"image/webp","images/inicio-f-valorant.webp":"image/webp","images/inicio-f-fortnite.webp":"image/webp","images/inicio-f-fate-trigger.webp":"image/webp","images/inicio-f-superhero.webp":"image/webp","images/inicio-f-gta-vi.webp":"image/webp","images/inicio-f-el-rush.webp":"image/webp", // fundos do carrossel do início (30 Dez 2026)
"images/inicio-campeonatos.webp":"image/webp",
  "images/podio-mediador.webp":"image/webp",
  "images/jogo-el-rush-placa.webp":"image/webp","images/jogo-fortnite-placa.webp":"image/webp","images/jogo-gta-vi-placa.webp":"image/webp","images/jogo-superhero-placa.webp":"image/webp",
  "images/valendo-lobby-bg.webp":"image/webp",
  // Partida Valendo de cada jogo (2 Jan 2027): cartão da tela do jogo (da capa jogo-<id>) e, só no GTA VI, 5 personagens
  "images/pv-gta-vi-1.webp":"image/webp","images/pv-gta-vi-2.webp":"image/webp","images/pv-gta-vi-3.webp":"image/webp","images/pv-gta-vi-4.webp":"image/webp","images/pv-gta-vi-5.webp":"image/webp",
  "images/pv-fate-trigger-modulo.webp":"image/webp","images/pv-fate-trigger-modulo-p.webp":"image/webp","images/pv-valorant-modulo.webp":"image/webp","images/pv-valorant-modulo-p.webp":"image/webp","images/pv-superhero-modulo.webp":"image/webp","images/pv-superhero-modulo-p.webp":"image/webp","images/pv-gta-vi-modulo.webp":"image/webp","images/pv-gta-vi-modulo-p.webp":"image/webp","images/pv-free-fire-modulo.webp":"image/webp","images/pv-free-fire-modulo-p.webp":"image/webp","images/pv-fortnite-modulo.webp":"image/webp","images/pv-fortnite-modulo-p.webp":"image/webp",
  // peças do cenário vivo do lobby (30 Dez 2026): folhas, poeira, névoa e raios, já desfocadas
  "images/valendo-v1.webp":"image/webp","images/valendo-v1-m.webp":"image/webp","images/valendo-v2.webp":"image/webp","images/valendo-v2-m.webp":"image/webp","images/valendo-v3.webp":"image/webp","images/valendo-v3-m.webp":"image/webp","images/valendo-v4.webp":"image/webp","images/valendo-v4-m.webp":"image/webp","images/valendo-v5.webp":"image/webp","images/valendo-v5-m.webp":"image/webp", // vento nos personagens (30 Dez 2026)
  // Personagens dos cartões da sala do time (recortes das imagens de entrada de cada jogo).
  "images/sala-free-fire-1.webp":"image/webp",
  "images/sala-free-fire-2.webp":"image/webp",
  "images/sala-free-fire-3.webp":"image/webp",
  "images/sala-free-fire-4.webp":"image/webp",
  "images/sala-valorant-1.webp":"image/webp",
  "images/sala-valorant-2.webp":"image/webp",
  "images/sala-valorant-3.webp":"image/webp",
  "images/sala-valorant-4.webp":"image/webp",
  "images/sala-valorant-5.webp":"image/webp",
  "images/sala-fortnite-1.webp":"image/webp",
  "images/sala-fortnite-2.webp":"image/webp",
  "images/sala-fortnite-3.webp":"image/webp",
  "images/sala-fortnite-4.webp":"image/webp",
  "images/sala-fate-trigger-1.webp":"image/webp",
  "images/sala-fate-trigger-2.webp":"image/webp",
  "images/sala-fate-trigger-3.webp":"image/webp",
  "images/sala-fate-trigger-4.webp":"image/webp",
  "images/sala-superhero-1.webp":"image/webp",
  "images/sala-superhero-2.webp":"image/webp",
  "images/sala-superhero-3.webp":"image/webp",
  "images/sala-superhero-4.webp":"image/webp",
  "images/rank-sem.webp":"image/webp","images/rank-ferro.webp":"image/webp","images/rank-bronze.webp":"image/webp","images/rank-prata.webp":"image/webp","images/rank-esmeralda.webp":"image/webp","images/rank-diamante.webp":"image/webp","images/rank-imortal.webp":"image/webp","images/rank-radiante.webp":"image/webp",
  "images/diario-tiroteio.webp":"image/webp","images/diario-tiroteio-vidro.webp":"image/webp","images/diario-p1.webp":"image/webp","images/diario-p2.webp":"image/webp","images/diario-p3.webp":"image/webp","images/diario-p4.webp":"image/webp","images/diario-p5.webp":"image/webp",
  "images/valendo-p1.webp":"image/webp",
  "images/valendo-p2.webp":"image/webp",
  "images/valendo-p3.webp":"image/webp",
  "images/valendo-p4.webp":"image/webp",
  "images/valendo-p5.webp":"image/webp",
  "images/modulo-valendo-p.webp":"image/webp",
  "images/modulo-campeonatos-p.webp":"image/webp",
  "images/modulo-guildas-p.webp":"image/webp",
  "images/buraco-negro-roxo-poster.webp":"image/webp",
  "images/award-trophy.png":"image/png",
  // Logo do Hidra AC (anti-cheat), arte do dono (2026-12-02).
  "images/hidra-logo.webp":"image/webp",
  "images/hidra-logo-roxa.webp":"image/webp",
  "images/hidra-anticheater.webp":"image/webp",
  // Paineis de download do Discord oficial (dono, 2026-12-12): banner e simbolo de cada app.
  "images/painel-optimizer.webp":"image/webp",
  "images/launcher-hero.webp":"image/webp",
  "images/painel-optimizer-simbolo.webp":"image/webp",
  "images/painel-anticheat.webp":"image/webp",
  "images/painel-anticheat-simbolo.webp":"image/webp",
  "images/painel-core.webp":"image/webp",
  "images/painel-core-simbolo.webp":"image/webp",
  "images/hidra-emblema.webp":"image/webp",
  "images/hermes-logo.webp":"image/webp",
  "images/hidra-logo-pb.webp":"image/webp",
  "images/airdrop-cofre.webp":"image/webp",
  "images/airdrop-cofre.avif":"image/avif",
  // Molduras 3D da foto (animada e parada) e o palco da página das Box (Blender; 2 Jan 2027).
  "images/molduras/buraco.webp":"image/webp","images/molduras/buraco-p.webp":"image/webp",
  "images/molduras/diamante.webp":"image/webp","images/molduras/diamante-p.webp":"image/webp",
  "images/molduras/supernova.webp":"image/webp","images/molduras/supernova-p.webp":"image/webp",
  "images/molduras/coroa.webp":"image/webp","images/molduras/coroa-p.webp":"image/webp",
  "images/molduras/dragao.webp":"image/webp","images/molduras/dragao-p.webp":"image/webp",
  "images/molduras/cristal.webp":"image/webp","images/molduras/cristal-p.webp":"image/webp",
  "images/molduras/estilhaco.webp":"image/webp","images/molduras/estilhaco-p.webp":"image/webp",
  "images/molduras/horizonte.webp":"image/webp","images/molduras/horizonte-p.webp":"image/webp",
  "images/box-palco.webp":"image/webp",
  "images/caixa-comum.webp":"image/webp",
  "images/caixa-comum-abre.webp":"image/webp",
  "images/caixa-comum-luz.webp":"image/webp",
  "images/caixa-comum-p.webp":"image/webp",
  "images/caixa-rara.webp":"image/webp",
  "images/caixa-rara-abre.webp":"image/webp",
  "images/caixa-rara-luz.webp":"image/webp",
  "images/caixa-rara-p.webp":"image/webp",
  "images/caixa-epica.webp":"image/webp",
  "images/caixa-epica-abre.webp":"image/webp",
  "images/caixa-epica-luz.webp":"image/webp",
  "images/caixa-epica-p.webp":"image/webp",
  "images/caixa-lendaria.webp":"image/webp",
  "images/caixa-lendaria-abre.webp":"image/webp",
  "images/caixa-lendaria-luz.webp":"image/webp",
  "images/caixa-lendaria-p.webp":"image/webp",
  "images/caixa-singularidade.webp":"image/webp",
  "images/caixa-singularidade-abre.webp":"image/webp",
  "images/caixa-singularidade-luz.webp":"image/webp",
  "images/caixa-singularidade-p.webp":"image/webp",
  "images/award-medal.png":"image/png",
  "images/player-award-mvp.png":"image/png",
  "images/player-award-sup.png":"image/png",
  "images/player-award-america-2027.png":"image/png",
  "images/player-award-legend.png":"image/png",
  // Os mesmos selos em WebP (256 px = tamanho do PNG; 192 px para tela 1x/2x). O perfil usa estes pelo srcset.
  "images/award-trophy.webp":"image/webp",
  "images/award-trophy-192.webp":"image/webp",
  "images/award-medal.webp":"image/webp",
  "images/award-medal-192.webp":"image/webp",
  "images/player-award-america-2027.webp":"image/webp",
  "images/player-award-america-2027-192.webp":"image/webp",
  "images/player-award-sup.webp":"image/webp",
  "images/player-award-sup-192.webp":"image/webp",
  "images/player-award-mvp.webp":"image/webp",
  "images/player-award-mvp-192.webp":"image/webp",
  "images/player-award-legend.webp":"image/webp",
  "images/player-award-legend-192.webp":"image/webp",
  // Fotos dos cards "Como você vai entrar?" (geradas no ChatGPT do dono, 2026-12-01).
  "images/entrada-free-fire-criar.webp":"image/webp",
  "images/entrada-free-fire-salvo.webp":"image/webp",
  "images/entrada-free-fire-codigo.webp":"image/webp",
  "images/entrada-valorant-criar.webp":"image/webp",
  "images/entrada-valorant-salvo.webp":"image/webp",
  "images/entrada-valorant-codigo.webp":"image/webp",
  "images/entrada-fortnite-criar.webp":"image/webp",
  "images/entrada-fortnite-salvo.webp":"image/webp",
  "images/entrada-fortnite-codigo.webp":"image/webp",
  "images/entrada-fate-trigger-criar.webp":"image/webp",
  "images/entrada-fate-trigger-salvo.webp":"image/webp",
  "images/entrada-fate-trigger-codigo.webp":"image/webp",
  "images/entrada-superhero-criar.webp":"image/webp",
  "images/entrada-superhero-salvo.webp":"image/webp",
  "images/entrada-superhero-codigo.webp":"image/webp",
  // Imagem de cada tipo de campeonato por jogo (geradas no ChatGPT do dono, 2026-12-01).
  "images/tipo-fate-trigger-contra-squad.webp":"image/webp",
  "images/tipo-fate-trigger-convite.webp":"image/webp",
  "images/tipo-fate-trigger-eliminatoria.webp":"image/webp",
  "images/tipo-fate-trigger-liga.webp":"image/webp",
  "images/tipo-fate-trigger-quedas.webp":"image/webp",
  "images/tipo-fate-trigger-relampago.webp":"image/webp",
  "images/tipo-fate-trigger-treino.webp":"image/webp",
  "images/tipo-fortnite-contra-squad.webp":"image/webp",
  "images/tipo-fortnite-convite.webp":"image/webp",
  "images/tipo-fortnite-eliminatoria.webp":"image/webp",
  "images/tipo-fortnite-liga.webp":"image/webp",
  "images/tipo-fortnite-quedas.webp":"image/webp",
  "images/tipo-fortnite-relampago.webp":"image/webp",
  "images/tipo-fortnite-treino.webp":"image/webp",
  "images/tipo-free-fire-contra-squad.webp":"image/webp",
  "images/tipo-free-fire-convite.webp":"image/webp",
  "images/tipo-free-fire-eliminatoria.webp":"image/webp",
  "images/tipo-free-fire-liga.webp":"image/webp",
  "images/tipo-free-fire-quedas.webp":"image/webp",
  "images/tipo-free-fire-relampago.webp":"image/webp",
  "images/tipo-free-fire-treino.webp":"image/webp",
  "images/tipo-superhero-contra-squad.webp":"image/webp",
  "images/tipo-superhero-eliminatoria.webp":"image/webp",
  "images/tipo-superhero-liga.webp":"image/webp",
  "images/tipo-superhero-quedas.webp":"image/webp",
  "images/tipo-superhero-relampago.webp":"image/webp",
  "images/tipo-superhero-treino.webp":"image/webp",
  "images/tipo-valorant-convite.webp":"image/webp",
  "images/tipo-valorant-duelo.webp":"image/webp",
  "images/tipo-valorant-eliminatoria.webp":"image/webp",
  "images/tipo-valorant-liga.webp":"image/webp",
  "images/tipo-valorant-relampago.webp":"image/webp",
  "images/tipo-valorant-treino.webp":"image/webp",
  "images/jogo-fate-trigger.webp":"image/webp",
  "images/jogo-valorant.webp":"image/webp",
  "images/vct-champions-istanbul.jpg":"image/jpeg",
  "images/campeonato-banner.webp":"image/webp",
  "images/campeonato-trofeu.webp":"image/webp",
  "images/jogo-superhero.webp":"image/webp",
  "images/jogo-gta-vi.webp":"image/webp",
  "images/jogo-free-fire.webp":"image/webp",
  "images/jogo-fortnite.webp":"image/webp",
  "images/jogo-capa-hero.webp":"image/webp",
  "images/jogo-fate-trigger-chip.webp":"image/webp",
  "images/jogo-valorant-chip.webp":"image/webp",
  "images/jogo-superhero-chip.webp":"image/webp",
  "images/jogo-gta-vi-chip.webp":"image/webp",
  "images/jogo-free-fire-chip.webp":"image/webp",
  "images/jogo-fortnite-chip.webp":"image/webp",
  "images/jogo-capa-hero-chip.webp":"image/webp",
  "images/jogo-fate-trigger-thumb.webp":"image/webp",
  "images/jogo-valorant-thumb.webp":"image/webp",
  "images/jogo-superhero-thumb.webp":"image/webp",
  "images/jogo-gta-vi-thumb.webp":"image/webp",
  "images/jogo-free-fire-thumb.webp":"image/webp",
  "images/jogo-fortnite-thumb.webp":"image/webp",
  "images/jogo-capa-hero-thumb.webp":"image/webp",
  "images/p3ninha-logo.webp":"image/webp",
  "images/noping-logo.webp":"image/webp",
  "images/noping-icone.webp":"image/webp",
  "images/loja/kit-masc-preto-1.webp":"image/webp",
  "images/loja/kit-masc-branco-1.webp":"image/webp",
  "images/loja/kit-casaco-masc-1.webp":"image/webp",
  "images/loja/kit-casaco-masc-2.webp":"image/webp",
  "images/loja/kit-casaco-fem-1.webp":"image/webp",
  "images/loja/kit-casaco-fem-2.webp":"image/webp",
  "images/loja/kit-casaco-fem-3.webp":"image/webp",
  "images/loja/kit-fem-branco-1.webp":"image/webp",
  "images/loja/garrafa-1.webp":"image/webp",
  "images/loja/mochila-1.webp":"image/webp",
  // As mesmas fotos com 512 px de largura (só reduzidas, sem recorte): o card da grade no celular tem ~170 px,
  // então 512 px ainda cobre tela 3x. O navegador escolhe pelo srcset; tela maior continua com a de 768.
  "images/loja/kit-masc-preto-1-512.webp":"image/webp",
  "images/loja/kit-masc-branco-1-512.webp":"image/webp",
  "images/loja/kit-casaco-masc-1-512.webp":"image/webp",
  "images/loja/kit-casaco-masc-2-512.webp":"image/webp",
  "images/loja/kit-casaco-fem-1-512.webp":"image/webp",
  "images/loja/kit-casaco-fem-2-512.webp":"image/webp",
  "images/loja/kit-casaco-fem-3-512.webp":"image/webp",
  "images/loja/kit-fem-branco-1-512.webp":"image/webp",
  "images/loja/garrafa-1-512.webp":"image/webp",
  "images/loja/mochila-1-512.webp":"image/webp",
  "images/cursor-p3ninha.png":"image/png",
  // Hermes Optimizer (otimizador da BLACK HOLE) no destaque da loja e cursor de raio roxo (dono, 2026-12-03).
  "images/hermes-icone.webp":"image/webp",
  "images/home-hermes.webp":"image/webp",
  // Prévia de link (WhatsApp, Discord, Google) da página /hermes: 1200x630 em JPG, que todo app aceita (2026-12-06).
  "images/og-hermes.jpg":"image/jpeg",
  "images/cursor-raio.png":"image/png",
  "images/icone-blackhole-64.png":"image/png",
  "images/icone-blackhole-192.png":"image/png",
  "images/heroi-fate-trigger.webp":"image/webp",
  "images/heroi-valorant.webp":"image/webp",
  "images/central-trofeu.webp":"image/webp", // banner da central do campeonato (2026-12-02)
  "images/card-trofeu.webp":"image/webp", // troféu do cartão na página do jogo (2026-12-02)
  "images/suporte-banner.webp":"image/webp", // banner do painel de tickets no Discord de suporte (2026-12-12)
  "images/heroi-superhero.webp":"image/webp",
  "images/heroi-gta-vi.webp":"image/webp",
  "images/heroi-free-fire.webp":"image/webp",
  "images/heroi-fortnite.webp":"image/webp",
  "images/heroi-capa-hero.webp":"image/webp",
  "images/heroi-fate-trigger-m.webp":"image/webp",
  "images/heroi-valorant-m.webp":"image/webp",
  "images/heroi-superhero-m.webp":"image/webp",
  "images/heroi-gta-vi-m.webp":"image/webp",
  // Tela de login, variante em vídeo (buraco negro do Kairogen). Ver components/login.js.
  // Vídeos e GIF continuam publicados (o GIF pode estar em posts do Discord), mas saem do disco, sem ficar na RAM.
  "media/blackhole-login.mp4":"video/mp4",
  "media/void-celular.mp4":"video/mp4",
  "media/box-singularidade.mp4":"video/mp4",
  "images/void-celular.webp":"image/webp",
  "media/buraco-negro-roxo.webm":"video/webm",
  "media/buraco-negro-roxo.mp4":"video/mp4",
  // Subida de rank com filme próprio. Ver web/ui/elo.js.
  "media/diario-tiroteio.mp4":"video/mp4","media/diario-abertura.mp4":"video/mp4","media/subida-ferro.mp4":"video/mp4","media/subida-bronze.mp4":"video/mp4","media/subida-prata.mp4":"video/mp4","media/subida-esmeralda.mp4":"video/mp4","media/subida-diamante.mp4":"video/mp4","media/subida-imortal.mp4":"video/mp4","media/subida-radiante.mp4":"video/mp4",
  "media/blackhole-campeonato.gif":"image/gif",
  // Troféu oficial (arte do dono), usado no painel de campeonato da página do jogo.
  "media/trofeu-blackhole.webp":"image/webp",
  // O mesmo troféu com 416 px (só reduzido): tela 3x do celular e PC comum. Ver web/components/trofeu.js.
  "media/trofeu-blackhole-416.webp":"image/webp",
  "vendor/phosphor/discord-logo.svg":"image/svg+xml",
  "vendor/phosphor/youtube-logo.svg":"image/svg+xml",
  "vendor/phosphor/tiktok-logo.svg":"image/svg+xml",
  "vendor/phosphor/twitch-logo.svg":"image/svg+xml",
  "vendor/phosphor/instagram-logo.svg":"image/svg+xml",
  "vendor/phosphor/broadcast.svg":"image/svg+xml",
  "vendor/phosphor/lock-key.svg":"image/svg+xml",
  "vendor/phosphor/arrow-right.svg":"image/svg+xml",
  "vendor/phosphor/shield-check.svg":"image/svg+xml",
  "vendor/phosphor/house.svg":"image/svg+xml",
  "vendor/phosphor/game-controller.svg":"image/svg+xml",
  "vendor/phosphor/users-three.svg":"image/svg+xml",
  "vendor/phosphor/trophy.svg":"image/svg+xml",
  "vendor/phosphor/copy.svg":"image/svg+xml",
  "vendor/phosphor/gear-six.svg":"image/svg+xml",
  "vendor/phosphor/medal.svg":"image/svg+xml",
  "vendor/phosphor/share-network.svg":"image/svg+xml",
  "vendor/phosphor/arrow-left.svg":"image/svg+xml",
  "vendor/phosphor/arrow-up-right.svg":"image/svg+xml",
  "vendor/phosphor/link.svg":"image/svg+xml",
  "vendor/phosphor/plus.svg":"image/svg+xml",
  "vendor/phosphor/sign-out.svg":"image/svg+xml",
  "fonts/archivo-latin.woff2":"font/woff2",
  // Terceiros, versão fixa. Ver web/vendor/VENDOR.md.
  "vendor/gsap.min.js":JS,
  "vendor/ScrollTrigger.min.js":JS,
  "vendor/lenis.min.js":JS,
  "vendor/three.module.min.js":JS,
  "vendor/three.core.min.js":JS
});
const files=new Map();
// Mídia grande (vídeo e GIF) não fica em memória: o hash sai do arquivo no boot e cada pedido lê do disco.
// CSS, JS, SVG e as imagens pequenas continuam em memória (reescrita de ?v e compressão dependem disso).
const FROM_DISK=new Set(["video/mp4","video/webm","image/gif"]);
/*
 * CSS sai sem comentários e sem o recuo do começo das linhas (2026-12-14): ~19% a menos em brotli. Os arquivos
 * em web/ continuam comentados. Não mexe em espaço dentro da linha (quebraria "a :hover" e calc()) e a quebra de
 * linha fica, então um seletor partido em duas linhas continua separado. Nenhum CSS tem "/*" dentro de texto ou
 * url() (conferido em test/css-recortes.test.js).
 */
function stripCssComments(buffer){
  return Buffer.from(buffer.toString("utf8").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\n\s+/g,"\n").replace(/\n{2,}/g,"\n"));
}
// Dentro de um CSS, url("/fonts/x.woff2") vira url("/fonts/x.woff2?v=<hash>") para
// que a fonte também tenha cache longo. Só arquivos da lista acima são reescritos.
function versionCssUrls(buffer){
  return Buffer.from(buffer.toString("utf8").replace(/url\((["']?)(\/[^"')?#]+)\1\)/g,(whole,quote,target)=>{
    const entry=files.get(target);
    return entry?`url("${target}?v=${entry.revision}")`:whole;
  }));
}
/*
 * Módulos ES: import/export estático (`from "./x.js"`, `import "./x.js"`) e import()
 * com caminho RELATIVO para outro .js da lista ganham ?v=<hash do destino>. Assim
 * three.module/three.core também saem com cache imutável. Só casa especificador logo
 * depois de `from`/`import`, e só reescreve se o destino for um JS da lista branca.
 * Formatos reais: `import * as THREE from "../vendor/three.module.min.js"` e,
 * minificado, `export{...}from"./three.core.min.js"`.
 */
const MODULE_SPECIFIER=/(\bimport\s*\(\s*|\bimport\s*|(?:^|[\s}*])from\s*)(["'])(\.{1,2}\/[^"'?#\s\\]+\.js)\2/gm;
function moduleTarget(file,specifier){
  const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),specifier));
  return !target.startsWith("../")&&PUBLIC_FILES[target]===JS?target:null;
}
const loading=new Set();
/** Carrega um arquivo da lista; um JS só fica pronto depois dos módulos que ele importa. */
function load(file){
  if(files.has("/"+file))return files.get("/"+file);
  const type=PUBLIC_FILES[file];
  let buffer=fs.readFileSync(path.join(__dirname,"..","web",file));
  const imports=[];
  if(type===CSS)buffer=stripCssComments(versionCssUrls(buffer));
  else if(type===JS){
    loading.add(file);
    const source=buffer.toString("utf8");
    const rewritten=source.replace(MODULE_SPECIFIER,(whole,lead,quote,specifier)=>{
      const target=moduleTarget(file,specifier);
      // Ciclo de imports: sem hash possível, o especificador fica como está (cai no 304 por ETag).
      if(!target||loading.has(target))return whole;
      const dep=load(target);
      if(!imports.includes(target))imports.push(target);
      return lead+quote+specifier+"?v="+dep.revision+quote;
    });
    loading.delete(file);
    if(rewritten!==source)buffer=Buffer.from(rewritten);
  }
  const fromDisk=FROM_DISK.has(type);
  const entry={
    type,content:fromDisk?null:buffer,imports,
    ...(fromDisk?{file:path.join(__dirname,"..","web",file),size:buffer.length,mtimeMs:fs.statSync(path.join(__dirname,"..","web",file)).mtimeMs}:{}),
    // Hash do conteúdo JÁ reescrito: mudou um módulo importado, muda o hash de quem importa.
    revision:crypto.createHash("sha256").update(buffer).digest("hex").slice(0,16),
    // woff2 já é comprimido; arquivos minúsculos não compensam.
    compressible:!["font/woff2","image/png","image/gif","image/webp","video/mp4","video/webm","audio/mpeg"].includes(type)&&buffer.length>1024,
    encoded:new Map(),pending:new Map()
  };
  files.set("/"+file,entry);
  return entry;
}
// CSS por último: ele pode referenciar os demais arquivos.
const ordered=Object.entries(PUBLIC_FILES).sort(([,a],[,b])=>(a===CSS)-(b===CSS));
for(const [file] of ordered)load(file);
function assetUrl(file){
  const entry=files.get("/"+String(file).replace(/^\//,""));
  if(!entry)throw new Error("Arquivo público não autorizado.");
  return "/"+file.replace(/^\//,"")+"?v="+entry.revision;
}
/**
 * URLs versionadas que um módulo ES importa, direta ou indiretamente (sem repetir,
 * sem o próprio módulo). Ex.: motion/blackhole.js -> three.module, three.core.
 */
function modulePreloads(file){
  const seen=new Set(),out=[];
  const walk=name=>{
    const entry=files.get("/"+String(name).replace(/^\//,""));
    if(!entry)throw new Error("Arquivo público não autorizado.");
    for(const dep of entry.imports){
      if(seen.has(dep))continue;
      seen.add(dep);
      out.push(assetUrl(dep));
      walk(dep);
    }
  };
  walk(file);
  return out;
}
/*
 * Compressão: brotli no nível máximo (11) e gzip 9, uma vez por arquivo, guardados em
 * memória — nunca por requisição. O brotli 11 custa ~1,7 s de CPU para todo o CSS+JS,
 * então roda fora da thread principal (pool do libuv) e não atrasa o boot: a primeira
 * requisição de asset dispara o preparo de todos; quem chega antes do arquivo ficar
 * pronto espera o mesmo trabalho (sem recomprimir).
 */
const BROTLI_OPTIONS=size=>({params:{[zlib.constants.BROTLI_PARAM_QUALITY]:zlib.constants.BROTLI_MAX_QUALITY,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:size}});
function encodeAsync(entry,encoding){
  if(entry.encoded.has(encoding))return Promise.resolve(entry.encoded.get(encoding));
  if(!entry.pending.has(encoding)){
    entry.pending.set(encoding,new Promise((resolve,reject)=>{
      const done=(error,body)=>{
        entry.pending.delete(encoding);
        if(error)return reject(error);
        entry.encoded.set(encoding,body);
        resolve(body);
      };
      if(encoding==="br")zlib.brotliCompress(entry.content,BROTLI_OPTIONS(entry.content.length),done);
      else zlib.gzip(entry.content,{level:9},done);
    }));
  }
  return entry.pending.get(encoding);
}
let warmed=false;
function warmCompression(){
  if(warmed)return;
  warmed=true;
  for(const entry of files.values())if(entry.compressible)encodeAsync(entry,"br").catch(()=>{});
}
function pickEncoding(header){
  const accepted=String(header||"").toLowerCase().split(",").map(part=>part.trim().split(";"));
  const allows=name=>accepted.some(([token,q])=>token===name&&!/^q=0(\.0+)?$/.test((q||"").trim()));
  return allows("br")?"br":allows("gzip")?"gzip":null;
}
function serveAsset(req,res,pathname,searchParams,send){
  if(req.method!=="GET"&&req.method!=="HEAD")return false;
  const entry=files.get(pathname);
  if(!entry)return false;
  const isVersioned=searchParams.get("v")===entry.revision;
  const etag='"'+entry.revision+'"';
  const headers={
    "Cache-Control":isVersioned?"public, max-age=31536000, immutable":"no-cache, must-revalidate",
    "ETag":etag,
    "X-Content-Type-Options":"nosniff"
  };
  if(entry.compressible)headers.Vary="Accept-Encoding";
  // Quem pede sem ?v (link antigo, cache de CDN) ainda recebe 304 por ETag.
  if(String(req.headers["if-none-match"]||"").split(",").some(tag=>tag.trim().replace(/^W\//,"")===etag)){
    send(res,304,"",entry.type,headers);
    return true;
  }
  if(!entry.content)return streamFromDisk(req,res,entry,headers,send);
  const encoding=entry.compressible?pickEncoding(req.headers["accept-encoding"]):null;
  if(entry.compressible)warmCompression();
  if(!encoding){
    send(res,200,req.method==="HEAD"?"":entry.content,entry.type,headers);
    return true;
  }
  headers["Content-Encoding"]=encoding;
  const ready=entry.encoded.get(encoding);
  if(ready){
    send(res,200,req.method==="HEAD"?"":ready,entry.type,headers);
    return true;
  }
  // A versão máxima ainda está sendo preparada (só logo depois do boot): ninguém espera por
  // ela. Esta resposta sai já com uma compressão rápida (milissegundos) e a máxima termina
  // em segundo plano, valendo para as próximas requisições.
  encodeAsync(entry,encoding).catch(()=>{});
  let quick;
  try{
    quick=encoding==="br"
      ?zlib.brotliCompressSync(entry.content,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:5,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:entry.content.length}})
      :zlib.gzipSync(entry.content,{level:6});
  }catch{
    // Falha rara na compressão: entrega o arquivo sem codificação.
    delete headers["Content-Encoding"];
    send(res,200,req.method==="HEAD"?"":entry.content,entry.type,headers);
    return true;
  }
  // A compressão rápida é pior que a máxima: não pode ficar guardada por 1 ano no Cloudflare nem no navegador.
  // Sem cache, o próximo pedido já pega a versão máxima, essa sim imutável.
  headers["Cache-Control"]="no-store";
  send(res,200,req.method==="HEAD"?"":quick,entry.type,headers);
  return true;
}
/*
 * Vídeo/GIF trocado em disco sem reiniciar (file write na Square antes do restart): tamanho e hash do boot já
 * não valem. Nesse intervalo a resposta sai sem Content-Length (chunked), sem ETag e com no-store, para os bytes
 * novos não ficarem em cache imutável com o ?v antigo. Depois do restart tudo volta ao normal.
 */
function diskHeaders(entry,headers,stat){
  if(stat&&stat.size===entry.size&&stat.mtimeMs===entry.mtimeMs)return {...headers,"Content-Length":String(entry.size)};
  const changed={...headers,"Cache-Control":"no-store"};
  delete changed.ETag;
  return changed;
}
/** Um pedaço do arquivo ("bytes=a-b"): o Safari do iPhone só toca vídeo se o site souber mandar em pedaços. */
function pedaco(req,entry,stat){
  if(!stat||stat.size!==entry.size||stat.mtimeMs!==entry.mtimeMs||req.headers["if-range"]&&req.headers["if-range"]!=='"'+entry.revision+'"')return null;
  const m=/^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(req.headers.range||""));if(!m||(!m[1]&&!m[2]))return null;
  const fim=entry.size-1,a=m[1]?Number(m[1]):Math.max(0,entry.size-Number(m[2])),z=m[1]&&m[2]?Math.min(Number(m[2]),fim):fim;
  return a<=z?{start:a,end:z}:null; // pedido sem sentido: manda o arquivo inteiro
}
/** Vídeo/GIF: mesmos cabeçalhos de sempre (send), corpo lido do disco aos pedaços. */
function streamFromDisk(req,res,entry,headers,send){
  if(req.method==="HEAD"){
    fs.stat(entry.file,(error,stat)=>{
      if(error)return send(res,500,"",entry.type,{"Cache-Control":"no-store"});
      send(res,200,"",entry.type,diskHeaders(entry,headers,stat));
    });
    return true;
  }
  let stat0=null;try{stat0=fs.statSync(entry.file);}catch{}
  const parte=pedaco(req,entry,stat0);
  const stream=fs.createReadStream(entry.file,parte||{});
  const fail=()=>{
    if(res.headersSent)return res.destroy();
    send(res,500,"",entry.type,{"Cache-Control":"no-store"});
  };
  stream.once("error",fail);
  stream.once("open",fd=>{
    // Confere o arquivo aberto (o mesmo que vai ser lido), não o caminho.
    fs.fstat(fd,(error,stat)=>{
      if(error){stream.destroy();return fail();}
      // send() escreve os cabeçalhos (segurança inclusa) e chama end(""); esse end vira o envio do arquivo.
      const end=res.end;
      res.end=function(){res.end=end;stream.pipe(res);return res;};
      const h={...diskHeaders(entry,headers,stat),"Accept-Ranges":"bytes"};
      if(parte)Object.assign(h,{"Content-Length":String(parte.end-parte.start+1),"Content-Range":`bytes ${parte.start}-${parte.end}/${entry.size}`});
      send(res,parte?206:200,"",entry.type,h);
    });
  });
  res.once("close",()=>stream.destroy());
  return true;
}
module.exports={assetUrl,modulePreloads,serveAsset};
