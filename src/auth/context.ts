import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createServerClient } from '@/db/client';
import { resolverContexto, type AuthContext } from '@/auth/resolver';

export type { AuthContext, PapelPlataforma } from '@/auth/resolver';

/**
 * `cache()` deduplica por requisição. Sem ele, layout e página chamam
 * `requireAuth()` cada um por sua conta e a mesma pessoa custa duas idas ao
 * servidor de auth e quatro consultas por navegação.
 */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  return resolverContexto(await createServerClient());
});

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect('/login');
  return ctx;
}
