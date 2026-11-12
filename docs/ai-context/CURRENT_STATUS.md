# Estado atual — 12 de novembro de 2026

## Código local

- Fonte: `C:\Users\Henrique\Videos\Black-Hole-Cup\WinnersCup-Avancado`
- Branch de trabalho: `redesign/v2`
- Baseline antes desta centralização: `80895a8`
- Histórico: 43 commits alcançáveis antes dos novos commits de centralização
- Remoto anterior: nenhum configurado

O redesign inclui portal de login privado, home, conta/dashboard, perfil, guildas, torneios, painel administrativo, loja e design system preto-e-luz. A mudança local mais recente troca a entrada de guilda por uma demonstração visual de ID numérico de oito dígitos com confirmação automática; o backend real desse ID ainda não foi criado.

## Fases

Fases 0 a 5 estão marcadas concluídas no plano mestre. Fases 6 a 12 têm implementação substancial, mas continuam marcadas parciais por aprovações, polimento ou validação externa. Fase 13 (produção) permanece pendente.

## Verificações

Após a documentação e a revisão independente, `npm run verify` passou com 229 testes e checagem de sintaxe. Todos os scripts PowerShell publicados passaram pelo parser, os scripts Node publicados passaram por `node --check` e a imagem Docker foi construída localmente com sucesso.

A inspeção inicial de segredos encontrou candidatos somente no arquivo local ignorado `.env`. Nenhum candidato foi encontrado no histórico Git alcançável. Valores não foram exibidos nem copiados.

Três scripts legados continuam preservados localmente, mas foram excluídos da publicação:

- `scripts/configurar-mercado-pago.ps1`: a opção anunciada como teste não redefine todos os controles usados pela aplicação e poderia manter uma configuração anterior de produção;
- `scripts/configurar-squarecloud-bot.js`: apresenta-se como homologação, mas aponta para o aplicativo principal da Square Cloud e altera variáveis remotas;
- `scripts/homologar-assinatura-webhook.js`: promete remover o evento sintético, porém não executa limpeza e pode deixar dado de teste no Worker remoto.

Os scripts publicados usam uma allowlist explícita no `.gitignore`.

## GitHub

Repositório criado como privado: `https://github.com/mchenriqueolivans-art/black-hole-project`. O SHA da publicação deve ser conferido com `git ls-remote origin refs/heads/main` e comparado a `git rev-parse HEAD`; ele não é gravado aqui para evitar uma autorreferência obsoleta a cada atualização deste documento.

O repositório informado `mchenriqueolivans-art/BLACK-HOLE` contém apenas um commit inicial com README e não será mesclado.

Na verificação externa desta data, o workspace do Graphify ainda autoriza somente `mchenriqueolivans-art/BLACK-HOLE`; o novo repositório privado precisa ser habilitado em **Repositories** no Graphify antes da primeira indexação.

## Produção e integrações

- Nenhum deploy será realizado nesta missão.
- Produção Square Cloud não será alterada.
- Mercado Pago permanece desativado.
- Credenciais continuam somente no ambiente local/plataformas.
- Estado ao vivo de Discord, Square Cloud, Cloudflare e Mercado Pago não foi reverificado.

## Pendências prioritárias

1. Aprovar e implementar o sistema real do ID de guilda.
2. Finalizar polimento visual incremental.
3. Homologar pagamentos com contas de teste antes de qualquer ativação real.
4. Configurar backup externo.
5. Executar Lighthouse/WCAG e teste de desempenho em hardware fraco.
6. Definir licença do código próprio.
7. Conectar e testar a indexação do Graphify; nenhum acesso ao repositório privado foi concedido nesta centralização.
