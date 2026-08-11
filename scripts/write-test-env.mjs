import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const saida = execSync('npx supabase status -o env', { encoding: 'utf8' });

const valores = new Map();
for (const linha of saida.split('\n')) {
  const m = linha.match(/^([A-Z_]+)="?([^"]*)"?$/);
  if (m) valores.set(m[1], m[2]);
}

const obrigatorias = ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'DB_URL'];
const faltando = obrigatorias.filter((k) => !valores.get(k));
if (faltando.length > 0) {
  console.error(`supabase status não retornou: ${faltando.join(', ')}`);
  console.error('O Supabase local está rodando? Tente: npm run db:start');
  process.exit(1);
}

const conteudo = [
  `SUPABASE_URL=${valores.get('API_URL')}`,
  `NEXT_PUBLIC_SUPABASE_URL=${valores.get('API_URL')}`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${valores.get('ANON_KEY')}`,
  `SUPABASE_SERVICE_ROLE_KEY=${valores.get('SERVICE_ROLE_KEY')}`,
  `TEST_DATABASE_URL=${valores.get('DB_URL')}`,
  `EMAIL_DRIVER=console`,
  `EMAIL_FROM=Sintera <ola@exemplo.com>`,
  `APP_URL=http://localhost:3000`,
  '',
].join('\n');

writeFileSync('.env.test', conteudo);
console.log('.env.test gerado.');
