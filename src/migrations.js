"use strict";
/*
 * Migrações versionadas do banco (Plano Mestre, Fase 1).
 *
 * Regras:
 *  - SOMENTE aditivas: criar tabela, adicionar coluna, criar índice.
 *    Nunca DROP, nunca reconstruir tabela com dados reais.
 *  - Uma migração publicada nunca é editada; correções entram como nova versão.
 *  - Cada migração roda em transação: ou aplica inteira, ou não aplica.
 *
 * O esquema anterior a este arquivo (schema.sql + ensureColumn em store.js +
 * tabelas de community.js) é a "linha de base" e continua sendo garantido por
 * aqueles módulos. Tudo que for novo entra aqui.
 */
const MIGRATIONS=Object.freeze([
  {
    version:1,
    name:"player_profiles",
    // Perfil competitivo por jogo, separado da conta Discord: a mesma pessoa
    // pode ter apelido, ID e região diferentes em cada modalidade.
    // game_id é validado no código (src/games.js) para que adicionar um jogo
    // não exija alterar uma constraint do banco.
    up:db=>db.exec(`CREATE TABLE player_profiles (
      discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id) ON DELETE CASCADE,
      game_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      ingame_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(discord_id,game_id)
    );
    CREATE INDEX player_profiles_by_game ON player_profiles(game_id,nickname COLLATE NOCASE);`)
  },
  {
    version:2,
    name:"indices_de_relacionamento",
    // Consultas de perfil/histórico percorrem estes relacionamentos.
    up:db=>db.exec(`CREATE INDEX IF NOT EXISTS registrations_by_guild ON registrations(esports_guild_id);
    CREATE INDEX IF NOT EXISTS players_by_registration ON players(registration_id);
    CREATE INDEX IF NOT EXISTS matches_by_registration ON matches(registration_id);
    CREATE INDEX IF NOT EXISTS player_match_stats_by_player ON player_match_stats(player_id);`)
  },
  {
    version:3,
    name:"oauth_return_to",
    // Fase 3: guarda, junto do state do OAuth, a página interna para onde a
    // pessoa volta depois de entrar. O valor é validado antes de gravar e ao ler.
    up:db=>db.exec("ALTER TABLE oauth_login_states ADD COLUMN return_to TEXT")
  },
  {
    version:4,
    name:"loja_otimizador",
    // Fase 10: loja do Otimizador. O CÓDIGO não é guardado pronto — ele é
    // gerado SÓ quando o pagamento é confirmado (pelo webhook autêntico), é de
    // uso único e preso ao pedido. Guardamos apenas o HASH do código, nunca o
    // texto. UNIQUE(order_id) em license_codes garante um código por pedido
    // (idempotência contra webhook repetido).
    up:db=>db.exec(`CREATE TABLE products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK(price_cents >= 0 AND price_cents <= 10000000),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','refunded','cancelled')),
      price_cents INTEGER NOT NULL,
      payment_id TEXT UNIQUE,
      checkout_url TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      paid_at TEXT
    );
    CREATE INDEX orders_by_account ON orders(discord_id,id);
    CREATE TABLE license_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      code_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','used','revoked')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      redeemed_at TEXT,
      redeemed_by TEXT
    );`)
  },
  {
    version:5,
    name:"perfil_ficha_redes",
    // Ficha pública do jogador: idade (data de nascimento), títulos e redes sociais.
    // Guardado como JSON validado no código (community.updateFicha). A leitura em
    // community.account() devolve account.profile já como objeto. Coluna aditiva,
    // com default '{}' para contas existentes.
    up:db=>db.exec("ALTER TABLE user_accounts ADD COLUMN profile_json TEXT NOT NULL DEFAULT '{}'")
  },
  {
    version:6,
    name:"loja_categoria",
    // Loja por categorias: otimizador | item | moeda. Aditiva, default
    // 'otimizador' — todo produto existente é do Otimizador. A categoria só
    // organiza a vitrine; itens e moedas ficam "Em breve" até a entrega existir.
    up:db=>db.exec("ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT 'otimizador'")
  },
  {
    version:7,
    name:"guildas_identidade_cargos_convites",
    // Preserva os hashes existentes como convites revogáveis. Assim, revogar um
    // convite legado nunca o reativa por uma consulta alternativa a invite_hash.
    up:db=>db.exec(`ALTER TABLE esports_guilds ADD COLUMN logo_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE esports_guild_members ADD COLUMN custom_role TEXT NOT NULL DEFAULT '';
    ALTER TABLE esports_guild_members ADD COLUMN is_staff INTEGER NOT NULL DEFAULT 0 CHECK(is_staff IN (0,1));
    CREATE TABLE esports_guild_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id INTEGER NOT NULL REFERENCES esports_guilds(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT,
      max_uses INTEGER CHECK(max_uses IS NULL OR max_uses=1),
      uses INTEGER NOT NULL DEFAULT 0 CHECK(uses>=0),
      revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
    );
    CREATE INDEX esports_guild_invites_by_guild ON esports_guild_invites(guild_id);
    INSERT INTO esports_guild_invites(guild_id,code_hash,created_by)
      SELECT id,invite_hash,owner_discord_id FROM esports_guilds;`)
  },
  {
    version:8,
    name:"player_profile_photo",
    // Referência pública da foto específica daquele jogo. A validação de URL e
    // dos arquivos ocorre em profiles.js e player-profile-uploads.js.
    up:db=>db.exec("ALTER TABLE player_profiles ADD COLUMN photo_url TEXT NOT NULL DEFAULT ''")
  },
  {
    version:9,
    name:"guildas_grupos_code_vibe_streamers",
    // Grupo visual do integrante na página da guilda: '' = Membros,
    // 'code_vibe' = CODE VIBE, 'streamer' = Streamers. Liderança/Staff segue em is_staff.
    up:db=>db.exec("ALTER TABLE esports_guild_members ADD COLUMN member_group TEXT NOT NULL DEFAULT '' CHECK(member_group IN ('','code_vibe','streamer'))")
  },
  {
    version:10,
    name:"guildas_pedidos_de_entrada",
    // "Desejo entrar": o visitante preenche um formulário e o líder aceita ou recusa.
    // Só um pedido pendente por pessoa em cada guilda (índice parcial).
    up:db=>db.exec(`CREATE TABLE esports_guild_join_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        nickname TEXT NOT NULL,
        play_role TEXT NOT NULL DEFAULT '',
        schedule TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','cancelled')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TEXT,
        decided_by TEXT
      );
      CREATE UNIQUE INDEX idx_guild_join_requests_pending ON esports_guild_join_requests(guild_id,discord_id) WHERE status='pending';
      CREATE INDEX idx_guild_join_requests_user ON esports_guild_join_requests(discord_id,status);`)
  },
  {
    version:11,
    name:"painel_so_dono_do_servidor",
    // 2026-11-20: o painel abria para qualquer cargo com "Gerenciar servidor". A regra mudou
    // (só dono do servidor / ADMIN_DISCORD_IDS); aqui caem os acessos de painel já abertos.
    // A organização entra de novo por /admin/login; ninguém perde a conta nem o login comum.
    up:db=>db.exec("UPDATE account_sessions SET is_admin=0,admin_expires_at=0 WHERE is_admin=1")
  },
  {
    version:12,
    name:"guildas_modo_de_entrada",
    // 2026-11-23: o líder escolhe como novos jogadores entram:
    //   'request' (padrão, igual a antes): "Desejo entrar" e o líder aceita ou recusa;
    //   'invite': só com convite, sem botão de pedido;
    //   'open': pública, qualquer pessoa logada entra na hora.
    // O padrão é 'request' para nenhuma guilda existente mudar de comportamento.
    up:db=>db.exec("ALTER TABLE esports_guilds ADD COLUMN join_mode TEXT NOT NULL DEFAULT 'request' CHECK(join_mode IN ('invite','request','open'))")
  },
  {
    version:13,
    name:"guilda_nome_tag_unico_por_jogo",
    // 2026-11-23: nome e TAG eram únicos no site inteiro, o que impedia a mesma organização
    // (ex.: "BLACK HOLE" / "AC") de ter guilda em jogos diferentes. Passam a ser únicos POR JOGO.
    // Como a unicidade era de coluna (índice automático que não dá para apagar), recria a tabela.
    up:db=>db.exec(`CREATE TABLE esports_guilds_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
        name TEXT NOT NULL COLLATE NOCASE,
        tag TEXT NOT NULL COLLATE NOCASE,
        description TEXT NOT NULL DEFAULT '',
        invite_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        game_id TEXT NOT NULL DEFAULT 'legacy',
        logo_url TEXT NOT NULL DEFAULT '',
        join_mode TEXT NOT NULL DEFAULT 'request' CHECK(join_mode IN ('invite','request','open'))
      );
      INSERT INTO esports_guilds_new (id,owner_discord_id,name,tag,description,invite_hash,created_at,game_id,logo_url,join_mode)
        SELECT id,owner_discord_id,name,tag,description,invite_hash,created_at,game_id,logo_url,join_mode FROM esports_guilds;
      DROP TABLE esports_guilds;
      ALTER TABLE esports_guilds_new RENAME TO esports_guilds;
      CREATE INDEX esports_guilds_by_game ON esports_guilds(game_id);
      CREATE UNIQUE INDEX esports_guilds_game_name ON esports_guilds(game_id,name COLLATE NOCASE);
      CREATE UNIQUE INDEX esports_guilds_game_tag ON esports_guilds(game_id,tag COLLATE NOCASE);`)
  },
  {
    version:14,
    name:"encerrar_campeonatos_existentes",
    // 2026-11-23: a pedido do dono, nenhum campeonato deve ficar no ar. Todos os campeonatos
    // existentes (rascunho, abertos ou encerrados) passam a 'cancelled', some da página do jogo
    // (a vitrine esconde draft e cancelled). NÃO apaga nada: inscrições, partidas e finais
    // homologadas continuam no banco; é só o estado que muda, dá para reverter depois.
    // Roda uma única vez; campeonatos criados depois disto não são afetados.
    up:db=>db.exec("UPDATE tournaments SET status='cancelled' WHERE status<>'cancelled'")
  },
  {
    version:15,
    name:"conquista_destaque_temporada_para_dono",
    // 2026-11-23: concede a conquista "Destaque da temporada" à conta indicada pelo dono.
    // A conquista acende quando o título está em profile_json.titles (mesmo efeito de
    // adminSetTitles). Preserva idade, redes e os demais títulos; não duplica se já existir.
    up:db=>{
      const id="588459976717238292";
      const row=db.prepare("SELECT profile_json FROM user_accounts WHERE discord_id=?").get(id);
      if(!row) return; // conta ainda não existe: nada a fazer, a migração fica registrada mesmo assim.
      let profile;
      try{ profile=JSON.parse(row.profile_json||"{}"); }catch{ profile={}; }
      if(!profile||typeof profile!=="object"||Array.isArray(profile)) profile={};
      const titles=Array.isArray(profile.titles)?profile.titles.filter(t=>t&&typeof t==="object"):[];
      const norm=s=>String(s||"").normalize("NFKC").trim().toLocaleLowerCase("pt-BR");
      if(!titles.some(t=>norm(t.title)===norm("Destaque da temporada")))
        titles.push({title:"Destaque da temporada"});
      profile.titles=titles;
      db.prepare("UPDATE user_accounts SET profile_json=? WHERE discord_id=?").run(JSON.stringify(profile),id);
    }
  },
  {
    version:16,
    name:"programa_de_afiliados",
    // 2026-11-28: programa de afiliados (src/referrals.js). Cada conta ganha um código de convite;
    // quem cria a conta pelo link fica ligada a quem convidou (referred_by). Recompensas são
    // gravadas uma única vez por (tipo, jogador, nível) — UNIQUE garante isso mesmo se a
    // sincronização rodar de novo. Saques via Pix ficam em referral_withdrawals até a
    // organização marcar como pagos. Só acrescenta colunas e tabelas; não mexe no que existe.
    up:db=>db.exec(`ALTER TABLE user_accounts ADD COLUMN invite_code TEXT;
      ALTER TABLE user_accounts ADD COLUMN referred_by TEXT;
      ALTER TABLE user_accounts ADD COLUMN referred_at TEXT;
      CREATE UNIQUE INDEX user_accounts_invite_code ON user_accounts(invite_code) WHERE invite_code IS NOT NULL;
      CREATE INDEX user_accounts_referred_by ON user_accounts(referred_by);
      CREATE TABLE referral_rewards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('affiliate','player')),
        source_discord_id TEXT NOT NULL,
        level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 3),
        affiliate_level INTEGER,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(kind,source_discord_id,level)
      );
      CREATE INDEX referral_rewards_owner ON referral_rewards(discord_id,id);
      CREATE TABLE referral_withdrawals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        pix_key TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','paid','rejected')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TEXT,
        decided_by TEXT
      );
      CREATE INDEX referral_withdrawals_owner ON referral_withdrawals(discord_id,id);
      CREATE INDEX referral_withdrawals_status ON referral_withdrawals(status,id);`)
  },
  {
    version:17,
    name:"sala_do_time_amigos_chat",
    // 2026-12-01: fluxo novo de inscrição (sala do time), amizades por jogo, bloqueios,
    // chat (amigos e guilda) e chave de mata-mata. Só acrescenta tabelas e uma coluna.
    // format: 'quedas' = pontos por queda (o que já existia); 'mata-mata' = chave espelhada.
    // category: tipo mostrado na página do jogo (src/tournament-types.js); vazio = deduzido do formato.
    up:db=>db.exec(`ALTER TABLE tournaments ADD COLUMN format TEXT NOT NULL DEFAULT 'quedas' CHECK(format IN ('quedas','mata-mata'));
      ALTER TABLE tournaments ADD COLUMN category TEXT;
      CREATE TABLE friendships (
        game_id TEXT NOT NULL,
        low_id TEXT NOT NULL,
        high_id TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        accepted_at TEXT,
        PRIMARY KEY(game_id,low_id,high_id),
        CHECK(low_id<high_id)
      );
      CREATE INDEX friendships_high ON friendships(game_id,high_id);
      CREATE TABLE user_blocks (
        blocker_id TEXT NOT NULL,
        blocked_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(blocker_id,blocked_id)
      );
      CREATE TABLE chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX chat_messages_channel ON chat_messages(channel,id);
      CREATE TABLE chat_reads (
        discord_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        last_id INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(discord_id,channel)
      );
      CREATE TABLE squad_rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
        captain_id TEXT NOT NULL,
        name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','confirmed','cancelled')),
        prize_mode TEXT CHECK(prize_mode IN ('equal','captain','advanced')),
        owner_pct INTEGER NOT NULL DEFAULT 0 CHECK(owner_pct BETWEEN 0 AND 90),
        pay_mode TEXT NOT NULL DEFAULT 'equal' CHECK(pay_mode IN ('equal','captain','custom')),
        registration_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX squad_rooms_tournament ON squad_rooms(tournament_id,status);
      CREATE TABLE squad_members (
        room_id INTEGER NOT NULL REFERENCES squad_rooms(id),
        discord_id TEXT NOT NULL,
        slot INTEGER NOT NULL,
        reserve INTEGER NOT NULL DEFAULT 0 CHECK(reserve IN (0,1)),
        pay_cents INTEGER NOT NULL DEFAULT 0 CHECK(pay_cents>=0),
        paid_at TEXT,
        prize_ok INTEGER NOT NULL DEFAULT 0 CHECK(prize_ok IN (0,1)),
        joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(room_id,discord_id),
        UNIQUE(room_id,slot)
      );
      CREATE INDEX squad_members_user ON squad_members(discord_id);
      CREATE TABLE squad_invites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL REFERENCES squad_rooms(id),
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','expired','cancelled','blocked')),
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX squad_invites_to ON squad_invites(to_id,status);
      CREATE INDEX squad_invites_room ON squad_invites(room_id,status);
      CREATE TABLE bracket_matches (
        tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
        round INTEGER NOT NULL,
        slot INTEGER NOT NULL,
        a_reg INTEGER,
        b_reg INTEGER,
        winner_reg INTEGER,
        decided_by TEXT,
        decided_at TEXT,
        PRIMARY KEY(tournament_id,round,slot)
      );`)
  },
  {
    version:18,
    name:"chat_protecao_e_convites",
    // 2026-12-01 (dono: "precisamos ter proteção de chat" + convite de guilda no privado).
    // kind/ref_id: mensagem comum ('text'), convite de guilda ('guild_invite', ref_id = convite)
    // ou removida pela moderação ('removed'). Índice por remetente deixa o anti-flood instantâneo.
    // chat_reports guarda uma CÓPIA do texto denunciado (a prova não some com a limpeza de 90 dias).
    up:db=>db.exec(`ALTER TABLE chat_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
      ALTER TABLE chat_messages ADD COLUMN ref_id INTEGER;
      CREATE INDEX chat_messages_sender ON chat_messages(sender_id,created_at);
      CREATE TABLE chat_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        reporter_id TEXT NOT NULL,
        reported_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        body TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','dismissed','actioned')),
        created_at INTEGER NOT NULL,
        decided_by TEXT,
        decided_at INTEGER,
        UNIQUE(message_id,reporter_id)
      );
      CREATE INDEX chat_reports_status ON chat_reports(status,id);
      CREATE TABLE chat_mutes (
        discord_id TEXT PRIMARY KEY,
        until INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        muted_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE chat_guild_invites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        game_id TEXT NOT NULL,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','expired','cancelled')),
        created_at INTEGER NOT NULL,
        decided_at INTEGER
      );
      CREATE UNIQUE INDEX chat_guild_invites_pending ON chat_guild_invites(guild_id,to_id) WHERE status='pending';`)
  },
  {
    version:19,
    name:"guildas_nome_livre",
    // 2026-12-01 (dono): "guildas podem ter o mesmo nome, o diferencial vai ser seu ID".
    // O nome deixa de ser único no jogo; a TAG continua única por jogo. A busca segue por nome.
    up:db=>db.exec(`DROP INDEX IF EXISTS esports_guilds_game_name;
      CREATE INDEX IF NOT EXISTS esports_guilds_game_name_busca ON esports_guilds(game_id,name COLLATE NOCASE);`)
  },
  {
    version:20,
    name:"hidra_anticheat",
    // 2026-12-01 (dono): anti-cheat de campeonato "Hidra Ant Cheater" (Hidra AC). O app do
    // jogador observa o PC e relata; aqui ficam aparelhos pareados, achados, prints e banimentos.
    // Nada é banido sozinho: achado vira alerta e a staff decide (ver src/hidra-ac.js).
    //  - hidra_pair_codes: código de 8 letras, uso único, 10 min. Guarda só o hash.
    //  - hidra_devices: um PC pareado a uma conta. token_hash = sha256 do token de aparelho.
    //  - hidra_findings: achados do app (dedupe por aparelho+chave em 30 min, ver last_seen/hits).
    //  - hidra_prints: prints da tela (arquivo em data/hidra/prints), apagados após 7 dias.
    //  - hidra_bans: banimento da conta (kind=account) e de cada máquina dela (kind=machine, hashes);
    //    sempre reversível (lifted_at). discord_id = conta que originou o banimento.
    up:db=>db.exec(`CREATE TABLE hidra_pair_codes (
        code_hash TEXT PRIMARY KEY,
        discord_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX hidra_pair_codes_user ON hidra_pair_codes(discord_id,created_at);
      CREATE TABLE hidra_devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        device_name TEXT NOT NULL DEFAULT '',
        hw_machine TEXT NOT NULL DEFAULT '',
        hw_board TEXT NOT NULL DEFAULT '',
        hw_disk TEXT NOT NULL DEFAULT '',
        app_version TEXT NOT NULL DEFAULT '',
        build_hash TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        revoked_by TEXT,
        boot_id TEXT,
        last_seq INTEGER NOT NULL DEFAULT 0,
        last_seen INTEGER,
        last_ip TEXT NOT NULL DEFAULT '',
        state TEXT NOT NULL DEFAULT 'parado',
        game_id TEXT,
        services_json TEXT NOT NULL DEFAULT '[]',
        admin INTEGER NOT NULL DEFAULT 0,
        debugger INTEGER NOT NULL DEFAULT 0,
        command TEXT,
        stopped_at INTEGER
      );
      CREATE INDEX hidra_devices_user ON hidra_devices(discord_id,revoked_at);
      CREATE INDEX hidra_devices_seen ON hidra_devices(last_seen);
      CREATE TABLE hidra_findings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES hidra_devices(id) ON DELETE CASCADE,
        discord_id TEXT NOT NULL,
        code TEXT NOT NULL,
        severity TEXT NOT NULL CHECK(severity IN ('info','low','medium','high')),
        label TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        dedupe_key TEXT NOT NULL,
        game_id TEXT,
        first_seen INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        hits INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','dismissed','confirmed')),
        decided_by TEXT,
        decided_at INTEGER,
        note TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX hidra_findings_dedupe ON hidra_findings(device_id,dedupe_key,last_seen);
      CREATE INDEX hidra_findings_status ON hidra_findings(status,severity,last_seen);
      CREATE INDEX hidra_findings_user ON hidra_findings(discord_id,last_seen);
      CREATE TABLE hidra_prints (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES hidra_devices(id) ON DELETE CASCADE,
        discord_id TEXT NOT NULL,
        file TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT 'periodico',
        game_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX hidra_prints_user ON hidra_prints(discord_id,created_at);
      CREATE INDEX hidra_prints_age ON hidra_prints(created_at);
      CREATE TABLE hidra_bans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('account','machine')),
        discord_id TEXT NOT NULL,
        hw_machine TEXT NOT NULL DEFAULT '',
        hw_board TEXT NOT NULL DEFAULT '',
        hw_disk TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        lifted_by TEXT,
        lifted_at INTEGER
      );
      CREATE INDEX hidra_bans_user ON hidra_bans(discord_id,lifted_at);
      CREATE INDEX hidra_bans_machine ON hidra_bans(hw_machine) WHERE lifted_at IS NULL;`)
  },
  {
    version:21,
    name:"tournament_test_mode",
    // 2026-12-01 (dono): "modo teste" do campeonato, ligado no painel. Com ele, um time de 1
    // jogador já se inscreve e o campeonato inicia/finaliza com 1 time, para a organização testar.
    up:db=>db.exec("ALTER TABLE tournaments ADD COLUMN test_mode INTEGER NOT NULL DEFAULT 0 CHECK(test_mode IN (0,1))")
  },
  {
    version:22,
    name:"hidra_prints_nota_e_monitores",
    // 2026-12-01: o app do Hidra AC avisa quando o print saiu preto (jogo em tela cheia que bloqueia
    // captura) e quantos monitores o PC tem (o print junta todos lado a lado numa imagem só).
    up:db=>db.exec(`ALTER TABLE hidra_prints ADD COLUMN note TEXT NOT NULL DEFAULT '';
      ALTER TABLE hidra_prints ADD COLUMN monitors INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE hidra_devices ADD COLUMN monitors INTEGER NOT NULL DEFAULT 0;`)
  },
  {
    version:23,
    name:"hidra_relatorios_telagem",
    // 2026-12-02 (dono): relatório de telagem do Hidra AC (USN, Prefetch, BAM, PCA, lixeira, downloads,
    // recentes, logs de jogo). Arquivo gzip em data/hidra/reports; sai depois de 7 dias.
    up:db=>db.exec(`CREATE TABLE hidra_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES hidra_devices(id) ON DELETE CASCADE,
        discord_id TEXT NOT NULL,
        file TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT 'pedido',
        game_id TEXT,
        created_at INTEGER NOT NULL,
        summary_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX hidra_reports_user ON hidra_reports(discord_id,created_at);
      CREATE INDEX hidra_reports_age ON hidra_reports(created_at);`)
  },
  {
    version:24,
    name:"hidra_assinaturas_aprendidas",
    // 2026-12-02 (dono): assinaturas que se alimentam sozinhas. hidra_signatures = o que a staff marcou
    // (programa, janela, driver, DLL, aparelho, string ou impressão digital SHA-256); hidra_files e
    // hidra_file_sightings = onde cada executável já foi visto (impressões digitais vindas dos apps).
    up:db=>db.exec(`CREATE TABLE hidra_signatures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('process','window','driver','module','device','string','hash')),
        value TEXT NOT NULL,
        label TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'high' CHECK(severity IN ('low','medium','high')),
        source TEXT NOT NULL DEFAULT 'manual',
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        removed_by TEXT,
        removed_at INTEGER
      );
      CREATE UNIQUE INDEX hidra_signatures_active ON hidra_signatures(kind,value) WHERE removed_at IS NULL;
      CREATE TABLE hidra_files (
        sha256 TEXT PRIMARY KEY,
        first_name TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        signer TEXT NOT NULL DEFAULT '',
        first_seen INTEGER NOT NULL,
        last_seen INTEGER NOT NULL
      );
      CREATE TABLE hidra_file_sightings (
        sha256 TEXT NOT NULL,
        device_id INTEGER NOT NULL REFERENCES hidra_devices(id) ON DELETE CASCADE,
        discord_id TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'process',
        first_seen INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        PRIMARY KEY(sha256,device_id)
      );
      CREATE INDEX hidra_file_sightings_user ON hidra_file_sightings(discord_id,last_seen);
      CREATE INDEX hidra_file_sightings_path ON hidra_file_sightings(device_id,path);`)
  },
  {
    version:25,
    name:"hidra_controles_e_pc",
    // 2026-12-02 (dono): "Parar análise" geral (hidra_settings.paused) e informações do PC de cada
    // aparelho (Windows, processador, placa de vídeo, memória, monitores) em hidra_devices.pc_json.
    up:db=>db.exec(`CREATE TABLE hidra_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_by TEXT,
        updated_at INTEGER NOT NULL
      );
      ALTER TABLE hidra_devices ADD COLUMN pc_json TEXT NOT NULL DEFAULT '{}';`)
  },
  {
    version:26,
    name:"hidra_regras",
    // 2026-12-02 (dono): motor de regras do Hidra AC (estilo SCXN: listas, qualquer/nenhum, tempo,
    // correlação "exige", contagem). hidra_rule_sets guarda cada versão do texto das regras (uma ativa);
    // hidra_rule_hits guarda os disparos por PC (para "exige" e histórico). data_json nos achados =
    // campos estruturados que o app manda (processo, caminho, assinatura, acesso...).
    up:db=>db.exec(`CREATE TABLE hidra_rule_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE hidra_rule_hits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES hidra_devices(id) ON DELETE CASCADE,
        rule_key TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        count INTEGER NOT NULL,
        fired_at INTEGER NOT NULL
      );
      CREATE INDEX hidra_rule_hits_device ON hidra_rule_hits(device_id,rule_key,fired_at);
      ALTER TABLE hidra_findings ADD COLUMN data_json TEXT NOT NULL DEFAULT '{}';`)
  },
  {
    version:27,
    name:"hidra_print_janelas_escondidas",
    // 2026-12-02 (protocolo v1.6): quantas janelas estavam escondidas da captura na hora do print
    // (cabeçalho X-AC-Hidden-Windows). O print não mostra essas janelas: a staff precisa saber que existiam.
    up:db=>db.exec("ALTER TABLE hidra_prints ADD COLUMN hidden_windows INTEGER NOT NULL DEFAULT 0;")
  },
  {
    version:28,
    name:"hidra_saude_do_app",
    // 2026-12-02 (protocolo v1.8): o app conta no sinal quantas verificações falharam (scan_errors) e
    // quanto mandou/foi aceito por tipo (counters). Print que sai do PC e não chega = alguém barrando
    // só o envio de prints (o sinal passa e o app parece "Protegido").
    up:db=>db.exec("ALTER TABLE hidra_devices ADD COLUMN health_json TEXT;")
  },
  {
    version:29,
    name:"hidra_analise_e_queda",
    // 2026-12-02 (protocolo v1.11, dono: "bypass de puxar a tomada/cabo USB que limpa tudo"): janela de análise da
    // staff por PC (review_from/until/by), último sinal com jogo aberto (game_seen_at: o vigia apaga game_id depois
    // de acusar) e o último silêncio já acusado (watch_flagged_seen: um alerta por queda, com ou sem jogo).
    up:db=>db.exec(`ALTER TABLE hidra_devices ADD COLUMN review_from INTEGER;
      ALTER TABLE hidra_devices ADD COLUMN review_until INTEGER;
      ALTER TABLE hidra_devices ADD COLUMN review_by TEXT;
      ALTER TABLE hidra_devices ADD COLUMN game_seen_at INTEGER;
      ALTER TABLE hidra_devices ADD COLUMN watch_flagged_seen INTEGER;`)
  },
  {
    version:30,
    name:"hidra_servidores_discord",
    // 2026-12-02 (dono): aba Discord na página do jogador no Hidra AC. O login já pede "identify guilds";
    // agora a lista de servidores de cada conta fica guardada (trocada inteira a cada login) para a staff
    // procurar servidores de cheat. hidra_bad_guilds = servidores marcados pela staff (valem para todos).
    up:db=>db.exec(`CREATE TABLE discord_user_guilds (
        discord_id TEXT NOT NULL,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        icon TEXT,
        owner INTEGER NOT NULL DEFAULT 0,
        seen_at INTEGER NOT NULL,
        PRIMARY KEY(discord_id,guild_id)
      );
      CREATE INDEX discord_user_guilds_guild ON discord_user_guilds(guild_id);
      CREATE TABLE hidra_bad_guilds (
        guild_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        marked_by TEXT NOT NULL,
        marked_at INTEGER NOT NULL
      );
      ALTER TABLE user_accounts ADD COLUMN guilds_synced_at INTEGER;`)
  },
  {
    version:31,
    name:"hidra_hacker_confirmado",
    // 2026-12-02 (dono): banimento automático só para arquivo que a staff marcou como "Hacker confirmado"
    // ("tem muita coisa como grave sem precisar... só aqueles que forem marcados como hacker confirmado").
    // A gravidade continua sendo só do alerta; auto_ban=1 é a decisão explícita de banir quem aparecer com ele.
    up:db=>db.exec("ALTER TABLE hidra_signatures ADD COLUMN auto_ban INTEGER NOT NULL DEFAULT 0;")
  },
  {
    version:32,
    name:"hidra_nomes_de_cheat",
    // 2026-12-02 (dono, Frente 1): palavras de nome de cheat ("xiter", "aimbot"...) editáveis no painel.
    // SQLite não altera CHECK: reconstrói a tabela aceitando kind='file', mantendo todas as linhas e o índice.
    up:db=>db.exec(`CREATE TABLE hidra_signatures_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('process','window','driver','module','device','string','hash','file')),
        value TEXT NOT NULL,
        label TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'high' CHECK(severity IN ('low','medium','high')),
        source TEXT NOT NULL DEFAULT 'manual',
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        removed_by TEXT,
        removed_at INTEGER,
        auto_ban INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO hidra_signatures_new(id,kind,value,label,severity,source,created_by,created_at,removed_by,removed_at,auto_ban)
        SELECT id,kind,value,label,severity,source,created_by,created_at,removed_by,removed_at,auto_ban FROM hidra_signatures;
      DROP TABLE hidra_signatures;
      ALTER TABLE hidra_signatures_new RENAME TO hidra_signatures;
      CREATE UNIQUE INDEX hidra_signatures_active ON hidra_signatures(kind,value) WHERE removed_at IS NULL;`)
  },
  {
    version:33,
    name:"convite_squad_no_chat",
    // 2026-12-03 (dono): convite de squad que vence no popup vai para o chat como cartão. Marca simples (in_chat=1)
    // em vez de um status novo, para não reconstruir a tabela por causa do CHECK.
    up:db=>db.exec("ALTER TABLE squad_invites ADD COLUMN in_chat INTEGER NOT NULL DEFAULT 0")
  },
  {
    version:34,
    name:"contas_ligadas",
    // 2026-12-03 (dono): achar contas secundárias do Discord. A cada login guarda, embaralhado (HMAC), a marca do
    // navegador e a internet de quem entrou. Só a staff vê as ligações (página do jogador no Hidra). Nada bane sozinho.
    up:db=>db.exec(`CREATE TABLE account_marks (
        discord_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('browser','ip')),
        value_hash TEXT NOT NULL,
        first_at INTEGER NOT NULL,
        last_at INTEGER NOT NULL,
        PRIMARY KEY(discord_id,kind,value_hash));
      CREATE INDEX account_marks_value ON account_marks(kind,value_hash);`)
  },
  {
    version:35,
    name:"planos_hermes",
    // 2026-12-03 (dono): planos do Hermes Optimizer à venda na /loja (o app abre /loja?produto=hermes-…).
    // Mesmos preços do app (HermesPlans.cs). INSERT OR IGNORE: um produto já cadastrado à mão fica como está.
    up:db=>{
      const add=db.prepare("INSERT OR IGNORE INTO products(slug,name,description,price_cents,active,category) VALUES(?,?,?,?,1,'otimizador')");
      for(const [slug,name,cents] of [
        ["hermes-15-dias","Hermes Optimizer · 15 dias",1729],
        ["hermes-30-dias","Hermes Optimizer · 30 dias",3458],
        ["hermes-3-meses","Hermes Optimizer · 3 meses",8990],
        ["hermes-6-meses","Hermes Optimizer · 6 meses",15990],
        ["hermes-1-ano","Hermes Optimizer · 1 ano",27990]
      ])add.run(slug,name,"Assinatura do Hermes Optimizer.",cents);
    }
  },
  {
    version:36,
    name:"carteira_depositos_e_cancelar_saque",
    // 2026-12-03 (dono): carteira com depósito por Pix (Mercado Pago). O saldo só soma o depósito
    // 'approved', confirmado pelo webhook com valor, moeda e recebedor conferidos. Saque usa a
    // mesma fila de saques dos afiliados (referral_withdrawals), paga à mão pela organização.
    up:db=>db.exec(`CREATE TABLE wallet_deposits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','reversed','review')),
        preference_id TEXT,
        payment_id TEXT UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        approved_at TEXT
      );
      CREATE INDEX wallet_deposits_user ON wallet_deposits(discord_id,status);
      -- O jogador pode cancelar o próprio saque enquanto não foi pago: novo status 'cancelled'.
      CREATE TABLE referral_withdrawals_v36 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        pix_key TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','paid','rejected','cancelled')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TEXT,
        decided_by TEXT
      );
      INSERT INTO referral_withdrawals_v36(id,discord_id,amount_cents,pix_key,status,created_at,decided_at,decided_by)
        SELECT id,discord_id,amount_cents,pix_key,status,created_at,decided_at,decided_by FROM referral_withdrawals;
      DROP TABLE referral_withdrawals;
      ALTER TABLE referral_withdrawals_v36 RENAME TO referral_withdrawals;
      CREATE INDEX referral_withdrawals_owner ON referral_withdrawals(discord_id,id);
      CREATE INDEX referral_withdrawals_status ON referral_withdrawals(status,id);
      -- Saque só por CPF (dono, 2026-12-03): um CPF por conta, e o mesmo CPF não serve para outra conta.
      CREATE TABLE account_pix_cpf (
        discord_id TEXT PRIMARY KEY,
        cpf TEXT NOT NULL UNIQUE CHECK(length(cpf)=11),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );`)
  },
  {
    version:37,
    name:"licencas_hermes",
    // 2026-12-03 (dono): login do Hermes Optimizer pelo Discord, licença ligada a 1 PC. A licença sai das
    // compras pagas (orders) — reembolso/cancelamento derruba sozinho; aqui só o que a staff decide e os PCs.
    up:db=>db.exec(`
      CREATE TABLE IF NOT EXISTS hermes_accounts (
        discord_id TEXT PRIMARY KEY,
        granted_until INTEGER NOT NULL DEFAULT 0,
        revoked_at INTEGER,
        revoked_reason TEXT NOT NULL DEFAULT '',
        last_swap_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hermes_devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        token_hash TEXT UNIQUE,
        hw_machine TEXT NOT NULL,
        hw_board TEXT NOT NULL DEFAULT '',
        hw_disk TEXT NOT NULL DEFAULT '',
        hw_cpu TEXT NOT NULL DEFAULT '',
        hw_gpu TEXT NOT NULL DEFAULT '',
        label TEXT NOT NULL DEFAULT '',
        app_version TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        last_ip TEXT NOT NULL DEFAULT '',
        revoked_at INTEGER,
        revoked_reason TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_hermes_devices_account ON hermes_devices(discord_id,revoked_at);
      CREATE TABLE IF NOT EXISTS hermes_login_codes (
        code_hash TEXT PRIMARY KEY,
        discord_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      );`)
  },
  {
    version:38,
    name:"cofre_pagamentos",
    // 2026-12-03 (dono): Cofre — painel privado (endereço secreto + Discord com 2FA + senha própria)
    // onde só o dono aceita ou recusa saques e depósitos que caíram em análise. A senha fica só como
    // hash scrypt; erros seguidos travam o cofre. Depósito ganha 'refused' e quem decidiu.
    up:db=>db.exec(`
      CREATE TABLE IF NOT EXISTS cofre_state (
        id INTEGER PRIMARY KEY CHECK(id=1),
        pass_hash TEXT,
        set_by TEXT,
        set_at TEXT,
        fails INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO cofre_state(id) VALUES(1);
      CREATE TABLE wallet_deposits_v38 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','reversed','review','refused')),
        preference_id TEXT,
        payment_id TEXT UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        approved_at TEXT,
        decided_by TEXT,
        decided_at TEXT
      );
      INSERT INTO wallet_deposits_v38(id,discord_id,amount_cents,status,preference_id,payment_id,created_at,approved_at)
        SELECT id,discord_id,amount_cents,status,preference_id,payment_id,created_at,approved_at FROM wallet_deposits;
      DROP TABLE wallet_deposits;
      ALTER TABLE wallet_deposits_v38 RENAME TO wallet_deposits;
      CREATE INDEX wallet_deposits_user ON wallet_deposits(discord_id,status);
      CREATE INDEX wallet_deposits_status ON wallet_deposits(status,id);`)
  },
  {
    version:39,
    name:"cofre_limpar_registros",
    // 2026-12-03 (dono): "Limpar registros" no cofre esconde da tela o que já foi resolvido e o histórico.
    // Nada é apagado: saques e depósitos entram no saldo das pessoas e a auditoria fica guardada.
    up:db=>db.exec("ALTER TABLE cofre_state ADD COLUMN cleared_at TEXT NOT NULL DEFAULT ''")
  },
  {
    version:40,
    name:"carteira_compras",
    // 2026-12-03 (dono): "Pagar com a carteira" na loja. Cada compra paga com o saldo vira um pedido pago
    // (orders) e uma linha aqui, que desconta do saldo. Estorno do pedido devolve (reverted_at).
    up:db=>db.exec(`CREATE TABLE wallet_spends (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        order_id INTEGER NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT
      );
      CREATE INDEX wallet_spends_user ON wallet_spends(discord_id);`)
  },
  {
    version:41,
    name:"hidra_suspeitos",
    // 2026-12-04 (dono): "Marcar suspeito" no painel de controle do Hidra. A staff marca um jogador como
    // Suspeito de cheater com um motivo curto (sem banir). Uma linha ativa por conta (lifted_at nulo);
    // "Tirar suspeita" preenche lifted_at e a linha fica de histórico. O veredito conta isso como Suspeito.
    up:db=>db.exec(`CREATE TABLE hidra_suspects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        lifted_by TEXT,
        lifted_at INTEGER
      );
      CREATE UNIQUE INDEX hidra_suspects_active ON hidra_suspects(discord_id) WHERE lifted_at IS NULL;`)
  },
  {
    version:42,
    name:"afiliados_deposito",
    // 2026-12-04 (dono): o afiliado ganha R$ 4 quando o convidado deposita R$ 20 na carteira (nível 0,
    // tipo 'deposit'), além de R$ 10 / R$ 20 / R$ 100 quando ele chega em Ferro / Ouro / Diamante.
    // O SQLite não muda CHECK com ALTER: a tabela é recriada com as mesmas linhas.
    up:db=>db.exec(`CREATE TABLE referral_rewards_v42 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('affiliate','player','deposit')),
        source_discord_id TEXT NOT NULL,
        level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 3),
        affiliate_level INTEGER,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(kind,source_discord_id,level)
      );
      INSERT INTO referral_rewards_v42(id,discord_id,kind,source_discord_id,level,affiliate_level,amount_cents,created_at)
        SELECT id,discord_id,kind,source_discord_id,level,affiliate_level,amount_cents,created_at FROM referral_rewards;
      DROP TABLE referral_rewards;
      ALTER TABLE referral_rewards_v42 RENAME TO referral_rewards;
      CREATE INDEX referral_rewards_owner ON referral_rewards(discord_id,id);`)
  },
  {
    version:43,
    name:"guildas_times_taxa_plano",
    // 2026-12-05 (dono): times dentro da guilda (formato do jogo), sublíderes, taxa da guilda sobre
    // o prêmio dos times (dividida pelo líder) e plano mensal da guilda (Livre, Pro, Elite), que
    // libera os campeonatos exclusivos (tournaments.exclusive_tier).
    up:db=>db.exec(`CREATE TABLE guild_vices (
        guild_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(guild_id,discord_id)
      );
      CREATE TABLE guild_teams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        captain_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX guild_teams_name ON guild_teams(guild_id,name COLLATE NOCASE);
      CREATE TABLE guild_team_members (
        team_id INTEGER NOT NULL REFERENCES guild_teams(id) ON DELETE CASCADE,
        guild_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        slot TEXT NOT NULL CHECK(slot IN ('starter','reserve')),
        position INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(team_id,discord_id)
      );
      CREATE UNIQUE INDEX guild_team_one_per_player ON guild_team_members(guild_id,discord_id);
      CREATE TABLE guild_fees (
        guild_id INTEGER PRIMARY KEY,
        fee_pct INTEGER NOT NULL DEFAULT 0 CHECK(fee_pct BETWEEN 0 AND 30),
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE guild_fee_split (
        guild_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        pct INTEGER NOT NULL CHECK(pct BETWEEN 1 AND 30),
        PRIMARY KEY(guild_id,discord_id)
      );
      CREATE TABLE guild_plans (
        guild_id INTEGER PRIMARY KEY,
        plan TEXT NOT NULL DEFAULT 'livre' CHECK(plan IN ('livre','pro','elite')),
        renews_at TEXT,
        simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated IN (0,1)),
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE tournaments ADD COLUMN exclusive_tier TEXT NOT NULL DEFAULT '' CHECK(exclusive_tier IN ('','pro','elite'));`)
  },
  {
    version:44,
    name:"perfil_links_e_conquistas",
    // 2026-12-05 (dono): perfil de jogador em abas. Página de links /@nick (estilo Linktree), com
    // contador de cliques por link e por dia, e os dados novos do perfil (funções no time, horários,
    // links extras e a vitrine de 3 conquistas). Fica fora do profile_json para a ficha não apagar.
    up:db=>db.exec(`CREATE TABLE player_hub (
        discord_id TEXT PRIMARY KEY,
        handle TEXT UNIQUE COLLATE NOCASE,
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE player_link_clicks (
        discord_id TEXT NOT NULL,
        link_key TEXT NOT NULL,
        day TEXT NOT NULL,
        clicks INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(discord_id,link_key,day)
      );
      CREATE TABLE player_page_views (
        discord_id TEXT NOT NULL,
        day TEXT NOT NULL,
        views INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(discord_id,day)
      );`)
  },
  {
    version:45,
    name:"saque_em_pagamento_e_deposito_em_analise",
    // 2026-12-06 (segurança): o Cofre trava o saque ("Vou pagar agora") antes do Pix manual, e o
    // jogador não cancela mais um saque travado (paying_at/paying_by; o status continua 'requested',
    // então o saldo segue reservado). Depósito em análise guarda o que o Mercado Pago informou
    // (valor pago, situação e motivo) para o Cofre decidir com os dados à vista.
    up:db=>db.exec(`ALTER TABLE referral_withdrawals ADD COLUMN paying_at TEXT;
      ALTER TABLE referral_withdrawals ADD COLUMN paying_by TEXT;
      ALTER TABLE wallet_deposits ADD COLUMN paid_cents INTEGER;
      ALTER TABLE wallet_deposits ADD COLUMN mp_status TEXT;
      ALTER TABLE wallet_deposits ADD COLUMN review_reason TEXT;`)
  },
  {
    version:46,
    name:"hidra_assinante_por_avistamento",
    // 2026-12-06 (segurança, 2ª rodada): o assinante digital que cada PC informa fica no avistamento daquele PC
    // (hidra_file_sightings), não no arquivo global (hidra_files.signer fica ''). Assim a tela do jogador, as regras
    // e o cofre mostram a assinatura certa sem um PC poder "assinar" o arquivo para todos.
    up:db=>db.exec(`ALTER TABLE hidra_file_sightings ADD COLUMN signer TEXT NOT NULL DEFAULT '';`)
  },
  {
    version:47,
    name:"auditoria_indices_de_leitura",
    // 2026-12-06 (otimização do servidor): audit_logs não tinha índice e cada leitura varria a tabela inteira
    // (~25 ms com 153 mil linhas no banco de medição). As leituras quentes: a sala do campeonato pergunta a cada 2 s
    // se o campeonato começou (squads.cupStarted/healRoom, por entity_id+created_at), o Cofre confere estorno
    // (event+actor+created_at), o Hermes conta ativações da semana e o relógio de 60 s zera a auditoria do Hidra
    // (event+created_at). Custo: cada INSERT na auditoria grava 2 índices a mais (medido 0,82 → 0,86 ms, no ruído).
    up:db=>db.exec(`CREATE INDEX IF NOT EXISTS audit_logs_event_time ON audit_logs(event,created_at);
      CREATE INDEX IF NOT EXISTS audit_logs_entity_time ON audit_logs(entity_id,created_at);`)
  },
  {
    version:48,
    name:"indices_hidra_por_pc_e_convites_de_sala",
    // 2026-12-06 (otimização do servidor): o painel do Hidra (Ao vivo e Telas recarregam a cada 10 s) e cada print
    // enviado pelo app liam hidra_prints e hidra_findings por PC sem índice por device_id (varria a tabela).
    // Os dois juntos: só o de prints não basta para o Ao vivo, que conta alertas abertos por PC. A versão
    // (device_id,created_at) dos prints foi medida e ficou pior no Ao vivo (ordena numa árvore temporária).
    // Custo: cada print e cada alerta gravado mantém 1 índice a mais.
    // Convites de sala: expireInvites roda em cada /api/convites (a cada 3 s por pessoa logada) e em cada abertura
    // de sala, e procurava os pendentes vencidos varrendo squad_invites inteira (a tabela nunca é limpa e só cresce).
    // Custo: cada convite criado ou respondido mantém 1 índice a mais (no ruído na medição).
    up:db=>db.exec(`CREATE INDEX IF NOT EXISTS hidra_prints_device ON hidra_prints(device_id);
      CREATE INDEX IF NOT EXISTS hidra_findings_device ON hidra_findings(device_id,status,severity);
      CREATE INDEX IF NOT EXISTS squad_invites_due ON squad_invites(status,expires_at);`)
  },
  {
    version:49,
    name:"hidra_datas_de_compilacao",
    // 2026-12-06 (Hidra, fontes novas): data de compilacao (TimeDateStamp do cabecalho PE) de cada executavel.
    // source 'cofre' = lida do proprio arquivo guardado no cofre (bytes conferidos pelo SHA-256): so essa vira
    // "familia" na politica, e so com o hash marcado como cheat. source 'app' = informada pelo app (pe_ts em
    // /api/ac/arquivos): nunca vira familia, serve para a tela e para achar data comum (programa assinado).
    // Indice (ts,source): a politica procura "a mesma data em outros arquivos" pela data.
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS hidra_pe_stamps(
        sha256 TEXT NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('app','cofre')),
        ts INTEGER NOT NULL,
        machine INTEGER NOT NULL DEFAULT 0,
        repro INTEGER NOT NULL DEFAULT 0,
        managed INTEGER NOT NULL DEFAULT 0,
        device_id INTEGER,
        first_seen INTEGER NOT NULL,
        PRIMARY KEY(sha256,source));
      CREATE INDEX IF NOT EXISTS hidra_pe_stamps_ts ON hidra_pe_stamps(ts,source);`)
  },
  {
    version:50,
    name:"afiliados_hh_e_hermes_max",
    // 2026-12-06 (dono): código de afiliado HH (= @ do Discord, criado uma vez), desconto e comissão por compra
    // do Hermes (e venda do Hidra registrada pela staff). Comissão fica 'a_liberar' nos 7 dias de arrependimento.
    // 'estornada' = já liberada, mas a compra foi estornada depois (estorno do Pix do depósito): sai do saldo.
    // HERMES MAX: plano vitalício, R$ 600.
    up:db=>{
      db.exec(`ALTER TABLE user_accounts ADD COLUMN affiliate_code TEXT;
        CREATE UNIQUE INDEX user_accounts_affiliate_code ON user_accounts(affiliate_code) WHERE affiliate_code IS NOT NULL;
        ALTER TABLE orders ADD COLUMN affiliate_discord_id TEXT;
        ALTER TABLE orders ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE affiliate_commissions(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          discord_id TEXT NOT NULL,
          buyer_discord_id TEXT,
          buyer_label TEXT,
          product TEXT NOT NULL CHECK(product IN ('hermes','hidra')),
          order_id INTEGER UNIQUE REFERENCES orders(id),
          paid_cents INTEGER NOT NULL CHECK(paid_cents>=0),
          rate_pct INTEGER NOT NULL,
          amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),
          bonus_days INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'a_liberar' CHECK(status IN ('a_liberar','liberada','cancelada','estornada')),
          release_at INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          settled_at TEXT,
          actor TEXT);
        CREATE INDEX affiliate_commissions_user ON affiliate_commissions(discord_id,id);
        CREATE INDEX affiliate_commissions_due ON affiliate_commissions(status,release_at);`);
      db.prepare("INSERT OR IGNORE INTO products(slug,name,description,price_cents,active,category) VALUES(?,?,?,?,1,'otimizador')")
        .run("hermes-max","HERMES MAX","Hermes Optimizer vitalício: tudo liberado, pra sempre.",60000);
    }
  },
  {
    version:51,
    name:"afiliado_hermes_termos_e_preco_15_dias",
    // 2026-12-07 (dono): o link de afiliado do Hermes só aparece depois de aceitar os termos (hh_terms_at)
    // e o plano de 15 dias passa a custar R$ 21,90.
    up:db=>{
      db.exec("ALTER TABLE user_accounts ADD COLUMN hh_terms_at TEXT");
      db.prepare("UPDATE products SET price_cents=2190 WHERE slug='hermes-15-dias'").run();
    }
  },
  {
    version:52,
    name:"guild_join_request_whatsapp",
    up:db=>db.exec("ALTER TABLE esports_guild_join_requests ADD COLUMN whatsapp TEXT NOT NULL DEFAULT ''")
  },
  {
    version:53,
    name:"guild_games_and_rosters",
    up:db=>db.exec(`CREATE TABLE guild_games (
      guild_id INTEGER NOT NULL REFERENCES esports_guilds(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(guild_id,game_id)
    );
    CREATE INDEX guild_games_by_game ON guild_games(game_id,guild_id);
    CREATE TABLE guild_member_games (
      guild_id INTEGER NOT NULL,
      discord_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(guild_id,discord_id,game_id),
      FOREIGN KEY(guild_id,discord_id) REFERENCES esports_guild_members(guild_id,discord_id) ON DELETE CASCADE,
      FOREIGN KEY(guild_id,game_id) REFERENCES guild_games(guild_id,game_id) ON DELETE CASCADE
    );
    CREATE INDEX guild_member_games_by_game ON guild_member_games(guild_id,game_id,discord_id);
    INSERT INTO guild_games(guild_id,game_id) SELECT id,game_id FROM esports_guilds;
    INSERT INTO guild_member_games(guild_id,discord_id,game_id)
      SELECT m.guild_id,m.discord_id,g.game_id FROM esports_guild_members m
      JOIN esports_guilds g ON g.id=m.guild_id;
    CREATE TRIGGER guild_game_primary_new AFTER INSERT ON esports_guilds
      BEGIN INSERT OR IGNORE INTO guild_games(guild_id,game_id) VALUES(NEW.id,NEW.game_id); END;
    CREATE TRIGGER guild_game_primary_changed AFTER UPDATE OF game_id ON esports_guilds
      BEGIN
        INSERT OR IGNORE INTO guild_games(guild_id,game_id) VALUES(NEW.id,NEW.game_id);
        UPDATE guild_games SET active=1 WHERE guild_id=NEW.id AND game_id=NEW.game_id;
        INSERT OR IGNORE INTO guild_member_games(guild_id,discord_id,game_id)
          SELECT NEW.id,discord_id,NEW.game_id FROM esports_guild_members WHERE guild_id=NEW.id;
      END;
    CREATE TRIGGER guild_member_primary_new AFTER INSERT ON esports_guild_members
      BEGIN INSERT OR IGNORE INTO guild_member_games(guild_id,discord_id,game_id)
        SELECT NEW.guild_id,NEW.discord_id,game_id FROM esports_guilds WHERE id=NEW.guild_id; END;`)
  },
  {
    version:54,
    name:"sala_confirmar_presenca_e_chat_do_time",
    // 2026-12-10 (dono): cada titular confirma presença de 30 a 5 min antes do horário; quem não confirmar sai da
    // chave e a inscrição volta. tournaments.checkin=0 nos campeonatos que já passaram dessa janela (não pega ninguém
    // de surpresa no dia do deploy). E o chat do time, que só aparece na sala.
    up:db=>{
      db.exec(`ALTER TABLE squad_members ADD COLUMN checkin_at TEXT;
        ALTER TABLE squad_rooms ADD COLUMN no_show_at TEXT;
        ALTER TABLE tournaments ADD COLUMN checkin INTEGER NOT NULL DEFAULT 1;
        CREATE TABLE squad_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          room_id INTEGER NOT NULL REFERENCES squad_rooms(id),
          discord_id TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX squad_messages_room ON squad_messages(room_id,id);`);
      const soon=Date.now()+31*60*1000;
      const off=db.prepare("UPDATE tournaments SET checkin=0 WHERE id=?");
      for(const t of db.prepare("SELECT id,status,starts_at FROM tournaments").all()){
        const raw=String(t.starts_at||"");
        const at=Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw)?raw+":00-03:00":raw);
        if(t.status!=="open"&&t.status!=="draft"||!Number.isFinite(at)||at<=soon)off.run(t.id);
      }
    }
  },
  {
    version:55,
    name:"passe_elite",
    // Passe Elite da temporada (dono, 2026-12-11): R$ 24,90 do saldo da carteira, uma vez por temporada.
    // Conta como gasto no saldo (referrals.balance); estorno marca reverted_at e o Elite some.
    up:db=>db.exec(`CREATE TABLE passe_elite (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
        temporada TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT
      );
      CREATE UNIQUE INDEX passe_elite_unico ON passe_elite(discord_id,temporada) WHERE reverted_at IS NULL;`)
  },
  {
    version:56,
    name:"hidra_optimizer_nome",
    // Hermes virou HIDRA Optimizer (dono, 2026-12-12). Só o nome que aparece; os slugs hermes-* ficam (o app usa).
    up:db=>db.exec(`UPDATE products SET name='HIDRA Optimizer'||substr(name,17) WHERE name LIKE 'Hermes Optimizer%';
      UPDATE products SET name='HIDRA MAX' WHERE slug='hermes-max';
      UPDATE products SET description=replace(description,'Hermes Optimizer','HIDRA Optimizer') WHERE slug LIKE 'hermes-%';`)
  },
  {
    version:57,
    name:"api_resultados_jogos",
    // API de resultados (dono, 2026-12-12): cada jogo manda o resultado da queda com a pr\u00f3pria chave.
    // S\u00f3 o hash da chave fica no banco; cada envio fica registrado (idempot\u00eancia por chave + id do envio).
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS game_api_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        label TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        prefix TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at TEXT,
        revoked_at TEXT
      );
      CREATE TABLE IF NOT EXISTS api_submissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key_id INTEGER NOT NULL REFERENCES game_api_keys(id),
        envio TEXT NOT NULL,
        tournament_id INTEGER,
        round_no INTEGER,
        body_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('published','rejected')),
        http_status INTEGER NOT NULL,
        response TEXT NOT NULL,
        official_at TEXT,
        ip TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(key_id,envio)
      );
      CREATE INDEX IF NOT EXISTS api_submissions_round ON api_submissions(tournament_id,round_no,status);`)
  },
  {
    version:58,
    name:"premios_na_carteira",
    // Pr\u00eamio pago pela carteira (dono, 2026-12-12, Fase 3): uma libera\u00e7\u00e3o ativa por campeonato
    // (\u00edndice \u00fanico parcial = nunca paga duas vezes); cada jogador tem a pr\u00f3pria linha rastre\u00e1vel.
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS prize_releases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
        total_cents INTEGER NOT NULL CHECK(total_cents>0),
        released_by TEXT NOT NULL,
        released_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT,
        reverted_by TEXT,
        revert_reason TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS prize_releases_active ON prize_releases(tournament_id) WHERE reverted_at IS NULL;
      CREATE TABLE IF NOT EXISTS prize_payouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        release_id INTEGER NOT NULL REFERENCES prize_releases(id),
        tournament_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        place TEXT NOT NULL CHECK(place IN ('1','2','3','mvp')),
        registration_id INTEGER,
        share_bp INTEGER NOT NULL CHECK(share_bp BETWEEN 1 AND 10000),
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT,
        UNIQUE(release_id,discord_id,place)
      );
      CREATE INDEX IF NOT EXISTS prize_payouts_user ON prize_payouts(discord_id,reverted_at);`)
  },
  {
    version:59,
    name:"regras_de_fase",
    // Formatos novos (dono, 12 Dez 2026): Eliminat\u00f3ria BR guarda quantos passam por queda; Profissional, o corte.
    up:db=>db.exec("ALTER TABLE tournaments ADD COLUMN stage_rules TEXT")
  },
  {
    version:60,
    name:"inscricao_pela_carteira",
    // Inscri\u00e7\u00e3o do time paga de verdade (dono, 12 Dez 2026): cada titular paga a parte dele com o saldo da
    // carteira (na hora) ou por Pix (dep\u00f3sito do valor exato que, ao cair, paga a parte sozinho).
    // Uma linha 'approved' desconta do saldo; devolu\u00e7\u00e3o (time cancelado/recusado) vira 'refunded' e o valor volta.
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS squad_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL,
        tournament_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','refunded')),
        deposit_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        refunded_at TEXT,
        refund_reason TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS squad_payments_active ON squad_payments(room_id,discord_id) WHERE status='approved';
      CREATE INDEX IF NOT EXISTS squad_payments_user ON squad_payments(discord_id,status);
      ALTER TABLE wallet_deposits ADD COLUMN room_id INTEGER;`)
  },
  {
    version:61,
    name:"doacoes",
    // Doar para um jogador (dono, 13 Dez 2026): bot\u00e3o DOAR no perfil, pelo saldo da carteira ou por Pix.
    // Uma linha 'approved' sai do saldo de quem doa e entra no de quem recebe (com car\u00eancia para sacar).
    // Pix: dep\u00f3sito com donate_to; ao cair, vira doa\u00e7\u00e3o sozinho. Estorno do dep\u00f3sito vira 'reversed'.
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS wallet_donations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','reversed')),
        deposit_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reversed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS wallet_donations_from ON wallet_donations(from_id,status);
      CREATE INDEX IF NOT EXISTS wallet_donations_to ON wallet_donations(to_id,status);
      ALTER TABLE wallet_deposits ADD COLUMN donate_to TEXT;`)
  },
  {
    version:62,
    name:"telemetria_hidra",
    // Telemetria do HIDRA Optimizer (dono, 14 Dez 2026): opcional no app; erros, mudan\u00e7as e resumo do PC.
    // Fica 30 dias e s\u00f3 os 50 mais novos por PC (src/hermes-telemetria.js).
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS hermes_telemetry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        app_version TEXT NOT NULL DEFAULT '',
        windows TEXT NOT NULL DEFAULT '',
        cpu TEXT NOT NULL DEFAULT '',
        errors_count INTEGER NOT NULL DEFAULT 0,
        changes_count INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hermes_telemetry_device ON hermes_telemetry(device_id,created_at);
      CREATE INDEX IF NOT EXISTS idx_hermes_telemetry_created ON hermes_telemetry(created_at);`)
  },
  {
    version:63,
    name:"emprestimo_de_jogador",
    // Pedir jogador emprestado (dono, 15 Dez 2026): quem pede preenche time, prazo e mensagem; a guilda do jogador
    // v\u00ea em Notifica\u00e7\u00e3o e o l\u00edder (ou subl\u00edder) aceita ou recusa. N\u00e3o move ningu\u00e9m de guilda sozinho.
    up:db=>db.exec(`CREATE TABLE IF NOT EXISTS guild_loan_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        player_id TEXT NOT NULL,
        requester_id TEXT NOT NULL,
        requester_guild_id INTEGER,
        team_id INTEGER,
        team_label TEXT NOT NULL DEFAULT '',
        duration INTEGER NOT NULL,
        unit TEXT NOT NULL CHECK(unit IN ('h','d')),
        message TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'loan' CHECK(kind IN ('loan','rent')),
        price_cents INTEGER NOT NULL DEFAULT 0 CHECK(price_cents>=0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','cancelled','expired')),
        created_at INTEGER NOT NULL,
        decided_by TEXT,
        decided_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_guild_loans_guild ON guild_loan_requests(guild_id,status,created_at);
      CREATE INDEX IF NOT EXISTS idx_guild_loans_requester ON guild_loan_requests(requester_id,status);
      -- Alugar membro (dono, 15 Dez): ao aceitar, o valor sai do saldo de quem alugou e entra 90% no do jogador e 10% no do l\u00edder.
      -- Uma linha por recebedor; recebido fica na car\u00eancia para sacar (como doa\u00e7\u00e3o). Estorno do dep\u00f3sito vira 'reversed'.
      CREATE TABLE IF NOT EXISTS guild_rent_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        loan_id INTEGER NOT NULL,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('player','leader','platform')),
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','reversed')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reversed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS guild_rent_from ON guild_rent_payments(from_id,status);
      CREATE INDEX IF NOT EXISTS guild_rent_to ON guild_rent_payments(to_id,status);
      -- Taxa de saque (dono, 15 Dez): o saldo perde amount_cents; o Pix vai com amount_cents - fee_cents. Saques antigos: 0.
      ALTER TABLE referral_withdrawals ADD COLUMN fee_cents INTEGER NOT NULL DEFAULT 0;`)
  },
  {
    version:64,
    name:"time_por_jogo",
    // Time da guilda escolhe o jogo (dono, 15 Dez 2026): guilda com vários jogos monta times de cada um.
    // Times antigos ficam no jogo principal da guilda. O jogador pode estar em 1 time por JOGO da guilda.
    up:db=>db.exec(`ALTER TABLE guild_teams ADD COLUMN game_id TEXT;
      UPDATE guild_teams SET game_id=(SELECT g.game_id FROM esports_guilds g WHERE g.id=guild_teams.guild_id);
      ALTER TABLE guild_team_members ADD COLUMN game_id TEXT;
      UPDATE guild_team_members SET game_id=(SELECT t.game_id FROM guild_teams t WHERE t.id=guild_team_members.team_id);
      DROP INDEX IF EXISTS guild_team_one_per_player;
      CREATE UNIQUE INDEX guild_team_one_per_player_game ON guild_team_members(guild_id,game_id,discord_id);`)
  },
  {
    version:65,
    name:"plano_pro_pago",
    // Plano Pro da guilda pago de verdade (dono, 15 Dez 2026): carteira ou Pix, 30 dias por pagamento.
    up:db=>db.exec(`CREATE TABLE guild_plan_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        plan TEXT NOT NULL DEFAULT 'pro',
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        days INTEGER NOT NULL DEFAULT 30,
        deposit_id INTEGER,
        status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','reversed')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reversed_at TEXT
      );
      CREATE INDEX guild_plan_payments_user ON guild_plan_payments(discord_id,status);
      CREATE INDEX guild_plan_payments_guild ON guild_plan_payments(guild_id,status);
      ALTER TABLE wallet_deposits ADD COLUMN plan_guild_id INTEGER;`)
  },
  {
    version:66,
    name:"hidra_controle",
    // Hidra Controle (dono, 16 Dez 2026): painel do responsável pelo campeonato, aberto na 4ª aba do launcher.
    // Assinatura semanal de R$ 34,10 (dono, 16 Dez 2026), liberação do código por jogador e
    // banimento SÓ do campeonato (o banimento geral do Hidra continua só no /admin/hidra).
    up:db=>db.exec(`INSERT OR IGNORE INTO products(slug,name,description,price_cents,active,category)
        VALUES('hidra-controle-7-dias','Hidra Controle · Semanal','Painel do anti-cheat para o responsável pelo campeonato: ao vivo, jogadores, códigos e banimento no campeonato.',3410,1,'hidra');
      ALTER TABLE tournaments ADD COLUMN hidra_liberacao_manual INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE hidra_controle_liberados (
        tournament_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        liberado_por TEXT NOT NULL,
        liberado_em INTEGER NOT NULL,
        PRIMARY KEY(tournament_id,discord_id)
      );
      CREATE TABLE hidra_controle_bans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tournament_id INTEGER NOT NULL,
        discord_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        lifted_by TEXT,
        lifted_at INTEGER
      );
      CREATE INDEX hidra_controle_bans_t ON hidra_controle_bans(tournament_id,discord_id);`)
  },
  {
    version:67,
    name:"hidra_security_vitalicio",
    // HIDRA Security (dono, 16 Dez 2026): o Hidra Controle passa a ser vendido tamb\u00e9m vital\u00edcio. R$ 300 na promo\u00e7\u00e3o
    // (valor cheio R$ 700 riscado; volta sozinho para R$ 700 no fim, src/promo-natal.js).
    up:db=>db.exec(`INSERT OR IGNORE INTO products(slug,name,description,price_cents,active,category)
        VALUES('hidra-controle-vitalicio','Hidra Controle \u00b7 Vital\u00edcio','Painel do anti-cheat para o respons\u00e1vel pelo campeonato, para sempre: ao vivo, jogadores, c\u00f3digos e banimento no campeonato.',30000,1,'hidra');`)
  },
  {
    version:68,
    name:"hidra_controle_salas",
    // Hidra Controle sem os campeonatos do site (dono, 16 Dez 2026): o respons\u00e1vel cria o campeonato dele no painel
    // e gera um c\u00f3digo por jogador (uso \u00fanico). Quem usa o c\u00f3digo no launcher entra no campeonato.
    up:db=>db.exec(`CREATE TABLE hidra_controle_salas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        nome TEXT NOT NULL,
        criada_em INTEGER NOT NULL,
        encerrada_em INTEGER
      );
      CREATE INDEX hidra_controle_salas_owner ON hidra_controle_salas(owner_id,encerrada_em);
      CREATE TABLE hidra_controle_codigos (
        code_hash TEXT PRIMARY KEY,
        sala_id INTEGER NOT NULL REFERENCES hidra_controle_salas(id) ON DELETE CASCADE,
        criado_por TEXT NOT NULL,
        criado_em INTEGER NOT NULL,
        expira_em INTEGER NOT NULL,
        usado_por TEXT,
        usado_em INTEGER
      );
      CREATE INDEX hidra_controle_codigos_sala ON hidra_controle_codigos(sala_id);
      CREATE INDEX hidra_controle_codigos_por ON hidra_controle_codigos(criado_por,criado_em);
      CREATE TABLE hidra_controle_membros (
        sala_id INTEGER NOT NULL REFERENCES hidra_controle_salas(id) ON DELETE CASCADE,
        discord_id TEXT NOT NULL,
        entrou_em INTEGER NOT NULL,
        banido_em INTEGER,
        banido_por TEXT,
        motivo TEXT NOT NULL DEFAULT '',
        PRIMARY KEY(sala_id,discord_id)
      );`)
  },
  {
    version:69,
    name:"hidra_controle_cortesia",
    // Dias gr\u00e1tis do HIDRA Security dados pela organiza\u00e7\u00e3o (dono, 16 Dez 2026: "igual otimizador").
    up:db=>db.exec(`CREATE TABLE hidra_controle_cortesia (
        discord_id TEXT PRIMARY KEY,
        ate INTEGER NOT NULL,
        dado_por TEXT NOT NULL,
        atualizado_em INTEGER NOT NULL
      );`)
  },
  {
    version:70,
    name:"campeonato_do_jogador",
    // Criar campeonato pelo jogador (dono, 17 Dez 2026): custa R$ 1,00 (produto campeonato-1-real, pago pela carteira
    // ou Pix) e cada pagamento vale UM campeonato (order_id UNIQUE = o crédito só é gasto uma vez). Os dados que o
    // campeonato do site não tem ficam aqui: dias extras, anti-cheat e modo de resultado (manual ou API). No modo API
    // vale a API de resultados que já existia (game_api_keys): a chave do jogador é presa a UM campeonato (tournament_id).
    up:db=>db.exec(`ALTER TABLE game_api_keys ADD COLUMN tournament_id INTEGER;
      INSERT OR IGNORE INTO products(slug,name,description,price_cents,active,category)
        VALUES('campeonato-1-real','Criar campeonato','Taxa para criar um campeonato na BLACK HOLE: um pagamento, um campeonato.',100,1,'campeonato');
      CREATE TABLE campeonato_jogador (
        tournament_id INTEGER PRIMARY KEY REFERENCES tournaments(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        order_id INTEGER NOT NULL UNIQUE,
        formato TEXT NOT NULL DEFAULT '',
        dias_json TEXT NOT NULL DEFAULT '[]',
        auto_inicio INTEGER NOT NULL DEFAULT 1,
        anticheat INTEGER NOT NULL DEFAULT 0,
        sala_id INTEGER,
        resultado TEXT NOT NULL DEFAULT 'manual',
        api_key_id INTEGER,
        organizador_pct INTEGER NOT NULL DEFAULT 0,
        api_url TEXT,
        criado_em INTEGER NOT NULL
      );
      CREATE INDEX campeonato_jogador_owner ON campeonato_jogador(owner_id,criado_em);`)
  },
  {
    version:71,
    name:"camp_dinheiro",
    // Pagamentos do campeonato do jogador (dono, 18 Dez 2026). O caixa do prêmio = inscrições pagas + o que o
    // organizador põe do bolso (SÓ Pix: wallet_deposits.camp_id). Cada linha move dinheiro de from_id para to_id:
    // 'fundo' (organizador -> caixa), 'premio' (caixa -> jogador), 'sobra' (caixa -> organizador),
    // 'taxa' (devolve o R$ 1,00 ao apagar). Revertida = reverted_at. premio4 = prêmio do 4º lugar.
    up:db=>db.exec(`ALTER TABLE wallet_deposits ADD COLUMN camp_id INTEGER;
      ALTER TABLE campeonato_jogador ADD COLUMN premio4 TEXT;
      ALTER TABLE campeonato_jogador ADD COLUMN premios_json TEXT;
      ALTER TABLE campeonato_jogador ADD COLUMN pagar_com TEXT;
      CREATE TABLE camp_dinheiro (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tournament_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('fundo','premio','sobra','taxa')),
        from_id TEXT,
        to_id TEXT,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        place TEXT,
        registration_id INTEGER,
        deposit_id INTEGER,
        actor TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT
      );
      CREATE INDEX camp_dinheiro_t ON camp_dinheiro(tournament_id,kind);
      CREATE INDEX camp_dinheiro_to ON camp_dinheiro(to_id);
      CREATE INDEX camp_dinheiro_from ON camp_dinheiro(from_id);
      CREATE UNIQUE INDEX camp_dinheiro_premio ON camp_dinheiro(tournament_id,place,to_id) WHERE kind='premio' AND reverted_at IS NULL;
      CREATE UNIQUE INDEX camp_dinheiro_sobra ON camp_dinheiro(tournament_id) WHERE kind='sobra' AND reverted_at IS NULL;
      CREATE UNIQUE INDEX camp_dinheiro_taxa ON camp_dinheiro(tournament_id) WHERE kind='taxa';
      CREATE UNIQUE INDEX camp_dinheiro_dep ON camp_dinheiro(deposit_id) WHERE deposit_id IS NOT NULL;`)
  },
  {
    version:72,
    name:"partida_valendo",
    // Partida Valendo (dono, 20 Dez 2026), só no El Rush por enquanto: sala criada por um jogador (valor, NxN e a senha
    // da sala do jogo) ou fila de x1/duo/trio. Cada jogador paga a parte (carteira ou Pix); quando todos pagam, a senha
    // aparece. Os capitães informam quem ganhou; se discordarem, a staff decide. Sem taxa: o vencedor leva tudo.
    // pv_jogadores.pago_cents sai do saldo enquanto devolvido_em IS NULL; pv_premios entra no saldo do vencedor.
    // Sala personalizada (20 Dez 2026): nome, Battle Royale (vários times) ou Clash (2 times, rodadas), opções da partida,
    // espectadores e o dono aperta JOGAR para liberar a senha. lado = número do time (1..48).
    up:db=>db.exec(`CREATE TABLE pv_partidas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        origem TEXT NOT NULL CHECK(origem IN ('sala','fila')),
        criador_id TEXT,
        por_time INTEGER NOT NULL CHECK(por_time BETWEEN 1 AND 4),
        valor_cents INTEGER NOT NULL CHECK(valor_cents>0),
        codigo TEXT NOT NULL UNIQUE,
        senha TEXT,
        sala_jogo TEXT,
        status TEXT NOT NULL DEFAULT 'aberta' CHECK(status IN ('aberta','pagando','liberada','resultado','disputa','finalizada','cancelada')),
        nome TEXT,
        modo_jogo TEXT CHECK(modo_jogo IN ('br','clash')),
        times INTEGER NOT NULL DEFAULT 2 CHECK(times BETWEEN 2 AND 48),
        rodadas INTEGER CHECK(rodadas BETWEEN 1 AND 13),
        opcoes TEXT NOT NULL DEFAULT '',
        prazo_pagar TEXT,
        liberada_em TEXT,
        vencedor INTEGER CHECK(vencedor BETWEEN 1 AND 48),
        decidido_por TEXT,
        motivo TEXT,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        finalizada_em TEXT
      );
      CREATE INDEX pv_partidas_status ON pv_partidas(game_id,status);
      CREATE TABLE pv_jogadores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        discord_id TEXT NOT NULL,
        lado INTEGER NOT NULL CHECK(lado BETWEEN 1 AND 48),
        capitao INTEGER NOT NULL DEFAULT 0,
        pago_cents INTEGER NOT NULL DEFAULT 0,
        pago_em TEXT,
        deposito_id INTEGER,
        devolvido_em TEXT,
        entrou_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        saiu_em TEXT
      );
      CREATE UNIQUE INDEX pv_jogadores_um ON pv_jogadores(partida_id,discord_id) WHERE saiu_em IS NULL;
      CREATE INDEX pv_jogadores_conta ON pv_jogadores(discord_id);
      CREATE TABLE pv_resultados (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        lado INTEGER NOT NULL CHECK(lado BETWEEN 1 AND 48),
        discord_id TEXT NOT NULL,
        vencedor INTEGER NOT NULL CHECK(vencedor BETWEEN 1 AND 48),
        prova TEXT,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX pv_resultados_lado ON pv_resultados(partida_id,lado);
      CREATE TABLE pv_premios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        revertido_em TEXT
      );
      CREATE UNIQUE INDEX pv_premios_um ON pv_premios(partida_id,discord_id) WHERE revertido_em IS NULL;
      CREATE INDEX pv_premios_conta ON pv_premios(discord_id);
      CREATE TABLE pv_fila (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        por_time INTEGER NOT NULL CHECK(por_time BETWEEN 1 AND 4),
        valor_cents INTEGER NOT NULL CHECK(valor_cents>0),
        codigo TEXT NOT NULL UNIQUE,
        capitao_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'montando' CHECK(status IN ('montando','procurando','achou','saiu')),
        partida_id INTEGER,
        procurando_em TEXT,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX pv_fila_busca ON pv_fila(game_id,por_time,valor_cents,status);
      CREATE TABLE pv_fila_membros (
        fila_id INTEGER NOT NULL REFERENCES pv_fila(id),
        discord_id TEXT NOT NULL,
        entrou_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(fila_id,discord_id)
      );
      CREATE TABLE pv_espectadores (
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        discord_id TEXT NOT NULL,
        entrou_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(partida_id,discord_id)
      );
      CREATE TABLE pv_convites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fila_id INTEGER REFERENCES pv_fila(id),
        partida_id INTEGER REFERENCES pv_partidas(id),
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','expired','cancelled','blocked')),
        expires_at INTEGER NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX pv_convites_para ON pv_convites(to_id,status);
      CREATE INDEX pv_convites_fila ON pv_convites(fila_id,status);
      CREATE INDEX pv_convites_partida ON pv_convites(partida_id,status);
      ALTER TABLE wallet_deposits ADD COLUMN valendo_id INTEGER;
      ALTER TABLE wallet_deposits ADD COLUMN valendo_lado INTEGER;`)
  },
  {
    version:73,
    name:"bonus_convite_por_gasto",
    // Auditoria de dinheiro (dono, 21 Dez 2026): o bônus de R$ 4 do convite passa a sair quando o convidado GASTA R$ 20
    // no site (antes bastava depositar: conta falsa depositava, doava e o bônus virava saque). regra_gasto=1 marca os
    // bônus da regra nova: só esses saem se o gasto for devolvido. Os antigos (0) seguem a regra do estorno do depósito.
    up:db=>db.exec("ALTER TABLE referral_rewards ADD COLUMN regra_gasto INTEGER NOT NULL DEFAULT 0")
  },
  {
    version:74,
    name:"saque_na_hora",
    // Saque na hora (dono, 22 Dez 2026): revisao = motivos (JSON) de um saque segurado para o dono confirmar;
    // na_hora_em = quando o site mandou o Pix sozinho (conta no teto diário do site).
    up:db=>db.exec(`ALTER TABLE referral_withdrawals ADD COLUMN revisao TEXT;
      ALTER TABLE referral_withdrawals ADD COLUMN na_hora_em TEXT;`)
  },
  {
    version:75,
    name:"pv_estornos",
    // Partida Valendo (dono, 22 Dez 2026): depósito estornado (MED) de quem PERDEU uma partida já paga. A parte paga
    // com esse dinheiro volta de quem ganhou (de_id = quem pagou com o depósito estornado; discord_id = quem devolve).
    up:db=>db.exec(`CREATE TABLE pv_estornos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        deposito_id INTEGER NOT NULL,
        de_id TEXT NOT NULL,
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX pv_estornos_um ON pv_estornos(partida_id,de_id,discord_id);
      CREATE INDEX pv_estornos_ganhador ON pv_estornos(discord_id);
      CREATE INDEX pv_estornos_de ON pv_estornos(de_id);`)
  },
  {
    version:76,
    name:"fin_taxas",
    // Financeiro (dono, 22 Dez 2026: "taxa do Mercado Pago no dashboard, para o lucro mostrado ser o real, e um +
    // para adicionar outra taxa caso tenha"). taxa_cents = taxa REAL que o Mercado Pago informou no pagamento
    // (fee_details); sem ela o dashboard estima pela % da linha "Mercado Pago" de fin_taxas.
    up:db=>db.exec(`ALTER TABLE wallet_deposits ADD COLUMN taxa_cents INTEGER;
      ALTER TABLE orders ADD COLUMN taxa_cents INTEGER;
      CREATE TABLE fin_taxas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK(tipo IN ('mp','pct_entrada','pct_receita','fixo_mes','por_saque')),
        valor INTEGER NOT NULL CHECK(valor>=0),
        fixa INTEGER NOT NULL DEFAULT 0,
        criado_por TEXT,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO fin_taxas(nome,tipo,valor,fixa,criado_por) VALUES('Mercado Pago','mp',99,1,'sistema');`)
  },
  {
    version:77,
    name:"cancelar_saque_e_quem_paga",
    // Dono, 27 Dez 2026. cancelar_em: o jogador pediu para cancelar um saque que o Cofre já travou ("Vou pagar agora");
    // quem decide é o Cofre, que sabe se o Pix saiu. Partida Valendo (sala): paga='capitao' = o primeiro do time paga por
    // todos; premio_modo diz como o prêmio é dividido no time e patrocinio_pct é a parte extra do capitão.
    up:db=>db.exec(`ALTER TABLE referral_withdrawals ADD COLUMN cancelar_em TEXT;
      ALTER TABLE pv_partidas ADD COLUMN paga TEXT NOT NULL DEFAULT 'cada' CHECK(paga IN ('cada','capitao'));
      ALTER TABLE pv_partidas ADD COLUMN premio_modo TEXT NOT NULL DEFAULT 'igual' CHECK(premio_modo IN ('igual','capitao','patrocinio'));
      ALTER TABLE pv_partidas ADD COLUMN patrocinio_pct INTEGER NOT NULL DEFAULT 0 CHECK(patrocinio_pct BETWEEN 0 AND 90);`)
  },
  {
    version:78,
    name:"taxa_partida_valendo",
    // Partida Valendo com taxa (dono, 29 Dez 2026: 5%). taxa_pct = % gravada ao criar (as partidas que já existiam ficam
    // com 0: valia "sem taxa" quando a pessoa pagou); taxa_cents = quanto ficou com a BLACK HOLE quando o prêmio saiu.
    up:db=>db.exec(`ALTER TABLE pv_partidas ADD COLUMN taxa_pct REAL NOT NULL DEFAULT 0 CHECK(taxa_pct BETWEEN 0 AND 20);
      ALTER TABLE pv_partidas ADD COLUMN taxa_cents INTEGER NOT NULL DEFAULT 0;`)
  },
  {
    version:79,
    name:"situacoes_e_punicoes",
    // Negar partida e Resolver situação (dono, 29 Dez 2026). Situação aberta = saque dos jogadores da partida pausado.
    up:db=>db.exec(`CREATE TABLE pv_situacoes(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL UNIQUE,
        aberta_por TEXT NOT NULL,
        motivo TEXT,
        status TEXT NOT NULL DEFAULT 'aberta' CHECK(status IN ('aberta','concluida')),
        criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        concluida_por TEXT,
        concluida_em TEXT
      );
      CREATE INDEX pv_situacoes_status ON pv_situacoes(status);
      CREATE TABLE pv_punicoes(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK(tipo IN ('suspenso','banido')),
        ate INTEGER,
        motivo TEXT NOT NULL,
        situacao_id INTEGER,
        por TEXT NOT NULL,
        criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        tirada_em TEXT,
        tirada_por TEXT
      );
      CREATE INDEX pv_punicoes_conta ON pv_punicoes(discord_id,tipo);`)
  },
  {
    // Senha de saque (dono, 29 Dez 2026): regras em src/senha-saque.js.
    version:80,
    name:"senha_de_saque",
    up:db=>db.exec(`CREATE TABLE account_senha_saque(
        discord_id TEXT PRIMARY KEY,
        hash TEXT NOT NULL,
        criada_em INTEGER NOT NULL,
        erros INTEGER NOT NULL DEFAULT 0,
        travada_ate INTEGER NOT NULL DEFAULT 0
      );`)
  },
  {
    version:81,
    name:"diario",
    // Diário (dono, 30 Dez 2026): seis partidas de squad por dia, inscrição grátis, prêmio lançado pelo mediador.
    // di_jogadores guarda quem estava no squad na hora da inscrição; di_premios entra no saldo (uma vez por partida e jogador).
    up:db=>db.exec(`CREATE TABLE di_squads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        nome TEXT NOT NULL,
        capitao_id TEXT NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        desfeito_em TEXT
      );
      CREATE TABLE di_membros (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        squad_id INTEGER NOT NULL REFERENCES di_squads(id),
        discord_id TEXT NOT NULL,
        entrou_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        saiu_em TEXT
      );
      CREATE UNIQUE INDEX di_membros_um ON di_membros(discord_id) WHERE saiu_em IS NULL;
      CREATE INDEX di_membros_squad ON di_membros(squad_id);
      CREATE TABLE di_partidas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        dia TEXT NOT NULL,
        numero INTEGER NOT NULL CHECK(numero BETWEEN 1 AND 24),
        status TEXT NOT NULL DEFAULT 'aberta' CHECK(status IN ('aberta','finalizada','cancelada')),
        sala_id TEXT,
        senha TEXT,
        vencedor_id INTEGER,
        segundo_id INTEGER,
        terceiro_id INTEGER,
        decidido_por TEXT,
        finalizada_em TEXT,
        UNIQUE(game_id,dia,numero)
      );
      CREATE TABLE di_inscricoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES di_partidas(id),
        squad_id INTEGER NOT NULL REFERENCES di_squads(id),
        nome TEXT NOT NULL,
        na_sala_em TEXT,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        saiu_em TEXT
      );
      CREATE UNIQUE INDEX di_inscricoes_um ON di_inscricoes(partida_id,squad_id) WHERE saiu_em IS NULL;
      CREATE INDEX di_inscricoes_squad ON di_inscricoes(squad_id);
      CREATE TABLE di_jogadores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inscricao_id INTEGER NOT NULL REFERENCES di_inscricoes(id),
        discord_id TEXT NOT NULL,
        capitao INTEGER NOT NULL DEFAULT 0,
        visto_em TEXT,
        UNIQUE(inscricao_id,discord_id)
      );
      CREATE INDEX di_jogadores_quem ON di_jogadores(discord_id);
      CREATE TABLE di_premios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        partida_id INTEGER NOT NULL REFERENCES di_partidas(id),
        discord_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(partida_id,discord_id)
      );
      CREATE INDEX di_premios_quem ON di_premios(discord_id);
      -- Dias em que o Diário abre, escolhidos pelo mediador; os da mesma edição somam no Resultado Final.
      CREATE TABLE di_dias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        dia TEXT NOT NULL,
        edicao INTEGER NOT NULL,
        escolhido_por TEXT NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(game_id,dia)
      );
      CREATE TABLE di_mediadores (
        discord_id TEXT PRIMARY KEY,
        posto_por TEXT NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );`)
  },
  {
    version:82,
    name:"elo_visto",
    // Último rank comemorado de cada conta (dono, 30 Dez 2026): a subida aparece uma vez só, em qualquer aba ou aparelho.
    up:db=>db.exec("CREATE TABLE elo_visto(discord_id TEXT PRIMARY KEY,nivel INTEGER NOT NULL)")
  },
  {
    version:83,
    name:"fila_pronto",
    // Quem apertou Pronto no squad (dono, 31 Dez 2026). Vazio = ainda não; sai do squad, some junto.
    up:db=>db.exec("ALTER TABLE pv_fila_membros ADD COLUMN pronto_em TEXT")
  },
  {
    version:84,
    name:"valendo_combinado",
    // Pagar para outro jogador (dono, 31 Dez 2026): o squad combina quanto cada um paga e quanto cada um recebe se ganhar.
    // Vazio = cada um paga o valor da fila e o prêmio é dividido igual, como sempre foi.
    up:db=>db.exec(`ALTER TABLE pv_fila ADD COLUMN combinado INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_fila_membros ADD COLUMN paga_cents INTEGER;
      ALTER TABLE pv_fila_membros ADD COLUMN recebe_pct INTEGER;
      ALTER TABLE pv_jogadores ADD COLUMN deve_cents INTEGER CHECK(deve_cents IS NULL OR deve_cents>=0);
      ALTER TABLE pv_jogadores ADD COLUMN recebe_pct INTEGER CHECK(recebe_pct IS NULL OR recebe_pct BETWEEN 0 AND 100);`)
  },
  {
    version:85,
    name:"valendo_time_revanche",
    // Sala da Partida Valendo (dono, 31 Dez 2026): com o time completo, votação de capitão (pv_times.vota_ate, pv_votos) e o
    // capitão propõe quanto cada um paga e recebe (prop_*); só vale quando todos do time aceitam (prop_ok). Quem foi
    // expulso não volta sozinho. Revanche: quem quer jogar de novo fica em pv_revanche; a partida nova aponta para a antiga.
    up:db=>db.exec(`CREATE TABLE pv_times (
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        lado INTEGER NOT NULL,
        vota_ate INTEGER,
        votado INTEGER NOT NULL DEFAULT 0,
        prop_ate INTEGER,
        PRIMARY KEY(partida_id,lado)
      );
      CREATE TABLE pv_votos (
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        lado INTEGER NOT NULL,
        eleitor TEXT NOT NULL,
        alvo TEXT NOT NULL,
        PRIMARY KEY(partida_id,eleitor)
      );
      CREATE TABLE pv_revanche (
        partida_id INTEGER NOT NULL REFERENCES pv_partidas(id),
        discord_id TEXT NOT NULL,
        quer_em INTEGER NOT NULL,
        PRIMARY KEY(partida_id,discord_id)
      );
      ALTER TABLE pv_jogadores ADD COLUMN prop_cents INTEGER;
      ALTER TABLE pv_jogadores ADD COLUMN prop_pct INTEGER;
      ALTER TABLE pv_jogadores ADD COLUMN prop_ok INTEGER;
      ALTER TABLE pv_jogadores ADD COLUMN expulso INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_partidas ADD COLUMN revanche_de INTEGER;
      CREATE INDEX pv_partidas_revanche ON pv_partidas(revanche_de) WHERE revanche_de IS NOT NULL;`)
  },
  {
    version:86,
    name:"valendo_sala_protecoes",
    // Chat do time: cada um lê só o que foi dito depois que entrou no lado (última mensagem que já existia na hora).
    // pv_times.caiu_ate: o combinado aceito caiu porque o time mudou; o JOGAR espera até essa hora para todos verem.
    up:db=>db.exec(`ALTER TABLE pv_jogadores ADD COLUMN chat_desde INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_times ADD COLUMN caiu_ate INTEGER;`)
  },
  {
    version:87,
    name:"valendo_sala_pronto",
    // Sala da Partida Valendo (dono, 1 Jan 2027): entrar é de graça, cada um paga no PRONTO (pronto_em) e os capitães apertam
    // COMEÇAR (pv_times.comecou_em). prop_* , prop_ate e caiu_ate ficam sem uso. Sala que estava aberta na troca: o que foi
    // pago volta para a carteira e todos dão PRONTO.
    up:db=>db.exec(`ALTER TABLE pv_jogadores ADD COLUMN pronto_em INTEGER;
      ALTER TABLE pv_times ADD COLUMN comecou_em INTEGER;
      UPDATE pv_jogadores SET pago_cents=0,pago_em=NULL,deposito_id=NULL,deve_cents=NULL,recebe_pct=NULL
        WHERE saiu_em IS NULL AND partida_id IN (SELECT id FROM pv_partidas WHERE status='aberta');
      UPDATE pv_partidas SET paga='cada',premio_modo='igual',patrocinio_pct=0 WHERE status='aberta';`)
  },
  {
    version:88,
    name:"convite_por_elo",
    // Bônus de convite pelos elos de verdade (dono, 2 Jan 2027; src/convite.js): 'elo' = quem convidou, 'elo_ele' = o
    // convidado; level = posição do elo em src/rank.js. As linhas antigas ficam como estão.
    up:db=>db.exec(`CREATE TABLE referral_rewards_v88 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('affiliate','player','deposit','elo','elo_ele')),
        source_discord_id TEXT NOT NULL,
        level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 20),
        affiliate_level INTEGER,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        regra_gasto INTEGER NOT NULL DEFAULT 0,
        UNIQUE(kind,source_discord_id,level)
      );
      INSERT INTO referral_rewards_v88(id,discord_id,kind,source_discord_id,level,affiliate_level,amount_cents,created_at,regra_gasto)
        SELECT id,discord_id,kind,source_discord_id,level,affiliate_level,amount_cents,created_at,regra_gasto FROM referral_rewards;
      DROP TABLE referral_rewards;
      ALTER TABLE referral_rewards_v88 RENAME TO referral_rewards;
      CREATE INDEX referral_rewards_owner ON referral_rewards(discord_id,id);
      CREATE INDEX referral_rewards_origem ON referral_rewards(source_discord_id);`)
  },
  {
    version:89,
    name:"box_e_vale_inscricao",
    // Box ganha jogando (src/boxes.js) e vale-inscrição (src/vales.js), dono, 2 Jan 2027. O vale não duplica porque o
    // BANCO não deixa: uma linha por vale, que aponta para um pagamento só; o pagamento só aceita o vale que aponta para
    // ele; devolver o pagamento solta o vale na mesma transação (com pelo menos 1 dia para usar de novo).
    up:db=>db.exec(`CREATE TABLE boxes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        raridade TEXT NOT NULL CHECK(raridade IN ('comum','rara','epica','lendaria','singularidade')),
        motivo TEXT NOT NULL,
        ganha_em INTEGER NOT NULL,
        aberta_em INTEGER,
        aberta_mes TEXT,
        premio_tipo TEXT,
        premio_valor INTEGER NOT NULL DEFAULT 0,
        premio TEXT,
        UNIQUE(discord_id,motivo),
        CHECK((aberta_em IS NULL)=(premio IS NULL))
      );
      CREATE INDEX boxes_conta ON boxes(discord_id,aberta_em);
      CREATE INDEX boxes_mes ON boxes(aberta_mes,premio_tipo) WHERE aberta_em IS NOT NULL;
      CREATE UNIQUE INDEX boxes_singularidade ON boxes(motivo) WHERE raridade='singularidade';
      CREATE TRIGGER boxes_abre_uma_vez BEFORE UPDATE ON boxes WHEN OLD.aberta_em IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'box ja aberta'); END;
      CREATE TABLE itens_conta (
        discord_id TEXT NOT NULL,
        campo TEXT NOT NULL,
        item TEXT NOT NULL,
        box_id INTEGER NOT NULL UNIQUE REFERENCES boxes(id),
        criado_em INTEGER NOT NULL,
        PRIMARY KEY(discord_id,campo,item)
      );
      CREATE TABLE cupons_conta (
        codigo TEXT PRIMARY KEY,
        discord_id TEXT NOT NULL,
        pct INTEGER NOT NULL CHECK(pct BETWEEN 1 AND 30),
        box_id INTEGER NOT NULL UNIQUE REFERENCES boxes(id),
        expira_em INTEGER NOT NULL
      );
      CREATE INDEX cupons_conta_dono ON cupons_conta(discord_id);
      CREATE TABLE vales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        valor_cents INTEGER NOT NULL CHECK(valor_cents BETWEEN 100 AND 5000),
        box_id INTEGER NOT NULL UNIQUE REFERENCES boxes(id),
        criado_em INTEGER NOT NULL,
        expira_em INTEGER NOT NULL,
        usado_onde TEXT CHECK(usado_onde IN ('valendo','campeonato')),
        usado_ref INTEGER,
        usado_em INTEGER,
        CHECK((usado_onde IS NULL)=(usado_ref IS NULL))
      );
      CREATE INDEX vales_conta ON vales(discord_id,usado_ref);
      CREATE UNIQUE INDEX vales_um_por_pagamento ON vales(usado_onde,usado_ref) WHERE usado_ref IS NOT NULL;
      CREATE TRIGGER vales_fixo BEFORE UPDATE OF discord_id,valor_cents,box_id ON vales
        BEGIN SELECT RAISE(ABORT,'vale nao muda de dono nem de valor'); END;
      CREATE TRIGGER vales_um_lugar BEFORE UPDATE OF usado_ref ON vales WHEN OLD.usado_ref IS NOT NULL AND NEW.usado_ref IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'vale ja usado'); END;
      ALTER TABLE pv_fila_membros ADD COLUMN usar_vale INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_jogadores ADD COLUMN vale_id INTEGER;
      ALTER TABLE squad_payments ADD COLUMN vale_id INTEGER;
      CREATE UNIQUE INDEX pv_jogadores_vale ON pv_jogadores(vale_id) WHERE vale_id IS NOT NULL AND devolvido_em IS NULL;
      CREATE UNIQUE INDEX squad_payments_vale ON squad_payments(vale_id) WHERE vale_id IS NOT NULL AND status='approved';
      CREATE TRIGGER pv_jogadores_vale_ins BEFORE INSERT ON pv_jogadores WHEN NEW.vale_id IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'vale so entra por vales.prender'); END;
      CREATE TRIGGER squad_payments_vale_ins BEFORE INSERT ON squad_payments WHEN NEW.vale_id IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'vale so entra por vales.prender'); END;
      CREATE TRIGGER pv_jogadores_vale_upd BEFORE UPDATE OF vale_id ON pv_jogadores
        WHEN NEW.vale_id IS NULL OR OLD.vale_id IS NOT NULL OR NEW.devolvido_em IS NOT NULL OR NEW.pago_em IS NULL
          OR NOT EXISTS(SELECT 1 FROM vales v WHERE v.id=NEW.vale_id AND v.usado_onde='valendo' AND v.usado_ref=NEW.id AND v.discord_id=NEW.discord_id AND v.valor_cents>=NEW.pago_cents)
        BEGIN SELECT RAISE(ABORT,'vale invalido'); END;
      CREATE TRIGGER squad_payments_vale_upd BEFORE UPDATE OF vale_id ON squad_payments
        WHEN NEW.vale_id IS NULL OR OLD.vale_id IS NOT NULL OR NEW.status<>'approved'
          OR NOT EXISTS(SELECT 1 FROM vales v WHERE v.id=NEW.vale_id AND v.usado_onde='campeonato' AND v.usado_ref=NEW.id AND v.discord_id=NEW.discord_id AND v.valor_cents>=NEW.amount_cents)
        BEGIN SELECT RAISE(ABORT,'vale invalido'); END;
      CREATE TRIGGER pv_jogadores_vale_volta AFTER UPDATE OF devolvido_em ON pv_jogadores
        WHEN NEW.vale_id IS NOT NULL AND OLD.devolvido_em IS NULL AND NEW.devolvido_em IS NOT NULL
        BEGIN UPDATE vales SET usado_onde=NULL,usado_ref=NULL,usado_em=NULL,expira_em=MAX(expira_em,(CAST(strftime('%s','now') AS INTEGER)+86400)*1000)
          WHERE id=NEW.vale_id AND usado_onde='valendo' AND usado_ref=NEW.id; END;
      CREATE TRIGGER squad_payments_vale_volta AFTER UPDATE OF status ON squad_payments
        WHEN NEW.vale_id IS NOT NULL AND OLD.status='approved' AND NEW.status='refunded'
        BEGIN UPDATE vales SET usado_onde=NULL,usado_ref=NULL,usado_em=NULL,expira_em=MAX(expira_em,(CAST(strftime('%s','now') AS INTEGER)+86400)*1000)
          WHERE id=NEW.vale_id AND usado_onde='campeonato' AND usado_ref=NEW.id; END;
      -- Pagamento com vale devolvido não volta a valer: o vale já está solto e pode estar em outro lugar.
      CREATE TRIGGER pv_jogadores_vale_fim BEFORE UPDATE OF devolvido_em ON pv_jogadores
        WHEN OLD.vale_id IS NOT NULL AND OLD.devolvido_em IS NOT NULL AND NEW.devolvido_em IS NULL
        BEGIN SELECT RAISE(ABORT,'pagamento com vale ja devolvido'); END;
      CREATE TRIGGER squad_payments_vale_fim BEFORE UPDATE OF status ON squad_payments
        WHEN OLD.vale_id IS NOT NULL AND OLD.status='refunded' AND NEW.status<>'refunded'
        BEGIN SELECT RAISE(ABORT,'pagamento com vale ja devolvido'); END;`)
  },
  {
    version:90,
    name:"passe_mensal_e_box_da_carteira",
    // Passe Elite por 30 dias, com 10 Sem Taxa; Box aberta com o saldo e o caixa separado delas (dono, 2 Jan 2027).
    // 100% do que se paga em Box sai do lucro: fica em box_compras e a organização registra as entregas em box_entregas.
    up:db=>db.exec(`ALTER TABLE passe_elite ADD COLUMN inicio_em INTEGER;
      ALTER TABLE passe_elite ADD COLUMN fim_em INTEGER;
      UPDATE passe_elite SET inicio_em=CAST(strftime('%s',created_at) AS INTEGER)*1000,fim_em=CAST(strftime('%s',created_at) AS INTEGER)*1000+30*86400000;
      DROP INDEX passe_elite_unico;
      CREATE UNIQUE INDEX passe_elite_periodo ON passe_elite(discord_id,inicio_em) WHERE reverted_at IS NULL;
      CREATE INDEX passe_elite_ativo ON passe_elite(discord_id,fim_em);

      -- Visual ganho no passe: fica com a pessoa mesmo sem renovar. campo '_' é a marca de conta já conferida.
      CREATE TABLE passe_itens (
        discord_id TEXT NOT NULL,
        campo TEXT NOT NULL,
        item TEXT NOT NULL,
        criado_em INTEGER NOT NULL,
        PRIMARY KEY(discord_id,campo,item)
      );

      -- Sem Taxa: um por linha, gasto só quando a pessoa ganha a partida.
      CREATE TABLE sem_taxa (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        passe_id INTEGER NOT NULL REFERENCES passe_elite(id),
        n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 50),
        expira_em INTEGER NOT NULL,
        usado_ref INTEGER UNIQUE,
        usado_em INTEGER,
        valor_cents INTEGER NOT NULL DEFAULT 0,
        cancelado_em INTEGER,
        UNIQUE(passe_id,n)
      );
      CREATE INDEX sem_taxa_conta ON sem_taxa(discord_id,usado_ref);
      CREATE TRIGGER sem_taxa_uma_vez BEFORE UPDATE OF usado_ref,discord_id,valor_cents ON sem_taxa WHEN OLD.usado_ref IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'sem taxa ja usado'); END;
      ALTER TABLE pv_fila_membros ADD COLUMN usar_sem_taxa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_jogadores ADD COLUMN sem_taxa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pv_partidas ADD COLUMN sem_taxa_cents INTEGER NOT NULL DEFAULT 0;

      -- Box comprada com o saldo. A chave vem da tela: o mesmo clique repetido não compra duas vezes.
      CREATE TABLE box_compras (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_id TEXT NOT NULL,
        raridade TEXT NOT NULL CHECK(raridade IN ('comum','rara','epica','lendaria')),
        valor_cents INTEGER NOT NULL CHECK(valor_cents>0),
        chave TEXT NOT NULL,
        box_id INTEGER UNIQUE REFERENCES boxes(id),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reverted_at TEXT,
        UNIQUE(discord_id,chave)
      );
      CREATE INDEX box_compras_conta ON box_compras(discord_id,reverted_at);
      CREATE TRIGGER box_compras_fixa BEFORE UPDATE OF discord_id,raridade,valor_cents,chave ON box_compras
        BEGIN SELECT RAISE(ABORT,'compra de box nao muda'); END;
      CREATE TABLE box_entregas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        valor_cents INTEGER NOT NULL CHECK(valor_cents>0),
        para TEXT NOT NULL,
        comprovante TEXT,
        admin_id TEXT NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        desfeita_em TEXT
      );

      -- Lendária e Singularidade entregam um conjunto: a mesma Box pode dar mais de um item, cada item uma vez por conta.
      CREATE TABLE itens_conta_90 (
        discord_id TEXT NOT NULL,
        campo TEXT NOT NULL,
        item TEXT NOT NULL,
        box_id INTEGER NOT NULL REFERENCES boxes(id),
        criado_em INTEGER NOT NULL,
        PRIMARY KEY(discord_id,campo,item)
      );
      INSERT INTO itens_conta_90 SELECT discord_id,campo,item,box_id,criado_em FROM itens_conta;
      DROP TABLE itens_conta;
      ALTER TABLE itens_conta_90 RENAME TO itens_conta;
      CREATE INDEX itens_conta_box ON itens_conta(box_id);

      -- Box aberta continua fechada a mudanças; só a marca de estorno da compra pode entrar depois.
      ALTER TABLE boxes ADD COLUMN estornada_em INTEGER;
      DROP TRIGGER boxes_abre_uma_vez;
      CREATE TRIGGER boxes_abre_uma_vez BEFORE UPDATE OF discord_id,raridade,motivo,ganha_em,aberta_em,aberta_mes,premio_tipo,premio_valor,premio ON boxes
        WHEN OLD.aberta_em IS NOT NULL BEGIN SELECT RAISE(ABORT,'box ja aberta'); END;
      CREATE TRIGGER boxes_estorno_uma_vez BEFORE UPDATE OF estornada_em ON boxes WHEN OLD.estornada_em IS NOT NULL
        BEGIN SELECT RAISE(ABORT,'box ja estornada'); END;`)
  }
]);

