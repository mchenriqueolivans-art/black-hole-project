/*
 * Contagem regressiva até o início do campeonato (página do torneio).
 * Script LOCAL (a CSP do site não aceita inline nem CDN). Atualiza a cada segundo.
 * Quando o horário já passou, troca para o estado "Começou".
 */
(function () {
  "use strict";
  var root = document.querySelector("[data-countdown]");
  if (!root) return;
  var target = Date.parse(root.getAttribute("data-countdown"));
  if (!isFinite(target)) return;
  var label = root.querySelector("[data-countdown-label]");
  var ticking = false;
  var units = {
    d: root.querySelector('[data-unit="d"]'),
    h: root.querySelector('[data-unit="h"]'),
    m: root.querySelector('[data-unit="m"]'),
    s: root.querySelector('[data-unit="s"]')
  };
  function pad(n) { return String(n).padStart(2, "0"); }
  // Pinta o estado atual; devolve true quando o horário já chegou.
  function paint() {
    var diff = target - Date.now();
    if (diff <= 0) {
      root.setAttribute("data-state", "live");
      if (label) label.textContent = "Começou";
      // Estava contando e zerou agora: recarrega para mostrar o campeonato em andamento.
      if (ticking) window.setTimeout(function () { document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; window.location.reload(); }, 1200);
      return true;
    }
    var total = Math.floor(diff / 1000);
    units.d.textContent = Math.floor(total / 86400);
    units.h.textContent = pad(Math.floor((total % 86400) / 3600));
    units.m.textContent = pad(Math.floor((total % 3600) / 60));
    units.s.textContent = pad(total % 60);
    return false;
  }
  if (paint()) return;
  ticking = true;
  var timer = setInterval(function () {
    if (paint()) clearInterval(timer);
  }, 1000);
})();
