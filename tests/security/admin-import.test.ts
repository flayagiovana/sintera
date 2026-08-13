import { describe, expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const RAIZ = join(process.cwd(), 'src');

/**
 * Arquivos autorizados a importar o cliente service_role.
 * Acrescentar a esta lista é uma decisão de segurança: o módulo adicionado
 * passa a poder ler e escrever qualquer linha de qualquer organização.
 */
const ALLOWLIST = [
  'db/admin.ts',
  'modules/admin/organizations.ts',
  'modules/auth/invitations.ts',
];

async function arquivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true });
  const resultado: string[] = [];
  for (const e of entradas) {
    const caminho = join(dir, e.name);
    if (e.isDirectory()) {
      resultado.push(...(await arquivosTs(caminho)));
    } else if (/\.(ts|tsx)$/.test(e.name)) {
      resultado.push(caminho);
    }
  }
  return resultado;
}

describe('restrição do cliente service_role', () => {
  it('somente arquivos da allowlist importam @/db/admin', async () => {
    const arquivos = await arquivosTs(RAIZ);
    expect(arquivos.length).toBeGreaterThan(5);

    const infratores: string[] = [];
    for (const arquivo of arquivos) {
      const conteudo = await readFile(arquivo, 'utf8');
      // Emenda: `from '...'` não é a única forma de importar. `await
      // import('@/db/admin')` e `require('@/db/admin')` escapavam da versão
      // original — e import dinâmico é justamente o que alguém escreve quando
      // o import estático está dando erro de lint.
      const importa =
        /from\s+['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo) ||
        /\bimport\s*\(\s*['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo) ||
        /\brequire\s*\(\s*['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo);
      if (!importa) continue;

      const rel = relative(RAIZ, arquivo).split(sep).join('/');
      if (!ALLOWLIST.includes(rel)) infratores.push(rel);
    }

    expect(infratores).toEqual([]);
  });

  it('nenhum componente de cliente lê variáveis secretas', async () => {
    const arquivos = await arquivosTs(RAIZ);

    const infratores: string[] = [];
    for (const arquivo of arquivos) {
      const conteudo = await readFile(arquivo, 'utf8');
      const ehCliente = /^\s*['"]use client['"]/m.test(conteudo);
      if (!ehCliente) continue;

      const usaSegredo =
        /process\.env\.(?!NEXT_PUBLIC_)[A-Z_]+/.test(conteudo) ||
        /from\s+['"]@\/lib\/env\.server['"]/.test(conteudo);

      if (usaSegredo) infratores.push(relative(RAIZ, arquivo).split(sep).join('/'));
    }

    expect(infratores).toEqual([]);
  });

  it('a allowlist não referencia arquivos inexistentes', async () => {
    const arquivos = (await arquivosTs(RAIZ)).map((a) =>
      relative(RAIZ, a).split(sep).join('/'),
    );
    const fantasmas = ALLOWLIST.filter((p) => !arquivos.includes(p));
    expect(fantasmas).toEqual([]);
  });
});
