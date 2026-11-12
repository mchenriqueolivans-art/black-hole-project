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
