import 'server-only'; // Impede que este módulo entre no bundle do navegador.
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env.server';

/**
 * ⚠️ Cliente com service_role. IGNORA row level security.
 *
 * Este é o ÚNICO arquivo autorizado a instanciá-lo. A partir da Tarefa 8,
 * isso é aplicado por três guardas independentes, não só por disciplina:
 *
 * 1. `import 'server-only'` acima — o bundler falha se este módulo (ou
 *    `@/lib/env.server`) entrar num bundle de cliente. É a única guarda
 *    transitiva: pega até import indireto.
 * 2. `no-restricted-imports` em `eslint.config.mjs` — erro de lint imediato
 *    para qualquer import direto de `@/db/admin` fora da allowlist.
 * 3. `tests/security/admin-import.test.ts` — a allowlist explícita e
 *    legível, testada no CI, que também pega import dinâmico/`require`.
 *
 * Allowlist atual: src/db/admin.ts (este arquivo),
 * src/modules/admin/organizations.ts e src/modules/auth/invitations.ts.
 * As três guardas e esta lista precisam contar a mesma história — acrescentar
 * um módulo é decisão de segurança, feita nos três lugares de propósito.
 *
 * Toda consulta feita por aqui DEVE filtrar org_id explicitamente.
 */
export function createAdminClient() {
  return createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}
