import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env.server';

/**
 * ⚠️ Cliente com service_role. IGNORA row level security.
 *
 * Este é o ÚNICO arquivo autorizado a instanciá-lo. A allowlist de módulos que
 * podem importá-lo está em tests/security/admin-import.test.ts.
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
