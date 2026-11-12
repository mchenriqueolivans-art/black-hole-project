# Terminal VOID — verificação visual

final result: passed

## Referências e estado

- Alvo: duas imagens aprovadas pelo dono, copiadas para `_work/console-redesign/reference-terminal.png` e `reference-editorial.png`.
- Combinação dessas direções: `_work/console-redesign/reference-combined.png` (1487×1058 px).
- Implementação: `_work/console-redesign/desktop-final.png` (1425×1013 px); viewport CSS 1440×1024, captura do IAB exclui a barra de rolagem. As imagens foram ajustadas proporcionalmente para a mesma largura na comparação, sem distorção.
- Comparação conjunta: `_work/console-redesign/comparison-final.png`. Estado: `/minha-conta`, conta fictícia com 2 perfis, 1 guilda e 1 inscrição confirmada; formulários recolhidos.
- Celular: `_work/console-redesign/mobile-final.png` e `mobile-empty.png`; viewport 390×844. clientWidth = scrollWidth = 375 px, inclusive com o formulário aberto.

## Comparações e correções

1. `comparison-v2.png`: a composição de três colunas, identidade com arte contida e painel central prata atendia às direções aprovadas. A revisão identificou dois P2: ação duplicada de adicionar perfil e superfícies prata/dourada excessivamente chapadas. A primeira captura também revelou contraste insuficiente em Editar; a regra de hover genérica era posterior.
2. Correções: uma única ação nativa de `details/summary`, funcional sem JS; variação tonal discreta e borda interna nas superfícies; texto Editar escuro inclusive no hover.
3. `comparison-final.png`: nova captura comparada diretamente ao alvo na mesma imagem. Os dois P2 visuais foram resolvidos; nenhuma colisão, corte ou arte deformada. O painel de inscrições e a comunidade permanecem no primeiro viewport de desktop.
4. Revisão de código: âncoras agora são tratadas pelo console com o offset calculado da barra fixa. RED no navegador: contador de guilda mantinha Início ativo e deep link de criação não marcava aba. GREEN: hash/aba correspondem ao destino; `#novo-perfil` abre e mantém Perfis ativo; no celular o offset é 152 px e a barra termina em aproximadamente 126 px.

## Superfícies avaliadas

- Tipografia: Archivo local, hierarquia de título/painéis/linhas e quebra de nomes. Escala de metadados e navegação um pouco mais compacta que a referência: P3, aceitável.
- Layout: três colunas no desktop, duas no intermediário e uma no celular; navegação lateral vira barra horizontal. Proporções e alinhamento conferidos em captura; nomes/controles não escapam da largura móvel.
- Cores: preto/grafite, prata claro e um CTA dourado; ação Editar e campos com contraste escuro na superfície prata. Estados reais da inscrição têm rótulos próprios.
- Assets: PNG gerado especificamente para a identidade, sem deformação; ícones Phosphor oficiais locais. FT/VLR/NBL são abreviações textuais, sem logotipos inventados. Nenhum CDN ou SVG artesanal.
- Conteúdo: consultas reais da sessão mantidas, contagem de inscrições identificada como capitão; sem vitórias/níveis/saldos fictícios. Header global e dados complementares reais preservados.

## Interações verificadas no navegador

- Criar, editar e remover perfil fictício por POST real com CSRF; contadores e lista atualizam após retorno.
- Abrir/fechar formulário com summary nativo; deep link abre e seleciona Perfis.
- Navegação por rail e contadores, hash e estado ativo; teclado do apelido para ID no jogo.
- Estado sem perfis/guildas/inscrições, formulário móvel aberto, opt-out restaurado ao final.
- Nenhum erro de console durante a conferência. Preview administrativo continua restrito nos testes HTTP.
- Esta tela usa arte raster e independe de WebGL; a cena Three.js da home e do login não foi alterada.

## Polimento P3

- Metadados/nav menores que a imagem gerada e moldura interna da comunidade simplificada. Ornamento do título Terminal mais discreto.
- A interação básica de aproximação/giro ao scroll foi entregue no refino de 12/11/2026 abaixo. Variações de contexto/cor por seção continuam futuras.

## Checklist

- [x] Alvo e implementação abertos e comparados juntos.
- [x] P0/P1/P2 resolvidos; recaptura após correções.
- [x] Desktop, celular e estados principais conferidos.
- [x] Formulários/dados/autorização: `npm run verify`, 187 testes + check.
- [x] Somente SQLite temporário e dados fictícios usados no navegador; nenhum deploy.

## Refino — 12/11/2026

final result: passed