function validate(migrations){
  let previous=0;
  for(const m of migrations){
    if(!Number.isInteger(m.version)||m.version<=previous)
      throw new Error("Migrações devem ter versões inteiras, únicas e crescentes.");
    if(typeof m.name!=="string"||!m.name||typeof m.up!=="function")
      throw new Error(`Migração ${m.version} sem nome ou sem função up.`);
    previous=m.version;
  }
}

/** Aplica as migrações pendentes. Retorna as versões aplicadas nesta chamada. */
function runMigrations(db,migrations=MIGRATIONS){
  validate(migrations);
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const done=new Set(db.prepare("SELECT version FROM schema_migrations").all().map(r=>r.version));
  const pending=migrations.filter(m=>!done.has(m.version));
  if(!pending.length)return [];
  // Migrações rodam com as chaves estrangeiras DESLIGADAS: uma reconstrução de tabela
  // (DROP/RENAME, p.ex. a v13) não pode apagar linhas-filhas em cascata. O estado original
  // é restaurado no fim. foreign_keys não muda dentro de transação, por isso fica aqui fora.
  const fkRow=db.prepare("PRAGMA foreign_keys").get();
  const fkWasOn=Boolean(fkRow&&(fkRow.foreign_keys===1||fkRow.foreign_keys===true));
  if(fkWasOn)db.exec("PRAGMA foreign_keys=OFF");
  const applied=[];
  try{
    for(const m of pending){
      db.exec("BEGIN IMMEDIATE");
      try{
        m.up(db);
        db.prepare("INSERT INTO schema_migrations(version,name) VALUES(?,?)").run(m.version,m.name);
        db.exec("COMMIT");
      }catch(error){
        db.exec("ROLLBACK");
        throw new Error(`Migração ${m.version} (${m.name}) falhou e foi revertida: ${error.message}`);
      }
      applied.push(m.version);
    }
  }finally{
    if(fkWasOn)db.exec("PRAGMA foreign_keys=ON");
  }
  return applied;
}

function appliedMigrations(db){
  return db.prepare("SELECT version,name,applied_at FROM schema_migrations ORDER BY version").all();
}

module.exports={MIGRATIONS,runMigrations,appliedMigrations};
