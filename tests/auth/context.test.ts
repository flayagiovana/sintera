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

  it('ignora papel forjado escrito DEPOIS do cadastro, com a própria sessão', async () => {
    // Vetor diferente do teste acima, e mais realista: o cadastro é feito pela
    // facilitadora, mas `updateUser` é chamável a qualquer momento pela pessoa
    // logada, com a chave anônima. Se `resolverContexto` lesse `user_metadata`,
    // qualquer cliente viraria admin por conta própria, sem tocar no banco.
    const vitima = await createTestUser('vitima-update@exemplo.com', { nome: 'Vítima' });
    const supabase = await clienteAutenticado('vitima-update@exemplo.com');

    const { error } = await supabase.auth.updateUser({
      data: { papel_plataforma: 'admin', role: 'admin', papel: 'admin' },
    });
    expect(error).toBeNull(); // o update passa — é campo do usuário mesmo

    const { data: sessao } = await supabase.auth.getUser();
    expect(sessao.user?.user_metadata?.papel_plataforma).toBe('admin'); // gravou

    const ctx = await resolverContexto(supabase);
    expect(ctx?.userId).toBe(vitima.id);
    expect(ctx?.role).toBe('owner'); // e não vale de nada
  });

  it('recusa autocadastro pela chave anônima', async () => {
    // MVP_SCOPE.md: "Cadastro por convite da facilitadora (sem signup aberto)."
    // Sem esta guarda, qualquer pessoa com a chave anônima — que é pública por
    // desenho — cria conta, recebe sessão na hora e nasce em public.users como
    // `owner`. A RLS contém (orgIds vazio, nenhuma linha alheia), mas contas
    // ilimitadas atravessam o casamento convite×e-mail da Tarefa 7.
    const { data, error } = await clienteAnonimo().auth.signUp({
      email: `intruso-${Date.now()}@exemplo.com`,
      password: 'senha-de-teste-123',
    });

    // Afirmar só "deu erro" deixaria este teste passar por motivo ERRADO: um
    // 429 de excesso de tentativas, ou o serviço de auth fora do ar, também
    // devolvem erro — e o cadastro poderia estar aberto o tempo todo. Num
    // teste de segurança, falso verde é pior do que teste nenhum.
    expect(error?.code).toBe('signup_disabled');
    expect(data.session).toBeNull();
  });

  it('recusa login anônimo', async () => {
    // `enable_anonymous_sign_ins` é a única trava independente do
    // `enable_signup` global: desligar o cadastro NÃO a desliga. Sem esta
    // linha, alguém pode ligá-la e nada acusa.
    const { data, error } = await clienteAnonimo().auth.signInAnonymously();

    expect(error?.code).toBe('anonymous_provider_disabled');
    expect(data.session).toBeNull();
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
