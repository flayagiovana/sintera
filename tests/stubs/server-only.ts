// Stub de teste para o pacote `server-only`.
//
// O pacote real usa a condição de export `react-server` do package.json:
// sob essa condição resolve para um módulo vazio; sem ela, resolve para um
// módulo que lança incondicionalmente (`This module cannot be imported from
// a Client Component module.`). O Next.js define `react-server` quando
// empacota o grafo de módulos — é assim que o marcador nunca lança em
// servidor real, e é assim que ele detecta um módulo de servidor sendo
// puxado para o bundle do cliente.
//
// `server-only` é, portanto, um marcador de TEMPO DE BUILD: seu valor de
// proteção existe no empacotador, não em runtime de Node puro. O Vitest não
// empacota nada e não define `react-server`, então importar o pacote real
// aqui lançaria mesmo em caminhos de servidor legítimos — um falso positivo
// que não protege nada, porque não há bundle de navegador sendo montado.
//
// Este stub neutraliza o pacote apenas dentro da suíte de testes (ver o
// alias em vitest.config.ts). Isso NÃO enfraquece a guarda: quem prova que
// `import 'server-only'` barra um componente cliente é a quebra deliberada
// de build do Step 0 em tests/security/admin-import.test.ts / do plano da
// Tarefa 8 — um `npm run build` real, com o empacotador do Next no lugar.
export {};
