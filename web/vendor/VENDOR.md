# Bibliotecas de terceiros (web/vendor e web/fonts)

Baixadas do npm em 10/11/2026, versão FIXA, servidas pelo próprio site (sem CDN)
para funcionar com a Content-Security-Policy. Para atualizar: baixar a nova
versão, trocar o arquivo, conferir o SHA-256 e rodar `npm run verify`.

| Arquivo | Pacote / versão | Licença |
|---|---|---|
| vendor/gsap.min.js | gsap 3.13.0 | GreenSock "no charge" (uso sem custo; ver cabeçalho do arquivo) |
| vendor/ScrollTrigger.min.js | gsap 3.13.0 | idem GSAP |
| vendor/lenis.min.js | lenis 1.3.4 | MIT (LICENSE-lenis.txt) |
| vendor/three.module.min.js | three 0.171.0 | MIT (LICENSE-three.txt) |
| vendor/three.core.min.js | three 0.171.0 | MIT (importado por three.module.min.js) |
| fonts/archivo-latin.woff2 | @fontsource-variable/archivo 5.2.5 | OFL-1.1 (fonts/LICENSE-archivo.txt) |

GSAP e ScrollTrigger são usados apenas em recursos cobertos pela licença sem
custo da GreenSock. Se algum dia for preciso um plugin "Club GreenSock", rever
a licença antes.

SHA-256 (conferência de integridade):
- gsap.min.js            96c01b81f44a3290e2b4532f55e2c9534b2adc43273a19f3756b2cb41f0fd0b6
- ScrollTrigger.min.js   308219390e5e3b84cda0c481e70caa9820883ae10bda44e6e9a149a81aac4b3f
- lenis.min.js           67f0fe0cfc672269ced6bf0cf44913ca3d7a60235a89f9a93c66f5767adea729
- three.module.min.js    7beca683cc871059d68974082de4a98e3e589ae0c4322f1a22a25954d97552f1
- three.core.min.js      b54705636e2190fa8b8ccaa7212407340b5b4248a86fda2709a5a15798880b3e
- archivo-latin.woff2    12020a6fdc33535bdd7c2c72a76de80955f6f2cbf3a018febf629251fb146bbd
