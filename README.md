# 🏆 BLACK HOLE CUP — WinnersCup Avançado 1.2

**Bot para Discord, site e painel oficial de resultados BLACK HOLE**, feito em Node.js 22+ com SQLite embutido e API Mercado Pago Checkout Pro. Interface em português e design escuro responsivo.

> **Estado do projeto:** base implementada e testes de regras de negócio executados localmente. A integração real com Discord/Mercado Pago depende da instalação dos pacotes, das credenciais válidas, de um domínio HTTPS e dos testes completos com contas de teste. **Não ative cobranças reais antes da homologação.**

## 🛡️ Mercado Pago — etapa de preparação para produção

A integração Checkout Pro foi endurecida para produção, mas **não está habilitada para cobranças reais**.
Em 08/11/2026 foram aprovados 42 testes locais. As credenciais de produção e um domínio estável permanecem pendentes.
Use o roteiro atualizado em docs/MERCADO-PAGO-PRODUCAO.md. O script seguro scripts/configurar-mercado-pago-producao.ps1 recebe as credenciais diretamente no PC e mantém MP_PAYMENTS_ENABLED=false.
Torneios pagos e a conciliação manual ficam bloqueados enquanto a integração não estiver pronta. Torneios gratuitos continuam disponíveis.

---

## ✦ Atualização 1.2 — Resultado final BLACK HOLE + Discord + site

O novo painel **BLACK HOLE** utiliza os pontos existentes no banco de dados, não uma imagem estática editada manualmente. Inclui visual roxo e preto com anel de buraco negro, pódio 2–1–3, tabela completa, kills, mortes, partidas e destaque individual. O site também recebeu controles administrativos de homologação.

**Rotas do site:**

- `/torneio/ID/resultado-final` — classificação oficial geral com pódio, somente após homologação.
- `/torneio/ID/queda/N/resultado` — resultado oficial da queda N, somente após homologação.
- `/admin/torneio/ID/resultado-final` — prévia visual protegida por login de staff, mesmo antes de publicar.
- `/admin/torneio/ID/resultado-final?queda=N` — prévia da queda específica.
- `/admin/torneio/ID/pontuacao` — área de **homologar ou reabrir** resultados.
- `/api/public/tournaments/ID/results` — JSON público com resultados homologados, sem dados financeiros.

**Passo a passo da organização:**

1. Feche inscrições no Discord ou painel; resolva reservas pendentes e cadastre os resultados das equipes.
2. Abra **Gerenciar placar avançado** no site e marque cada queda como **Encerrada**.
3. Confira kills, mortes, classificação e pontuação; clique em **Homologar queda**. Ela ganha imediatamente o próprio painel oficial público.
4. Repita nas demais quedas. Só depois clique em **Homologar campeonato** para publicar o pódio final.
5. No Discord, execute `/campeonato divulgar-resultado id:ID` para anunciar a classificação completa, ou acrescente `queda:N` para anunciar apenas uma partida. Um botão leva ao painel do site.
6. Se encontrar erro, use **Reabrir final** e depois **Reabrir queda** antes de fazer correções. Corrija e homologue de novo. A trilha de auditoria preserva a operação.

**Proteções:** resultados não homologados não podem ser divulgados como oficiais pelo bot nem servidos nas rotas públicas finais. Homologação exige inscrições fechadas, pagamentos pendentes resolvidos, queda encerrada e pelo menos duas equipes pontuadas. A final exige todas as quedas homologadas. O sistema bloqueia edição de quedas e regras congeladas; em caso de estorno de uma inscrição confirmada, a homologação é invalidada para revisão. Só administradores do Discord podem alterar publicações pelo site.

**Demonstrações offline:** `PREVIA-07-RESULTADO-OFICIAL.html`, `PREVIA-08-RESULTADO-DA-QUEDA.html` e `PREVIA-09-VISUALIZACAO-ADMIN.html`, além das imagens PNG para desktop e celular. São dados simulados, não pagamentos reais.

