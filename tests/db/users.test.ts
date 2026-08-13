import { beforeEach, describe, expect, it } from 'vitest';
import { asUser, createTestUser, resetDb, withServiceRole } from '../helpers/db';

async function criarOrg(nome: string, slug: string): Promise<string> {
  return withServiceRole(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `insert into public.organizations (nome, slug) values ($1, $2) returning id`,
      [nome, slug],
    );
    return rows[0]!.id;
  });
}

async function vincular(orgId: string, userId: string, papel = 'owner') {
  await withServiceRole(async (c) => {
    await c.query(
      `insert into public.org_members (org_id, user_id, papel) values ($1, $2, $3)`,
      [orgId, userId, papel],
    );
  });
}

describe('users e org_members', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('espelha um novo usuário do auth para public.users', async () => {
    const user = await createTestUser('ana@exemplo.com', { nome: 'Ana' });

    const linha = await withServiceRole(async (c) => {
      const { rows } = await c.query(
        `select id, email, nome, papel_plataforma from public.users where id = $1`,
        [user.id],
      );
      return rows[0];
    });

    expect(linha).toMatchObject({
      id: user.id,
      email: 'ana@exemplo.com',
      nome: 'Ana',
      papel_plataforma: 'owner',
    });
  });

  it('ignora papel enviado pelo cliente no cadastro', async () => {
    const user = await createTestUser('impostor@exemplo.com', {
      nome: 'Impostor',
      papel_plataforma: 'admin',
    });

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [user.id],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('owner');
  });

  it('permite ao usuário ler o próprio registro e nenhum outro', async () => {
    const ana = await createTestUser('ana2@exemplo.com', { nome: 'Ana' });
    await createTestUser('bruno@exemplo.com', { nome: 'Bruno' });

    const visiveis = await asUser(ana.id, async (c) => {
      const { rows } = await c.query<{ email: string }>(
        `select email from public.users order by email`,
      );
      return rows.map((r) => r.email);
    });

    expect(visiveis).toEqual(['ana2@exemplo.com']);
  });

  it('permite ao admin ler todos os usuários', async () => {
    const admin = await createTestUser('admin@exemplo.com', { nome: 'Admin' });
    await createTestUser('cliente@exemplo.com', { nome: 'Cliente' });
    await withServiceRole(async (c) => {
      await c.query(
        `update public.users set papel_plataforma = 'admin' where id = $1`,
        [admin.id],
      );
    });

    const total = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(2);
  });

  it('impede o usuário de alterar o próprio papel de plataforma', async () => {
    const ana = await createTestUser('ana3@exemplo.com', { nome: 'Ana' });

    // Quem recusa aqui, na prática, é o GRANT POR COLUNA — `authenticated` só
    // tem `update (nome)`, então a escrita morre com `permission denied for
    // table users` antes de qualquer política ser consultada. Verificado contra
    // o banco: a cláusula `with check (papel_plataforma = platform_role())` de
    // `users_atualiza_proprio_sem_papel` existe e está correta, mas nenhum
    // teste chega a exercitá-la — ela é a segunda tranca de uma porta que a
    // primeira já fecha.
    //
    // A asserção aceita as duas mensagens de propósito: ela afirma o
    // RESULTADO (a escrita é recusada), não qual camada recusou. Se um dia
    // alguém conceder `update (papel_plataforma)`, este teste continua válido
    // e passa a medir a política — que é o desenho, não um acidente.
    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `update public.users set papel_plataforma = 'admin' where id = $1`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [ana.id],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('owner');
  });

  it('mostra ao membro apenas a própria organização', async () => {
    const ana = await createTestUser('ana4@exemplo.com', { nome: 'Ana' });
    const bruno = await createTestUser('bruno4@exemplo.com', { nome: 'Bruno' });
    const orgA = await criarOrg('Empresa A', 'empresa-a');
    const orgB = await criarOrg('Empresa B', 'empresa-b');
    await vincular(orgA, ana.id);
    await vincular(orgB, bruno.id);

    const vistas = await asUser(ana.id, async (c) => {
      const { rows } = await c.query<{ slug: string }>(
        `select slug from public.organizations order by slug`,
      );
      return rows.map((r) => r.slug);
    });

    expect(vistas).toEqual(['empresa-a']);
  });

  // Duas camadas recusam esta escrita: a permissão de tabela (authenticated não
  // tem insert em org_members) e, se um dia tivesse, a ausência de política.
  // O teste afirma o RESULTADO — a escrita não acontece — em vez de casar com a
  // mensagem de uma camada específica. Qual delas recusou é detalhe de
  // implementação; que a linha não exista é a garantia.
  it('impede o membro de se vincular a uma organização alheia', async () => {
    const ana = await createTestUser('ana5@exemplo.com', { nome: 'Ana' });
    const orgB = await criarOrg('Empresa B', 'empresa-b5');

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.org_members (org_id, user_id, papel)
           values ($1, $2, 'owner')`,
          [orgB, ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const vinculos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.org_members where user_id = $1`,
        [ana.id],
      );
      return Number(rows[0]!.n);
    });

    expect(vinculos).toBe(0);
  });

  // A invariante de desenho, testada diretamente em vez de inferida de uma
  // mensagem de erro: vínculos entre pessoa e organização nascem apenas pelo
  // servidor, no aceite de convite. Conceder insert aqui quebraria a Tarefa 7.
  it('não concede escrita de vínculos a nenhum cliente', async () => {
    const privilegios = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ comando: string; papel: string; tem: boolean }>(
        `select comando, papel,
                has_table_privilege(papel, 'public.org_members', comando) as tem
           from unnest(array['INSERT','UPDATE','DELETE']) as comando,
                unnest(array['anon','authenticated'])     as papel`,
      );
      return rows.filter((r) => r.tem).map((r) => `${r.papel} tem ${r.comando}`);
    });

    expect(privilegios).toEqual([]);
  });

  // Regressão do Critical 1 do code review: `with check (true)` mais um grant
  // de tabela inteira permitiam ao owner reescrever QUALQUER coluna via
  // update — inclusive `status`, reativando uma organização suspensa. O
  // grant por coluna deve deixar `nome` editável e `status` intocável.
  it('permite ao owner editar o nome da própria organização, mas não reativar o status', async () => {
    const ana = await createTestUser('ana6@exemplo.com', { nome: 'Ana' });
    const orgA = await criarOrg('Empresa A', 'empresa-a6');
    await vincular(orgA, ana.id, 'owner');
    await withServiceRole(async (c) => {
      await c.query(`update public.organizations set status = 'suspensa' where id = $1`, [
        orgA,
      ]);
    });

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(`update public.organizations set status = 'ativa' where id = $1`, [orgA]);
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    // `asUser` roda tudo numa transação sempre revertida (ver tests/helpers/db.ts),
    // então a linha só pode ser observada DENTRO da mesma sessão, antes do
    // rollback — não por uma consulta separada via withServiceRole depois.
    const linha = await asUser(ana.id, async (c) => {
      await c.query(`update public.organizations set nome = 'Empresa A Renomeada' where id = $1`, [
        orgA,
      ]);
      const { rows } = await c.query<{ nome: string; status: string }>(
        `select nome, status from public.organizations where id = $1`,
        [orgA],
      );
      return rows[0]!;
    });

    expect(linha).toEqual({ nome: 'Empresa A Renomeada', status: 'suspensa' });
  });

  // Regressão do oráculo de enumeração: `slug` é UNIQUE, então um `with check
  // (true)` sobre update de tabela inteira permitiria descobrir o slug de
  // outra empresa por tentativa e erro (erro de duplicidade = o slug existe).
  // Com o grant por coluna, a escrita é recusada antes mesmo de a checagem de
  // unicidade rodar — o mesmo erro apareceria exista ou não o slug alvo.
  it('impede o owner de sobrescrever o slug da própria organização, sem revelar se o slug alvo existe', async () => {
    const ana = await createTestUser('ana7@exemplo.com', { nome: 'Ana' });
    const orgA = await criarOrg('Empresa A', 'empresa-a7');
    await criarOrg('Empresa B', 'empresa-b7');
    await vincular(orgA, ana.id, 'owner');

    let erro: Error | undefined;
    try {
      await asUser(ana.id, async (c) => {
        await c.query(`update public.organizations set slug = $1 where id = $2`, [
          'empresa-b7',
          orgA,
        ]);
      });
    } catch (e) {
      erro = e as Error;
    }

    expect(erro?.message).toMatch(/permission denied|row-level security/i);
    expect(erro?.message).not.toMatch(/duplicate key|unique constraint/i);
  });
});
