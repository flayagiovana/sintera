import { readdir, readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ALVO = '.next';

/**
 * Este script roda como `postbuild`: `npm run build` falha se um segredo vazar.
 *
 * Por isso ele precisa achar os segredos sozinho, nos três lugares onde o build
 * acontece. Na Vercel e no CI eles vêm do ambiente. Na máquina de quem
 * desenvolve, vivem em `.env.local` — que o Next carrega para si, mas não para
 * um processo Node separado. Sem esta leitura, `npm run build` local abortaria
 * dizendo que não há segredo para procurar, e a guarda viraria estorvo diário
 * até alguém desligá-la.
 *
 * O ambiente sempre vence o arquivo: no CI, o valor injetado no passo de build é
 * exatamente o que o scanner deve caçar.
 */
function carregarEnvLocal(caminho = '.env.local') {
  if (!existsSync(caminho)) return;
  for (const linha of readFileSync(caminho, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const [, nome, bruto] = m;
    if (process.env[nome] !== undefined) continue;
    process.env[nome] = bruto.trim().replace(/^(['"])(.*)\1$/, '$2');
  }
}

carregarEnvLocal();

/**
 * Variáveis cujo VALOR jamais pode aparecer em código enviado ao navegador.
 * Comparamos o valor literal, não o nome: é o vazamento que importa.
 */
const SEGREDOS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'RESEND_API_KEY',
  'ANTHROPIC_API_KEY',
];

const MIN_TAMANHO = 12; // evita falso positivo com valores curtos de teste

if (!existsSync(ALVO)) {
  console.error(`Pasta ${ALVO} não encontrada. Rode "npm run build" antes.`);
  process.exit(1);
}

const valores = SEGREDOS.map((nome) => ({ nome, valor: process.env[nome] })).filter(
  (s) => typeof s.valor === 'string' && s.valor.length >= MIN_TAMANHO,
);

if (valores.length === 0) {
  console.error(
    'Nenhum segredo definido no ambiente — o scan não verificaria nada. ' +
      `Defina ao menos uma de: ${SEGREDOS.join(', ')}`,
  );
  process.exit(1);
}

async function arquivos(dir) {
  const entradas = await readdir(dir, { withFileTypes: true });
  const saida = [];
  for (const e of entradas) {
    const caminho = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'cache') continue;
      saida.push(...(await arquivos(caminho)));
    } else if (/\.(js|mjs|json|css|html|txt|map)$/.test(e.name)) {
      saida.push(caminho);
    }
  }
  return saida;
}

const encontrados = [];
for (const arquivo of await arquivos(ALVO)) {
  const conteudo = await readFile(arquivo, 'utf8');
  for (const { nome, valor } of valores) {
    if (conteudo.includes(valor)) encontrados.push(`${nome} em ${arquivo}`);
  }
}

if (encontrados.length > 0) {
  console.error('SEGREDO VAZADO PARA O BUILD:');
  for (const e of encontrados) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`OK — nenhum dos ${valores.length} segredo(s) verificado(s) apareceu em ${ALVO}.`);