- Alvo visual preservado: `_work/console-redesign/reference-combined.png` (1487×1058). Captura atual: `_work/console-refinement/desktop-final.png` (1425×1013), viewport CSS 1440×1024. Comparação proporcional conjunta em `_work/console-refinement/comparison-final.png`, aberta após a captura. Sem novos P0/P1/P2; tipografia de metadados/nav ampliada e moldura interna da comunidade aproximada ao alvo.
- Capturas móveis: `_work/console-refinement/mobile-final.png`, 390×844. Conteúdo e formulário expandido continuam com clientWidth=scrollWidth=375 px; edição por Enter funciona com o nome acessível específico de cada jogo.
- Arte: wrapper CSS separado do hover, com escala/translação/giro ligados a `scroll(root block)` e protegidos por `@supports`. No navegador compatível, a matriz mudou de identidade para escala aproximada 1,11, rotação e translação de -7,6 px após rolagem, sem loop de JavaScript. A imagem continua raster, sem simulação física 3D.
- Opt-out: revisão encontrou regra antiga de hover com prioridade maior que a redução. RED no navegador: `bh-reduce=true`, wrapper parado, imagem ainda transformada sob hover. Após correção de especificidade, GREEN: `animation-name:none` e `transform:none` mesmo com o ponteiro sobre o cartão. Preferência restaurada ao final.
- Navegação: celular acompanha leitura após debounce. Conferido com End: `#guildas` ativo e documento no fim; desktop mantém seleção explícita para não escolher arbitrariamente entre colunas simultâneas. Documento móvel sem área de rolagem não é tratado como fim de página.
- Foco/semântica: deep link do novo perfil foca Jogo, e cada Editar anuncia o jogo. Ctrl/Meta/Shift/Alt e botões alternativos preservados em testes do JS real. Labels e formulários POST/CSRF continuam preservados.
- Testes: **201/201 + check**, incluindo 14 regressões com `node:vm` do script real. Foco, cliques modificados e guarda do documento sem rolagem tiveram RED observado antes das correções. Revisão independente sem regressão concreta.
- Nenhum erro de console. Preview local fictício mantido aberto; backend, home/login, pagamentos, banco original e hospedagem não alterados. Navegador sem suporte à timeline não foi simulado separadamente; o fallback é condicionado por `@supports` e mantém a arte/hover.

## Controles de perfil — 12/11/2026

final result: passed

- A composição aprovada permanece como alvo. Comparação conjunta aberta em `_work/profile-editing/comparison-final.png`: referência `_work/console-redesign/reference-combined.png` e captura `_work/profile-editing/closed-desktop.png`, redimensionadas proporcionalmente à mesma largura. Nenhum novo P0/P1/P2; diferenças ornamentais já registradas permanecem P3.
- Os estados condicionais de edição/confirmação não tinham mockup específico. Conferidos separadamente em `_work/profile-editing/removal-desktop.png` (página inteira, viewport CSS 1440×1024) e `removal-mobile.png` (390×844). Texto identifica o jogo, ação de remoção tem cor e rótulo próprios, botões se reorganizam sem corte. No celular, clientWidth=scrollWidth=375 px; caixa de confirmação com 305,6 px.
- Cancelar edição foi testado com apelido inválido e plataforma/região alteradas: não bloqueou por validação, restaurou os valores originais, fechou edição/confirmação e devolveu o foco ao Editar daquele jogo. Cancelar criação restaurou jogo/apelido/região vazios e devolveu foco a Adicionar perfil. Cancelamento móvel também passou.
- Voltar da confirmação fechou somente o painel de remoção, preservou o rascunho e devolveu foco a Remover perfil. A confirmação começa recolhida e usa details/summary nativos; sem JavaScript, o botão de reset restaura os campos, mas o fechamento automático e o retorno do foco dependem do módulo da conta.
- Criado o perfil fictício PerfilQA/SuperHero e removido por Confirmar remoção, usando os POSTs reais com CSRF no SQLite temporário. Fate Trigger/VALORANT, guilda Nebulosa e inscrição confirmada permaneceram. Nenhum dado original foi usado ou alterado.
- `npm run verify`: **203/203 + check**. Dois testes novos cobrem cancelamento nativo e semântica/POST/CSRF da confirmação; revisão independente sem achados concretos. Nenhum aviso/erro de console no navegador.
- Captura da entrega em `_work/profile-editing/controls-final.png`, foco visível em Voltar; viewport temporário restaurado e prévia mantida como entrega. Sem publicação ou push. Polimento global do login continua pendente.

## Passo 7b — login móvel, contraste e fallback — 12/11/2026

final result: passed

