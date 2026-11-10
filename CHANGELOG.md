# Histórico de alterações

## 1.1.0 — Central de pontuação, quedas e MVP

- Placar público: classificação por quedas, pontos, vitórias, kills e mortes.
- Administração de resultados por queda, com edição/remoção, bônus e total manual justificado.
- Regras customizáveis por colocação; pontos por kill, penalidade por morte e recálculo automático.
- Estatísticas de cada jogador por partida; soma ao time e ranking MVP.
- Administração de partidas: nome, mapa/arena, estado e data/horário de início.
- Exportação CSV da classificação e dos resultados.
- Comando Discord `/campeonato placar` e novas opções de mortes/bônus no `/campeonato resultado`.
- Esquema SQLite com migrações incrementais dos campos antigos.
- Seis demonstrações HTML; capturas do placar e editor; layout responsivo verificado.
- `npm test`: 19 testes passaram; `npm run check`: scripts compilam (sintaxe).

## 1.0.0 — Primeira base

- Bot Discord, cadastro de equipes/jogadores, pagamentos Mercado Pago e painel web.
- Confirmação via API, webhook, revisão e auditoria financeira.
- 9 testes da lógica inicial.
