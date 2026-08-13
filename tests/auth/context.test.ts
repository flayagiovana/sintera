import { beforeEach, describe, expect, it } from 'vitest';
import { resolverContexto } from '@/auth/resolver';
import {
  clienteAnonimo,
  clienteAutenticado,
  createTestUser,
  resetDb,
  withServiceRole,
} from '../helpers/db';

describe('contexto de autorização', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('ignora papel forjado no metadata do cadastro', async () => {
    // Tudo que uma pessoa mal-intencionada consegue escrever sozinha no
    // cadastro. `user_metadata` é campo do usuário, não da plataforma.
    const impostor = await createTestUser('impostor@exemplo.com', {
      nome: 'Impostor',
      papel_plataforma: 'admin',
      papel: 'admin',
      role: 'admin',
      platform_role: 'admin',
    });

    const supabase = await clienteAutenticado('impostor@exemplo.com');
    const ctx = await resolverContexto(supabase);

    expect(ctx?.role).toBe('owner');

    // CONTROLE POSITIVO — sem ele, `resolverContexto` poderia devolver 'owner'
    // fixo e o teste acima passaria sem provar coisa alguma.
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
        impostor.id,
      ]);
    });
    const depois = await resolverContexto(await clienteAutenticado('impostor@exemplo.com'));
    expect(depois?.role).toBe('admin');
  });

  it('orgIds traz só as organizações do próprio usuário', async () => {
    const ana = await createTestUser('ana-ctx@exemplo.com', { nome: 'Ana' });
    await createTestUser('bruno-ctx@exemplo.com', { nome: 'Bruno' });

    const orgAId = await withServiceRole(async (c) => {
      const a = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org A', 'org-a-ctx') returning id`,
      );
      // Org B existe e Ana NÃO é membro dela. É a linha que o teste precisa
      // não ver; sem ela, a asserção abaixo seria verdadeira por vacuidade.
      await c.query(
        `insert into public.organizations (nome, slug) values ('Org B', 'org-b-ctx')`,
      );
      await c.query(
        `insert into public.org_members (org_id, user_id, papel) values ($1, $2, 'owner')`,
        [a.rows[0]!.id, ana.id],
      );
      return a.rows[0]!.id;
    });

    const ctx = await resolverContexto(await clienteAutenticado('ana-ctx@exemplo.com'));
    expect(ctx?.orgIds).toEqual([orgAId]);
  });

  it('devolve null sem sessão', async () => {
    expect(await resolverContexto(clienteAnonimo())).toBeNull();
  });

  it('falha alto — e não em laço de redirecionamento — se a sessão não tiver perfil', async () => {
    const orfao = await createTestUser('orfao@exemplo.com', { nome: 'Órfão' });
    const supabase = await clienteAutenticado('orfao@exemplo.com');

    await withServiceRole(async (c) => {
      await c.query(`delete from public.users where id = $1`, [orfao.id]);
    });

    await expect(resolverContexto(supabase)).rejects.toThrow(/sem perfil/i);
  });
});