> MVP: quando não há dados individuais completos em todas as partidas, o site identifica o destaque como **dados parciais**, evitando anunciar um vencedor de MVP sem estatísticas suficientes.

---

## 🎯 Atualização 1.1 — Central de pontuação

**Implementado e testado localmente:**

- **Painel público de pontuação:** `/torneio/:id/pontuacao`; ranking por equipe com pontos, partidas, vitórias, kills, mortes, melhor colocação e cada queda separada.
- **Painel de organização:** `/admin/torneio/:id/pontuacao`, acessível somente após login Discord e permissão de staff.
- **Configuração por partida:** personalize o nome da queda, arena/mapa, data/hora local de Bahia, estado **agendada / em andamento / encerrada**.
- **Cálculo personalizável:** cada posição pode receber pontos diferentes, com pontos por kill, penalidade por morte e bônus/ajuste na partida. Fórmula automática: `pontos da posição + (kills × pontos por kill) − (mortes × penalidade) + bônus`.
- **Editar qualquer resultado:** equipe, queda, colocação, kills, mortes, bônus e total manual com justificativa. Alterações são registradas em auditoria. É possível excluir resultados lançados incorretamente.
- **Recalcular regras:** mudar a tabela de colocação, pontos por kill ou penalidade por morte recalcula partidas anteriores automaticamente, preservando totais manuais justificados.
- **Estatísticas individuais de jogadores:** kills e mortes por jogador e por queda; ao ativar o modo individual, os dados são somados ao total do time. O painel solicita confirmação antes de substituir estatísticas manuais da equipe.
- **Ranking MVP:** jogadores com partidas individualizadas, kills, mortes e K/D.
- **Exportar CSV:** resultados por queda e classificação geral, com prevenção contra injeção de fórmulas em planilhas.
- **Discord:** `/campeonato placar`, `/campeonato classificacao` e `/campeonato resultado` (agora também aceita mortes e bônus).
- **Migração SQLite automática:** adiciona campos e tabelas para a pontuação avançada sem descartar torneios do banco anterior. Faça backup do banco antes de atualizar em produção.
- **Layout:** novas tabelas de classificação, painéis de indicadores e formulários responsivos; versão mobile conferida em 390 px.

### Como operar a pontuação

1. Entre em **Área da organização** com Discord e selecione o campeonato.
2. Clique em **Gerenciar placar avançado**.
3. Ajuste a tabela de posições e os valores de kills/mortes, se necessário.
4. Configure as **partidas/rodadas** (nome, mapa, horário e status).
5. Em **Lançar resultado**, selecione a queda e o time; informe posição, kills e mortes. Para corrigir um lançamento, abra a queda e escolha **Editar** na linha do time.
6. Se quiser o MVP, abra **Estatística por jogador**, registre kills/mortes e confirme a substituição do total anterior quando solicitado.
7. Compartilhe o painel público ou exporte o CSV de resultados.

### Prévias offline (sem dinheiro, contas nem servidor real)

- `PREVIA-05-PLACAR-POR-QUEDAS.html` — classificação por partidas/queda, kills, mortes, pontos e ranking de jogadores.
- `PREVIA-06-EDITAR-PONTUACAO.html` — configuração de rodada, tabela de regras, editor de equipe/jogador, histórico de alterações e exportações.
- `PREVIA-05-PLACAR.png` e `PREVIA-06-EDITOR.png` — capturas das telas para inspeção visual.
- `npm run preview` recria os HTMLs de demonstração com jogadores fictícios, incluindo os resultados oficiais simulados da versão 1.2.

**Atenção:** esses HTMLs são prévias estáticas. Os formulários realmente salvam dados **somente quando o bot e o servidor web estão instalados e autenticados**. Não insira chaves ou tokens nos arquivos de prévia.

### Banco de dados em produção

