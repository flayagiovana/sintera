import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    hookTimeout: 30_000,
    testTimeout: 30_000,
    // NÃO REMOVA. Três arquivos de teste chamam `resetDb()`, que roda
    // `truncate` em todas as tabelas e `delete from auth.users` (ver
    // tests/helpers/db.ts). Em paralelo, o reset de um arquivo apagaria os
    // dados que outro acabou de semear, no meio do teste dele. O sintoma não
    // seria uma falha limpa: seria intermitência, em testes de isolamento
    // cuja razão de existir é justamente ser confiável. Se um dia a suíte
    // ficar lenta demais, a saída é dar a cada arquivo o seu próprio schema
    // ou banco — não ligar o paralelismo.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      // `server-only` é um marcador de tempo de build (ver comentário em
      // tests/stubs/server-only.ts). Sob Vitest, sem empacotador, o pacote
      // real lançaria mesmo em código de servidor legítimo.
      'server-only': resolve(__dirname, 'tests/stubs/server-only.ts'),
    },
  },
});
