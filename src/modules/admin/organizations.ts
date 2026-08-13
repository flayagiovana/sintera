import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import { createServerClient } from '@/db/client';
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

  // O caso mais provável de todos — e o único destes alcançável pela tela
  // normal — é repetir um slug. Sem esta tradução, a facilitadora lia
  // `duplicate key value violates unique constraint "organizations_slug_key"`:
  // em inglês, sobre uma constraint cujo nome ela não tem por que conhecer, e
  // sem dizer o que fazer.
  if (error?.code === '23505') {
    throw new Error(`Já existe uma organização com o endereço "${dados.slug}".`);
  }
  if (error) throw new Error(`Não foi possível criar a organização: ${error.message}`);

  const { error: erroAuditoria } = await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'organizacao_criada',
    recurso_tipo: 'organization',
    recurso_id: data.id,
    org_id: data.id,
    metadata: { slug: dados.slug },
  });

  // Organização criada sem rastro é falha, não sucesso. Como ela ainda não tem
  // membro nem dado algum, desfazer é seguro — e devolve o `slug`, que é único:
  // sem isso, a nova tentativa esbarraria em "slug já existe" e a facilitadora
  // ficaria travada sem entender por quê.
  if (erroAuditoria) {
    await db.from('organizations').delete().eq('id', data.id);
    throw new Error(
      `Falha ao registrar a auditoria da organização: ${erroAuditoria.message}`,
    );
  }

  return { id: data.id };
}

export type Org = { id: string; nome: string; slug: string };

export async function listarOrganizacoes(ctx: AuthContext): Promise<Org[]> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para listar organizações.');
  }

  // Leitura pela RLS, não por service_role: a política `organizations_le_das_
  // proprias` já libera admin (via is_admin()). Ler por aqui exercita a
  // política de verdade em produção — se ela quebrar, a lista some, não vaza.
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from('organizations')
    .select('id, nome, slug')
    .order('nome');

  if (error) throw new Error(`Não foi possível listar as organizações: ${error.message}`);

  return data ?? [];
}