Por segurança, mantenha uma cópia de backup antes da migração e use `DB_PATH` apontando para um diretório local **fora de pastas sincronizadas por OneDrive**, caso a pasta Vídeos seja sincronizada. Banco SQLite com arquivos WAL sincronizados pode provocar inconsistências.

---

## O que vem implementado

- **Criação e publicação de torneios** por comandos Discord e pelo painel web administrativo.
- **Modos solo, duo e equipe**, de 1 a 10 jogadores, escalações e nomes de times.
- **Modal de inscrição no Discord**, com nome da equipe, capitão e lista de jogadores.
- **Controle de vagas**, incluindo reservas temporárias de 25 minutos para cobrança.
- **Mercado Pago Checkout Pro** com link externo seguro, expiração e identificação da inscrição.
- **Webhooks HMAC-SHA256**, consulta de transação pela API oficial, verificação de valor, moeda, ambiente e referência antes de confirmar.
- **Idempotência**: reenviar um webhook aprovado não duplica inscrição.
- **Pagamentos atrasados, divergentes, devolvidos ou duplicados** separados para revisão; não liberam vagas automaticamente quando houver dúvida.
- **Confirmação automática no Discord**, atualização do anúncio e avisos privados para staff.
- **Painel web público** com campeonatos, escalações, ocupação das vagas, prêmios e classificação.
- **Painel administrativo web** com login Discord OAuth2, acesso só para o dono do servidor ou IDs em ADMIN_DISCORD_IDS, proteções CSRF e controle de acesso.
- **Edição de campeonato e de escalações** pelo painel (com restrições após registro de inscrições).
- **Gestão de resultados** por partida/queda, classificação, abates, mortes, bônus e pontuação configurável; classificação automática, CSV e trilha de auditoria.
- **Persistência local SQLite** e variáveis de ambiente para segredos, sem senha ou token dentro do código.

## Pastas

```text
WinnersCup-Avancado/
├── .env.example             Modelo de credenciais
├── .gitignore               Ignora segredos e banco de dados
├── README.md                Este guia
├── package.json             Scripts/dependências
├── src/
│   ├── scoring.js            Regras, validações e cálculo de pontuação
│   ├── index.js              Inicialização do bot e servidor
│   ├── discord.js            Comandos, botões, modais, notificações
│   ├── http.js               Site, OAuth, webhooks e endpoints
│   ├── store.js              Dados, validações, pontuação, transações
│   ├── schema.sql            Estrutura SQLite
│   ├── mercadopago.js        Preferências e consultas de pagamentos
│   ├── security.js           Assinatura webhook, validação de entradas
│   └── config.js             Configurações
├── web/
│   ├── scoreboard.js         Central de placar e administração por queda
│   ├── scoreboard-client.js  Cálculo de prévia de pontos no navegador
│   ├── final.js              Novo pódio e painel oficial por queda/final
│   └── final.css             Identidade BLACK HOLE, responsiva
│   ├── views.js              Telas públicas/admin
│   └── style.css             Design responsivo
├── test/core.test.js         Testes da versão anterior
├── test/scoring.test.js      Testes de quedas, kills, mortes e regras
├── test/official.test.js     Testes de homologação, edição e resultados
├── scripts/build-preview.js Gera telas demonstrativas com dados fictícios
└── data/                    Banco SQLite (criado na primeira execução)
```

## 1. Instalação no Windows

