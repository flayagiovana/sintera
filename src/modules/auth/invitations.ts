import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import { enviarEmail } from '@/lib/mailer';
import { env } from '@/lib/env.server';
import type { AuthContext } from '@/auth/context';

const VALIDADE_DIAS = 7;

const criarSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
    papelDestino: z.enum(['owner', 'advisor']),
    orgId: z.string().uuid().optional(),
  })
  .refine((v) => (v.papelDestino === 'owner' ? Boolean(v.orgId) : !v.orgId), {
    message: 'Convite de empresário exige organização; convite de advisor não usa.',
    path: ['orgId'],
  });

const aceitarSchema = z.object({
  token: z.string().min(20),
  nome: z.string().trim().min(2, 'Informe seu nome.'),
  senha: z.string().min(8, 'A senha precisa de ao menos 8 caracteres.'),
});

/** O token vai por e-mail; no banco guardamos só o hash. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function criarConvite(
  ctx: AuthContext,
  input: { email: string; papelDestino: 'owner' | 'advisor'; orgId?: string },
): Promise<{ url: string }> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para criar convites.');
  }

  const dados = criarSchema.parse(input);
  const db = createAdminClient();

  const token = randomBytes(32).toString('base64url');
  const expiraEm = new Date(Date.now() + VALIDADE_DIAS * 24 * 60 * 60 * 1000);

  const { data, error } = await db
    .from('invitations')
    .insert({
      org_id: dados.orgId ?? null,
      email: dados.email,
      papel_destino: dados.papelDestino,
      token_hash: hashToken(token),
      expira_em: expiraEm.toISOString(),
      criado_por: ctx.userId,
    })
    .select('id')
    .single();

  if (error) throw new Error(`Não foi possível criar o convite: ${error.message}`);

  const url = `${env.APP_URL}/convite/${token}`;

  await enviarEmail({
    para: dados.email,
    assunto: 'Seu acesso à Sintera',
    html: `
      <p>Olá,</p>
      <p>Você foi convidada(o) para a Sintera. Clique no link abaixo para criar sua senha e entrar:</p>
      <p><a href="${url}">${url}</a></p>
      <p>O link vale por ${VALIDADE_DIAS} dias.</p>
    `,
  });

  await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'convite_criado',
    recurso_tipo: 'invitation',
    recurso_id: data.id,
    org_id: dados.orgId ?? null,
    metadata: { papel_destino: dados.papelDestino },
  });

  return { url };
}

export async function aceitarConvite(input: {
  token: string;
  nome: string;
  senha: string;
}): Promise<{ userId: string }> {
  const dados = aceitarSchema.parse(input);
  const db = createAdminClient();

  const { data: convite } = await db
    .from('invitations')
    .select('id, org_id, email, papel_destino, expira_em, aceito_em')
    .eq('token_hash', hashToken(dados.token))
    .maybeSingle();

  // Mensagem única para token inexistente, expirado ou já usado:
  // não damos pistas sobre convites de terceiros.
  const invalido =
    !convite ||
    convite.aceito_em !== null ||
    new Date(convite.expira_em).getTime() < Date.now();

  if (invalido) throw new Error('Convite inválido ou expirado.');

  // REIVINDICAÇÃO ATÔMICA — emenda. A checagem acima é feita em memória, e duas
  // requisições simultâneas com o mesmo token passariam as duas por ela. Aqui o
  // `is('aceito_em', null)` dentro do próprio UPDATE faz o Postgres decidir quem
  // ganha: só uma das duas afeta uma linha, e a outra sai por esta porta com a
  // mesma mensagem genérica de sempre.
  //
  // Reivindicar ANTES de criar o acesso, e não depois, é o que impede o estado
  // pela metade: sem isso, uma falha entre criar o usuário e gravar o vínculo
  // deixaria a pessoa com conta, sem organização e com o convite ainda aberto —
  // e a nova tentativa esbarraria em "e-mail já cadastrado", sem saída.
  const { data: reivindicado } = await db
    .from('invitations')
    .update({ aceito_em: new Date().toISOString() })
    .eq('id', convite.id)
    .is('aceito_em', null)
    .select('id')
    .maybeSingle();

  if (!reivindicado) throw new Error('Convite inválido ou expirado.');

  let userIdCriado: string | null = null;

  try {
    const { data: criado, error: erroAuth } = await db.auth.admin.createUser({
      // O token no link prova controle do e-mail; não há segunda confirmação.
      email: convite.email,
      password: dados.senha,
      email_confirm: true,
      user_metadata: { nome: dados.nome },
    });

    if (erroAuth || !criado.user) {
      throw new Error(
        `Não foi possível criar o acesso: ${erroAuth?.message ?? 'erro desconhecido'}`,
      );
    }

    userIdCriado = criado.user.id;

    // O papel vem do convite — nunca do formulário de cadastro.
    if (convite.papel_destino === 'advisor') {
      const { error: e1 } = await db
        .from('users')
        .update({ papel_plataforma: 'advisor' })
        .eq('id', userIdCriado);
      if (e1) throw new Error(`Falha ao atribuir o papel: ${e1.message}`);

      const { error: e2 } = await db
        .from('advisor_profiles')
        .insert({ user_id: userIdCriado, nome_publico: dados.nome });
      if (e2) throw new Error(`Falha ao criar o perfil de advisor: ${e2.message}`);
    }

    if (convite.org_id) {
      const { error: e3 } = await db
        .from('org_members')
        .insert({ org_id: convite.org_id, user_id: userIdCriado, papel: 'owner' });
      if (e3) throw new Error(`Falha ao vincular à organização: ${e3.message}`);
    }
  } catch (erro) {
    // COMPENSAÇÃO. Uma falha transitória não pode queimar o único link que a
    // pessoa tem. Apagar o usuário de auth cascateia para public.users (o FK é
    // `on delete cascade`), e devolver o convite ao estado não usado permite
    // tentar de novo. A ordem importa: solta o convite por último, para que ele
    // nunca fique reutilizável com um usuário órfão ainda de pé.
    if (userIdCriado) await db.auth.admin.deleteUser(userIdCriado);
    await db.from('invitations').update({ aceito_em: null }).eq('id', convite.id);
    throw erro;
  }

  const userId = userIdCriado;

  await db.from('audit_log').insert({
    actor_user_id: userId,
    acao: 'convite_aceito',
    recurso_tipo: 'invitation',
    recurso_id: convite.id,
    org_id: convite.org_id,
    metadata: { papel_destino: convite.papel_destino },
  });

  return { userId };
}