- Escopo desta revisão: correção da tela de login existente. As referências Terminal VOID aprovadas são da conta e não foram usadas como alvo do login. Comparação antes/depois aberta em `_work/login-polish/comparison-mobile.png`; mantém composição/conteúdo e evidencia a retirada da barra horizontal e o texto escuro do CTA.
- RED observado: viewport CSS 390×844, clientWidth=375 e scrollWidth=459, sem caixas de conteúdo fora da largura. O pseudo-elemento decorativo de 120vw girado continuava contribuindo para o documento mesmo com opacity=0 no modo live. Em 320×740, clientWidth=305/scrollWidth=375 e menu terminando em x=326; a marca nowrap também impedia o ajuste do header.
- GREEN: clipping restrito à caixa decorativa da variante overlay; palco e texto/foco permanecem fora do recorte. Marca pode quebrar no cabeçalho compacto e menu mantém sua largura. Em 390 px, largura 375=375; em 320 px, 305=305, inclusive com menu aberto. Menu aberto por Enter, Tab para Início, fechamento por Enter conferidos. Sticky medido em top=0 com scrollY=285,6 px, e a cena sai do palco no fim da seção.
- CTA tinha texto branco sobre #d6b26a por precedência de `.bh a`. Cor corrigida somente nos botões do overlay, respeitando `--btn-fg`: #0d0d0d sobre #d6b26a, contraste calculado de 2,01:1 para 9,66:1. Foco de teclado no CTA e href `/entrar/discord?next=%2Fminha-conta` conferidos.
- Capturas: `mobile-final.png` (390 px), `mobile-320-no-webgl.png`, `mobile-no-webgl.png`, `desktop-final.png` e `desktop-no-webgl.png` (1440×1024), em `_work/login-polish/`. No desktop, clientWidth=scrollWidth=1425 px. Não houve novos cortes/sobreposições nos controles avaliados.
- Ausência de WebGL simulada pelo launcher QA existente, sem alterar código do produto: is-static, zero canvas, decoração CSS visível e CTA contextual preservado em 390/320/1440 px. Isso não equivale a desligar a GPU física. Toggle real de redução também removeu o canvas; preferência restaurada e canvas live novamente ao final. Nenhum aviso/erro de console no login.
- `npm run verify`: **209/209 + check**. Seis regressões executam o módulo real em VM: API ausente, contexto null/erro, redução salva, storage bloqueado com classe de redução e falha do renderer. Verificam ausência de eventos/ticker, limpeza do canvas e idempotência; já passavam antes do CSS. Revisão independente sem achados concretos.
- Preview entregue em `http://localhost:3105/entrar?next=%2Fminha-conta`, viewport temporário restaurado. SQLite temporário/credenciais fictícias; nenhum push/deploy ou alteração do OAuth/backend/banco real. Desempenho de 60fps em hardware fraco continua sem comprovação; viewport móvel no desktop não substitui essa medição.

## Login independente e portal privado — 12/11/2026

final result: passed

- Nova direção solicitada explicitamente pelo dono após rejeitar o login com herói/scroll. O dono confirmou também **bloquear todo o site até entrar**. Esta entrega substitui aquela experiência; a aprovação estética desta nova tela continua com o dono.
- Comparação anterior/atual aberta em `_work/login-gateway/comparison-final.png`, usando a captura anterior `_work/login-polish/desktop-final.png` e a nova `desktop-final.png` (1440×1024). Referências do Terminal VOID orientaram a paleta, não um clone da composição da conta. Resultado: tela própria com marca sem link, arte à esquerda, acesso à direita e uma única ação de navegação, o OAuth Discord. Sem menu, links para home/loja ou cartões de marketing.
- Arte própria `void-gateway.png` (1145×1374) em PNG local; quatro ícones oficiais Phosphor 2.1.1/MIT. Proveniência e licença documentadas. Máscaras CSS misturam as bordas ao fundo, sem distorcer a imagem. Órbitas com partículas, respiração suave, entrada e brilho no hover; nenhum módulo WebGL/GSAP/Lenis na página. Botão inicia a navegação nativa imediatamente, com feedback de abertura e sem atraso artificial.
- Desktop 1440×1024: clientWidth=scrollWidth=1440 e scrollHeight=1024. Notebook 1366×768: largura 1366=1366 e altura 768=768, sem rolagem necessária no estado padrão; captura `laptop-final.png`. Celular 390×844: largura 375=375; em 320×740, 305=305 e botão termina em y498,4, visível no primeiro viewport. Capturas móveis em `mobile-final.png` e `mobile-320.png`. Rolagem vertical permanece disponível em telas estreitas e no detalhamento de permissões.
- Tipografia, contraste do CTA e hierarquia revisados nas capturas. Fundo de apoio opaco no cartão protege a leitura; não há texto sobre a arte no celular. Labels/permissões nativas, foco de teclado e um único h1 conferidos. Nenhum novo P0/P1/P2 visual identificado no escopo; todos os assets carregaram localmente.
- Redução: toggle passa todas as animações a none instantaneamente, sem reload; após recarregar, a preferência continua aplicada. Restaurada ao final, com órbitas ativas e matriz mudando entre observações. Testes do módulo real cobrem storage bloqueado, cliques modificados, feedback sem preventDefault e restauração ao voltar pelo histórico.
- Portão real conferido no navegador: `/`, `/guildas?game=valorant` e `/admin` levam ao login, preservando next e destino admin. Integração HTTP cobre HEAD, APIs401JSON, sessão vencida, papéis e escritas sem replay. Assets/login/OAuth, saúde e webhook mantêm seus contratos técnicos.
- Ciclo de saída conferido com sessão fictícia: helper QA abre a conta; Sair envia POST com CSRF e volta à nova tela. Em seguida `/minha-conta` exige login novamente. GET legado de saída mostra confirmação e não revoga sessão; isso também foi coberto em testes. Não houve autenticação com uma conta Discord real.
- `npm run verify`: **227/227 + check**. RED observado no contrato standalone, portão e saída antes das correções; revisão independente sem achados concretos, incluindo a saída POST. Nenhum aviso/erro de console na tela. Viewport temporário restaurado, tab auxiliar de sessão fechada e prévia final mantida como entrega.
- Somente SQLite temporário/credenciais fictícias. Sem push, deploy ou alteração do banco real. A tela raster independe de WebGL; comprovação de desempenho em hardware fraco continua fora desta validação de viewport no desktop.