1. Extraia `WinnersCup-Avancado.zip` para a pasta **Vídeos** do computador que vai hospedar o bot.
2. Instale [Node.js 22.13 ou superior](https://nodejs.org/), se necessário.
3. Abra o PowerShell na pasta do bot. Use os comandos abaixo:

```powershell
# Caso o PowerShell bloqueie scripts npm.ps1, use npm.cmd
npm.cmd install
Copy-Item .env.example .env
notepad .env
npm.cmd test
npm.cmd start
```

**Importante:** não use `npm install` antes de estar na pasta do projeto. Faça backup do SQLite antes de atualizar uma instalação anterior. Não envie `.env` nem a pasta `data` para repositórios públicos.

## 2. Criar o Bot Discord

1. Acesse o [Discord Developer Portal](https://discord.com/developers/applications).
2. Crie um aplicativo e o bot. Copie **Bot Token**, **Application ID** e **Client Secret**.
3. Preencha em `.env`: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`.
4. Preencha `DISCORD_GUILD_ID` com o ID do servidor onde os torneios acontecerão.
5. Instale o aplicativo no servidor com os escopos `bot` e `applications.commands`, permitindo visualizar canais, enviar mensagens, embeds e ler histórico de mensagens.
6. Quem gere eventos é o **dono do servidor ou IDs em `ADMIN_DISCORD_IDS`** (lista separada por vírgulas). Ter Gerenciar Servidor ou Administrador sozinho não basta.
7. Escolha um canal privado de auditoria e configure `STAFF_LOG_CHANNEL_ID`, se desejar.

O bot registra os comandos slash apenas no servidor configurado.

## 3. Mercado Pago

1. Acesse [Mercado Pago Developers](https://www.mercadopago.com.br/developers/pt).
2. Crie uma aplicação para a conta recebedora, habilite o Checkout Pro e verifique os requisitos da conta.
3. Preencha `MP_ACCESS_TOKEN` usando as credenciais apropriadas de **teste** primeiro.
4. Em **Webhooks**, configure a URL `https://seu-dominio.com/webhooks/mercadopago` e habilite o evento **Pagamentos**. Copie a chave secreta de assinatura para `MP_WEBHOOK_SECRET`.
5. Configure `PUBLIC_BASE_URL=https://seu-dominio.com` e o redirecionamento OAuth no Discord: `https://seu-dominio.com/admin/callback`.
6. Defina `MP_SANDBOX=true` apenas ao usar o ambiente de teste apropriado, e **verifique as regras atuais da conta** sobre links de teste. Em produção use `false` e credenciais de produção, somente após homologar.
7. Faça testes ponta a ponta: pagamento aprovado, pendente, vencido, webhook repetido, estorno, divergência de valor e conexão interrompida.

**Não basta abrir `localhost` na internet.** O Mercado Pago precisa acessar o webhook via URL pública HTTPS. Utilize hospedagem segura ou proxy reverso confiável. Mantenha o Node em `127.0.0.1` quando houver proxy local; configure `BIND_HOST` apenas se necessário. Não exponha o banco de dados na web.

**Fluxo do dinheiro:** o bot **não recebe dados de cartão e não envia prêmios automaticamente**. Ele encaminha o participante para o Checkout Pro e confere o pagamento aprovado na API. Prêmios e reembolsos são operados pela organização no Mercado Pago; eventos discrepantes exigem revisão humana.

## 4. Comandos disponíveis

| Comando | Ação | Acesso |
|---|---|---|
| `/campeonato criar` | Define regras, vagas, formato, prêmios e taxa | Organização |
| `/campeonato publicar id:` | Publica anúncio com botões e abre evento | Organização |
| `/campeonato fechar id:` | Fecha novas inscrições | Organização |
| `/campeonato reabrir id:` | Reabre evento não cancelado | Organização |
| `/campeonato cancelar id:` | Cancela evento sem inscrições pagas | Organização |
| `/campeonato listar` | Lista últimos campeonatos | Todos |
| `/campeonato inscritos id:` | Lista equipes, jogadores e status | Organização |
| `/campeonato exportar id:` | Exporta CSV compatível com Excel | Organização |
| `/campeonato resultado id: inscricao: rodada: colocacao: abates:` | Lança pontuação | Organização |
| `/campeonato classificacao id:` | Exibe ranking por pontuação | Todos |
| `/campeonato conferir id:` | Consulta cobranças pendentes na API | Organização |
| `/minha-inscricao campeonato:` | Consulta a própria inscrição | Participante |

**A inscrição do jogador é pelo botão verde "Realizar inscrição" no anúncio**; o modal solicita equipe, capitão e jogadores. Para eventos pagos, o bot devolve um botão de pagamento privado. O nome do time é único no campeonato e a vaga só vira confirmada mediante aprovação.

## 5. Painéis web

- `/` — vitrine de campeonatos.
- `/torneio/123` — detalhes, equipes, escalações, classificação e vagas.
- `/admin` — gestão (login Discord OAuth2; dono do servidor ou IDs em ADMIN_DISCORD_IDS).
- `/admin/torneio/123` — editar evento, alterar escalação, fechar/reabrir, inserir resultados, exportar CSV e visualizar status financeiro.
- `/api/public/tournaments` — API pública de leitura, própria para futuros sites ou apps móveis.
- `/health` — verificação de saúde simples do servidor.

O painel **não** expõe IDs de pagamentos no site público e não dá permissão administrativa apenas porque um visitante conhece a URL.

## 6. Sistema de pontuação

- 1º lugar: **12 pontos**; 2º: **9**; 3º: **7**; 4º: **5**; 5º: **4**; 6º: **3**; 7º: **2**; 8º: **1**; demais: 0.
- Cada abate acrescenta **1 ponto**.
- Classificação final: pontos totais, depois vitórias, depois abates.
- O resultado da mesma rodada/equipe pode ser corrigido, sem criar contagem dupla; correções ficam em auditoria.

As regras poderão ser parametrizadas na evolução do produto. Antes de usar resultados reais, publique o regulamento para jogadores.

## 7. Restrições e cuidados de produção

1. O código foi criado como **base sólida**, não como integração financeira homologada. Sem credenciais não há cobrança, login administrativo real ou notificações reais.
2. **Sem sistema de reembolso automático**: tratativa pelo Mercado Pago com trilha de auditoria. Não transfira prêmios sem verificação adicional dos ganhadores.
3. Inscrições pendentes mantêm a vaga por **25 minutos**. Pagamentos que chegarem depois, ou após encerramento da reserva, são marcados para revisão manual, evitando vender vagas inexistentes.
4. A checagem manual busca até **15 inscrições por execução** e depende de limites da API.
5. Para operar 24/7, hospede com HTTPS, backup periódico do SQLite e supervisor de processos (NSSM, PM2 ou serviço equivalente). **Um único processo** deve abrir este arquivo SQLite.
6. O banco inclui nomes de jogadores, IDs do Discord e IDs de pagamento. Informe aos participantes sobre tratamento e publicação de escalações, defina retenção e proteja backups em conformidade com a LGPD.
7. Consulte requisitos jurídicos, tributários, regras da plataforma e condições do Mercado Pago para torneios pagos com premiação. Não presuma autorização automática para competições com taxa de inscrição.
8. Os arquivos `PREVIA-*.html` contêm **dados totalmente fictícios** e funcionam offline apenas para mostrar a aparência dos painéis.

## Verificação rápida

```powershell
npm.cmd run check
npm.cmd test
npm.cmd start
```

No primeiro momento, os **testes automatizados podem rodar sem credenciais**. Para validar o Discord e o Mercado Pago de verdade, é obrigatório configurar as contas e realizar uma compra de teste aprovada.

---

Feito para evolução: futuras melhorias possíveis incluem check-in e confirmação de presença, atualização de escalação pelo capitão com convite a outros jogadores, disputas chaveadas, listas de espera, regras de pontos personalizáveis por torneio, múltiplos servidores, relatórios XLSX, antispam, logs estruturados e conciliação em lote em tarefas agendadas.

## Instalação assistida no Windows

Se preferir, após extrair o arquivo ZIP use `INSTALAR-WINDOWS.bat` e depois `INICIAR-WINDOWS.bat`. O primeiro instala dependências, executa verificações e gera `.env` se não existir; as chaves precisam ser inseridas privadamente pelo responsável da aplicação.
