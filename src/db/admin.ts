import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env.server';

/**
 * ⚠️ Cliente com service_role. IGNORA row level security.
 *
 * Este é o ÚNICO arquivo autorizado a instanciá-lo.
 *
 * ⚠️ HOJE ISSO É DISCIPLINA, NÃO GUARDA. `CLAUDE.md` e
 * `docs/SECURITY_PRIVACY.md` dizem que usar `service_role` fora daqui é "erro
 * de lint" — e não é, ainda: `tests/security/admin-import.test.ts` não existe e
 * `eslint.config.mjs` não tem regra de import restrito. Uma versão anterior
 * deste comentário afirmava que a allowlist já estava naquele arquivo, o que
 * era simplesmente falso. Construir as duas guardas é a Tarefa 8; até lá, nada
 * automático impede um módulo novo de importar daqui e passar por cima da RLS.
 *
 * Quem importa hoje, conferido à mão: src/modules/admin/organizations.ts e
 * src/modules/auth/invitations.ts.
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
