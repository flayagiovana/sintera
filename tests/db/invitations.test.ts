import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestUser, resetDb, withServiceRole } from '../helpers/db';
import type { AuthContext } from '@/auth/context';

vi.mock('@/lib/mailer', () => ({
  enviarEmail: vi.fn(async () => undefined),
}));

const { criarOrganizacao } = await import('@/modules/admin/organizations');
const { criarConvite, aceitarConvite, revogarConvite } = await import(
  '@/modules/auth/invitations'
);

function ctxAdmin(userId: string): AuthContext {
  return {
    userId,
    email: 'admin@exemplo.com',
    nome: 'Admin',
    role: 'admin',
    orgIds: [],
  };
}

function ctxCliente(userId: string): AuthContext {
  return { userId, email: 'ana@exemplo.com', nome: 'Ana', role: 'owner', orgIds: [] };
}

async function promoverAdmin(userId: string) {
  await withServiceRole(async (c) => {
    await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
      userId,
    ]);
  });
}

describe('convites', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('admin cria organização e convida o empresário; o aceite cria o vínculo', async () => {
    const admin = await createTestUser('admin-inv@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);

    const org = await criarOrganizacao(ctxAdmin(admin.id), {
      nome: 'Padaria do Bairro',
      slug: 'padaria-do-bairro',
    });

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'dona@padaria.com',
      papelDestino: 'owner',
      orgId: org.id,
    });

    const token = url.split('/').pop()!;
    expect(token.length).toBeGreaterThan(20);

    const { userId } = await aceitarConvite({
      token,
      nome: 'Dona Maria',
      senha: 'senha-de-teste-123',
    });

    const estado = await withServiceRole(async (c) => {
      const u = await c.query<{ nome: string; papel_plataforma: string }>(
        `select nome, papel_plataforma from public.users where id = $1`,
        [userId],
      );
      const m = await c.query<{ org_id: string; papel: string }>(
        `select org_id, papel from public.org_members where user_id = $1`,
        [userId],
      );
      const i = await c.query<{ aceito_em: string | null }>(
        `select aceito_em from public.invitations where email = 'dona@padaria.com'`,
      );
      return { user: u.rows[0], membro: m.rows[0], convite: i.rows[0] };
    });

    expect(estado.user).toMatchObject({ nome: 'Dona Maria', papel_plataforma: 'owner' });
    expect(estado.membro).toMatchObject({ org_id: org.id, papel: 'owner' });
    expect(estado.convite?.aceito_em).not.toBeNull();
  });

  it('atribui o papel advisor a partir do convite, não do cadastro', async () => {
    const admin = await createTestUser('admin-inv2@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'radiestesista@exemplo.com',
      papelDestino: 'advisor',
    });

    const { userId } = await aceitarConvite({
      token: url.split('/').pop()!,
      nome: 'Advisor Um',
      senha: 'senha-de-teste-123',
    });

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [userId],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('advisor');
  });

  it('recusa criação de organização por quem não é admin', async () => {
    const ana = await createTestUser('ana-inv@exemplo.com', { nome: 'Ana' });

    await expect(
      criarOrganizacao(ctxCliente(ana.id), { nome: 'Empresa X', slug: 'empresa-x' }),
    ).rejects.toThrow(/permissão/i);
  });

  it('recusa criação de convite por quem não é admin', async () => {
    const ana = await createTestUser('ana-inv2@exemplo.com', { nome: 'Ana' });

    await expect(
      criarConvite(ctxCliente(ana.id), {
        email: 'alguem@exemplo.com',
        papelDestino: 'advisor',
      }),
    ).rejects.toThrow(/permissão/i);
  });

  it('recusa um token inválido', async () => {
    // Token e nome precisam satisfazer o SCHEMA (min. 20 e 2 caracteres) para
    // que a asserção exercite a mensagem de negócio "inválido ou expirado" —
    // e não um ZodError de formato, que não bate no regex abaixo. Ver
    // relatório da Tarefa 7: o plano original usava 'token-inventado' (15
    // caracteres) e nome 'X' (1 caractere), os dois curtos demais para o
    // próprio schema do módulo, e o teste falhava por um motivo estranho ao
    // que o nome do teste descreve.
    await expect(
      aceitarConvite({
        token: 'token-completamente-inventado-000000',
        nome: 'Fulano',
        senha: 'senha-de-teste-123',
      }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('recusa um convite já aceito', async () => {
    const admin = await createTestUser('admin-inv3@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'unico@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await aceitarConvite({ token, nome: 'Primeiro', senha: 'senha-de-teste-123' });

    await expect(
      aceitarConvite({ token, nome: 'Segundo', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('recusa um convite expirado', async () => {
    const admin = await createTestUser('admin-inv4@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'atrasado@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await withServiceRole(async (c) => {
      await c.query(`update public.invitations set expira_em = now() - interval '1 day'`);
    });

    await expect(
      aceitarConvite({ token, nome: 'Atrasado', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('registra as ações no log de auditoria', async () => {
    const admin = await createTestUser('admin-inv5@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const org = await criarOrganizacao(ctxAdmin(admin.id), {
      nome: 'Empresa Y',
      slug: 'empresa-y',
    });
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'y@exemplo.com',
      papelDestino: 'owner',
      orgId: org.id,
    });
    // Nome com 2+ caracteres — o schema de aceitarConvite exige min(2); ver
    // nota de defeito do plano no teste "recusa um token inválido", acima.
    await aceitarConvite({
      token: url.split('/').pop()!,
      nome: 'Yasmin',
      senha: 'senha-de-teste-123',
    });

    const acoes = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ acao: string }>(
        `select acao from public.audit_log order by id`,
      );
      return rows.map((r) => r.acao);
    });

    expect(acoes).toEqual([
      'organizacao_criada',
      'convite_criado',
      'convite_aceito',
    ]);
  });

  it('recusa convidar um e-mail que já tem conta, na hora da criação', async () => {
    // Antes, o convite era criado e enviado normalmente, e quem descobria o
    // problema era a pessoa convidada: ela clicava no link, preenchia o
    // formulário, e lia "Tente novamente em instantes" — uma frase que promete
    // conserto para uma condição permanente. Cada tentativa reabria o convite,
    // e o ciclo não terminava nunca. O erro é de quem convida; o custo caía em
    // quem foi convidado. Agora falha na cara de quem pode corrigir.
    const admin = await createTestUser('admin-inv6@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    await createTestUser('jaexiste@exemplo.com', { nome: 'Já Existe' });

    await expect(
      criarConvite(ctxAdmin(admin.id), {
        email: 'jaexiste@exemplo.com',
        papelDestino: 'advisor',
      }),
    ).rejects.toThrow(/já existe uma conta/i);

    // E nenhum convite fantasma ficou no banco para confundir a tela depois.
    const convites = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.invitations where email = 'jaexiste@exemplo.com'`,
      );
      return Number(rows[0]!.n);
    });
    expect(convites).toBe(0);
  });

  it('falha de auditoria não vira sucesso silencioso com papel concedido', async () => {
    // `SECURITY_PRIVACY.md` lista mudança de papel como a primeira ação que o
    // audit_log registra. Antes desta correção, as três escritas de auditoria
    // do fluxo descartavam o `error`: com a auditoria indisponível, a pessoa
    // recebia papel de plataforma, `aceitarConvite` devolvia sucesso, e não
    // sobrava rastro nenhum de que o papel tinha sido concedido.
    const admin = await createTestUser('admin-inv8@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'auditoria@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    try {
      await withServiceRole(async (c) => {
        await c.query('revoke insert on public.audit_log from service_role');
      });

      await expect(
        aceitarConvite({ token, nome: 'Auditada', senha: 'senha-de-teste-123' }),
      ).rejects.toThrow(/auditoria/i);

      const estado = await withServiceRole(async (c) => {
        const u = await c.query<{ n: string }>(
          `select count(*)::text as n from public.users where email = 'auditoria@exemplo.com'`,
        );
        const i = await c.query<{ aceito_em: string | null }>(
          `select aceito_em from public.invitations where email = 'auditoria@exemplo.com'`,
        );
        return { contas: Number(u.rows[0]!.n), aceitoEm: i.rows[0]!.aceito_em };
      });

      // Nenhuma conta órfã com papel concedido às escuras.
      expect(estado.contas).toBe(0);

      // E o convite fica CONSUMIDO, não reaberto — mudança da revisão de
      // branch. A auditoria falha DEPOIS da finalização, e nesse ponto a admin
      // já pode ter clicado em Revogar e lido "já aceito". Reabrir tornaria
      // aquela recusa mentira e devolveria um link vivo. Entre um convite
      // inerte e uma credencial ressuscitada, o inerte ganha sempre: a conta
      // foi apagada, ninguém entra, e a admin emite outro convite.
      expect(estado.aceitoEm).not.toBeNull();
    } finally {
      // Restaurar SEMPRE: a guarda de correspondência grant×política em
      // rls-enabled.test.ts falha se este grant ficar para trás.
      await withServiceRole(async (c) => {
        await c.query('grant insert on public.audit_log to service_role');
      });
    }
  });

  it('duas aceitações simultâneas do mesmo token criam UM acesso só', async () => {
    const admin = await createTestUser('admin-inv7@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'corrida@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    // Nomes com 2+ caracteres — mesma nota de defeito do plano, acima.
    const resultados = await Promise.allSettled([
      aceitarConvite({ token, nome: 'Aa', senha: 'senha-de-teste-123' }),
      aceitarConvite({ token, nome: 'Bb', senha: 'senha-de-teste-123' }),
    ]);

    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const { contas, aceitoEm } = await withServiceRole(async (c) => {
      const u = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users where email = 'corrida@exemplo.com'`,
      );
      const i = await c.query<{ aceito_em: string | null }>(
        `select aceito_em from public.invitations where email = 'corrida@exemplo.com'`,
      );
      return { contas: Number(u.rows[0]!.n), aceitoEm: i.rows[0]!.aceito_em };
    });
    expect(contas).toBe(1);

    // ESTA É A ASSERÇÃO QUE DISCRIMINA, e as duas acima não são.
    //
    // Sem a reivindicação atômica, as duas requisições passam pela checagem em
    // memória, as duas marcam o convite como aceito, e só uma consegue criar o
    // acesso — a unicidade de e-mail do Auth barra a outra. Até aqui tudo bate:
    // uma cumprida, uma conta. Verificado neste banco removendo a cláusula
    // `.is('aceito_em', null)`: "cumpridas: 1 | contas: 1" continua idêntico.
    //
    // O que muda é o que ninguém estava olhando. A requisição perdedora entra
    // na compensação, não tem usuário para apagar, e executa a última linha
    // dela: devolver o convite ao estado não usado. Ou seja, ela REABRE um
    // convite cujo acesso já foi criado — e a próxima pessoa que usar o link
    // esbarra em "e-mail já cadastrado", que dispara a compensação de novo,
    // reabrindo outra vez. Convite eternamente aberto e eternamente inútil,
    // sem nada nos logs explicando por quê.
    //
    // Com a cláusula, a perdedora sai antes de criar ou compensar coisa alguma.
    expect(aceitoEm).not.toBeNull();
  });

  it('revogar impede o aceite, com a mesma mensagem genérica de sempre', async () => {
    const admin = await createTestUser('admin-inv9@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'revogado@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    const conviteId = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from public.invitations where email = 'revogado@exemplo.com'`,
      );
      return rows[0]!.id;
    });

    await revogarConvite(ctxAdmin(admin.id), { conviteId });

    // Mesma mensagem de token inexistente/expirado/já aceito — quem chega
    // pela URL do convite não tem como distinguir revogado de qualquer outro
    // motivo de invalidez.
    await expect(
      aceitarConvite({ token, nome: 'Tentativa', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('revogar convite já aceito falha e NÃO desfaz o aceite', async () => {
    const admin = await createTestUser('admin-inv10@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'ja-aceito@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await aceitarConvite({ token, nome: 'Aceitou', senha: 'senha-de-teste-123' });

    const conviteId = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from public.invitations where email = 'ja-aceito@exemplo.com'`,
      );
      return rows[0]!.id;
    });

    await expect(revogarConvite(ctxAdmin(admin.id), { conviteId })).rejects.toThrow(
      /não encontrado|já aceito|já revogado/i,
    );

    const estado = await withServiceRole(async (c) => {
      const { rows } = await c.query<{
        aceito_em: string | null;
        revogado_em: string | null;
      }>(
        `select aceito_em, revogado_em from public.invitations where id = $1`,
        [conviteId],
      );
      return rows[0]!;
    });
    expect(estado.aceito_em).not.toBeNull();
    expect(estado.revogado_em).toBeNull();
  });

  it('não-admin não revoga convite', async () => {
    const admin = await createTestUser('admin-inv11@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const ana = await createTestUser('ana-inv3@exemplo.com', { nome: 'Ana' });

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'para-nao-admin@exemplo.com',
      papelDestino: 'advisor',
    });
    const conviteId = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from public.invitations where email = 'para-nao-admin@exemplo.com'`,
      );
      return rows[0]!.id;
    });
    void url;

    await expect(
      revogarConvite(ctxCliente(ana.id), { conviteId }),
    ).rejects.toThrow(/permissão/i);
  });

  it('a revogação é auditada como convite_revogado', async () => {
    const admin = await createTestUser('admin-inv12@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'auditar-revogacao@exemplo.com',
      papelDestino: 'advisor',
    });
    void url;
    const conviteId = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from public.invitations where email = 'auditar-revogacao@exemplo.com'`,
      );
      return rows[0]!.id;
    });

    await revogarConvite(ctxAdmin(admin.id), { conviteId });

    const acoes = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ acao: string }>(
        `select acao from public.audit_log order by id`,
      );
      return rows.map((r) => r.acao);
    });

    expect(acoes).toEqual(['convite_criado', 'convite_revogado']);
  });

  it('a revogação VENCE um aceite em voo, e não é perdida pela compensação', async () => {
    // BLOQUEADOR da revisão adversarial da Tarefa 7b, e defeito de desenho:
    // `aceito_em` carregava dois significados, "reivindicado" e "aceito de
    // fato". A revogação olhava essa coluna e portanto RECUSAVA revogar um
    // convite meramente reivindicado; quando o aceite falhava logo depois, a
    // compensação zerava a coluna e reabria o convite, apagando junto uma
    // revogação que já tinha sido recusada. A admin lia "já aceito ou já
    // revogado" na tela, e o mesmo token concedia papel de plataforma depois.
    // A migration 0006 separou `reivindicado_em` de `aceito_em`.
    const admin = await createTestUser('admin-inv9@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'javem@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;
    const conviteId = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from public.invitations where email = 'javem@exemplo.com'`,
      );
      return rows[0]!.id;
    });

    // Modelo sequencial e determinístico da corrida: o aceite já reivindicou
    // (está em voo) e só então a admin clica em Revogar. Sequencial de
    // propósito — uma corrida real por temporização seria instável, e o que
    // importa aqui é a INVARIANTE, não o escalonamento.
    await withServiceRole(async (c) => {
      await c.query(`update public.invitations set reivindicado_em = now() where id = $1`, [
        conviteId,
      ]);
    });

    // A revogação precisa PASSAR. Antes da correção, lançava aqui.
    await revogarConvite(ctxAdmin(admin.id), { conviteId });

    // O aceite em voo falha e compensa, soltando só a reivindicação. A cláusula
    // `revogado_em is null` é a da compensação real: é ela que faz a revogação
    // sobreviver a este passo.
    await withServiceRole(async (c) => {
      await c.query(
        `update public.invitations set reivindicado_em = null
          where id = $1 and revogado_em is null and aceito_em is null`,
        [conviteId],
      );
    });

    // E então alguém usa o token de novo.
    await expect(
      aceitarConvite({ token, nome: 'Intrusa', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);

    // E a revogação continua registrada, com auditoria.
    const estado = await withServiceRole(async (c) => {
      const i = await c.query<{ revogado_em: string | null }>(
        `select revogado_em from public.invitations where id = $1`,
        [conviteId],
      );
      const a = await c.query<{ n: string }>(
        `select count(*)::text as n from public.audit_log where acao = 'convite_revogado'`,
      );
      return { revogadoEm: i.rows[0]!.revogado_em, auditorias: Number(a.rows[0]!.n) };
    });

    expect(estado.revogadoEm).not.toBeNull();
    expect(estado.auditorias).toBe(1);
  });
});