## ID visual de guilda — 12/11/2026

final result: passed

### Evidências

- Verdade visual: vídeo `C:/Users/Henrique/Downloads/ssstik.io_1794331180894 (1).mp4`, 576×1024 px, 30 fps; frame de sucesso em `_work/invite-visual/reference-success.png`.
- Implementação: `_work/invite-visual/desktop-final.png`, viewport CSS 1440×900, densidade 1; recorte do componente em `desktop-card-success.png`, 584×475 px.
- Comparação conjunta aberta: `_work/invite-visual/qa-side-by-side.png`, com o cartão da referência recortado e escalado proporcionalmente para 475 px de altura ao lado do recorte da implementação, sem deformação.
- Estado comparado: sucesso após oito dígitos; o layout foi adaptado à identidade preto/dourado/verde já existente, não copiado como cartão laranja translúcido.
- Captura móvel: `_work/invite-visual/mobile-idle.png`, viewport CSS 390×844. Os grupos quebram em 4+4; largura do cartão 343,2 px, sem overflow horizontal.

### Comparação e iterações

1. A primeira implementação mantinha os oito números visíveis no sucesso e repetia “Entrada confirmada” no título, na mensagem do campo e no resultado. Classificado P2 por divergir da sequência do vídeo e poluir o estado final.
2. A segunda captura removeu as repetições e o foco dourado persistente, mas ainda preservava os números. O teste cobriu o recolhimento da seleção do último campo.
3. A captura final faz os grupos convergirem durante a verificação, recolhe os números e troca o conteúdo pelo escudo verde centralizado. O título passa a “Entrada confirmada” e a descrição informa uma única vez que o ID foi reconhecido.

### Superfícies avaliadas

- Tipografia: Archivo local e hierarquia do painel preservadas; tamanho do título e do apoio acompanha o cartão de criação.
- Espaçamento/layout: oito células em linha no desktop, 4+4 no celular, dentro do painel direito e sem deslocar o cartão vizinho.
- Cores/tokens: dourado durante foco/verificação e `--bh-ok` no sucesso; contraste conferido visualmente sobre fundo quase preto.
- Assets: `shield-check.svg` oficial Phosphor já versionado no projeto; nenhum desenho improvisado ou asset remoto.
- Conteúdo: ID de oito números, verificação automática e confirmação sem botão. O texto não promete rotação de dois minutos nem segurança de servidor nesta etapa visual.

### Interações verificadas

- Digitação sequencial e preenchimento dos oito números por um único campo; letras e símbolos são descartados nos testes do controlador real.
- Estado `checking` observado no navegador com `animation-name: bh-invite-spin`; depois, `ok` com confirmação verde.
- Redução de movimento: `bh-reduce=true`, `animation-name:none`, sucesso automático e nenhum overflow.
- Mobile 390×844 e desktop 1440×900; console sem avisos ou erros.
- O protótipo não envia formulário, não chama API e não entra em guilda. Sistema real, expiração de dois minutos e código inválido permanecem fora deste checkpoint.
