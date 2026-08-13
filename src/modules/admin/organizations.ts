import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import type { AuthContext } from '@/auth/context';

const schema = z.object({
  nome: z.string().trim().min(2, 'Nome muito curto.'),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Use apenas letras minúsculas, números e hífens.'),
});

export async function criarOrganizacao(
  ctx: AuthContext,
  input: { nome: string; slug: string },
): Promise<{ id: string }> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para criar organizações.');
  }

  const dados = schema.parse(input);
  const db = createAdminClient();

  const { data, error } = await db
    .from('organizations')
    .insert({ nome: dados.nome, slug: dados.slug })
    .select('id')
    .single();

  if (error) throw new Error(`Não foi possível criar a organização: ${error.message}`);

  await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'organizacao_criada',
    recurso_tipo: 'organization',
    recurso_id: data.id,
    org_id: data.id,
    metadata: { slug: dados.slug },
  });

  return { id: data.id };
}
