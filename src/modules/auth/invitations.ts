import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import { createServerClient } from '@/db/client';
import { enviarEmail } from '@/lib/mailer';
import { env } from '@/lib/env.server';
import type { AuthContext } from '@/auth/context';

const VALIDADE_DIAS = 7;

const criarSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
    // Mensagens próprias, como no `aceitarSchema` abaixo: sem elas o Zod
    // responde em inglês ("Invalid option: expected one of...", "Invalid UUID")
    // e esse texto chega à tela, contra a regra de interface em pt-BR.
    papelDestino: z.enum(['owner', 'advisor'], {
      message: 'Escolha entre empresário e advisor.',
    }),
    orgId: z.string().uuid('Escolha uma organização válida.').optional(),
  })
  .refine((v) => (v.papelDestino === 'owner' ? Boolean(v.orgId) : !v.orgId), {
    message: 'Convite de empresário exige organização; convite de advisor não usa.',
    path: ['orgId'],
  });

const aceitarSchema = z.object({
  // A mensagem é a mesma de token inexistente, e de propósito: um token curto
  // demais é um token que não existe. Sem isto, o texto padrão do Zod ("Too
  // small: expected string to have >=20 characters") chegava em inglês à tela
  // de quem foi convidada, e ainda distinguia "malformado" de "inexistente".
  token: z.string().min(20, 'Convite inválido ou expirado.'),
  nome: z.string().trim().min(2, 'Informe seu nome.').max(120, 'Nome muito longo.'),
  // O teto de 72 é do bcrypt do servidor de auth: acima disso ele devolve erro
  // interno, que a tela traduz como "tente novamente em instantes" — para uma
  // condição permanente. A pessoa retentaria para sempre. Melhor recusar aqui,
  // com uma frase que diz o que fazer.
  senha: z
    .string()
    .min(8, 'A senha precisa de ao menos 8 caracteres.')
    .max(72, 'A senha pode ter no máximo 72 caracteres.'),
});

/** O token vai por e-mail; no banco guardamos só o hash. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function criarConvite(
  ctx: AuthContext,
  input: { email: string; papelDestino: 'owner' | 'advisor'; orgId?: string },
): Promise<{ url: string; emailEnviado: boolean }> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para criar convites.');
  }

  const dados = criarSchema.parse(input);
  const db = createAdminClient();

  // Recusar AQUI o e-mail que já tem conta, em vez de deixar o aceite falhar.
  // Sem isto, o convite é criado e enviado normalmente, e é a pessoa convidada
  // quem descobre o problema: ela clica no link, preenche o formulário, e lê
  // "Tente novamente em instantes" — uma frase que promete conserto para uma
  // condição permanente, e que ela vai obedecer indefinidamente. É a mesma
  // armadilha que o teto de 72 na senha, logo acima, existe para evitar.
  //
  // O erro é da facilitadora e o custo estava caindo em quem foi convidado.
  // Melhor errar na cara de quem pode corrigir.
  const { data: contaExistente } = await db
    .from('users')
    .select('id')
    .eq('email', dados.email)
    .maybeSingle();

  if (contaExistente) {
    throw new Error(`Já existe uma conta com o e-mail ${dados.email}.`);
  }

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

  // Mesma razão da tradução em `criarOrganizacao`: sem isto, uma organização
  // inexistente devolvia `insert or update on table "invitations" violates
  // foreign key constraint "invitations_org_id_fkey"` direto na tela.
  if (error?.code === '23503') {
    throw new Error('A organização escolhida não existe mais.');
  }
  if (error) throw new Error(`Não foi possível criar o convite: ${error.message}`);

  const url = `${env.APP_URL}/convite/${token}`;

  // A auditoria vem ANTES do envio, e é verificada. O que se registra aqui é
  // "saiu um link que concede papel de plataforma" — e esse registro precisa
  // existir antes de o link sair, não depois. Se a auditoria falhar, o convite
  // fica no banco sem token conhecido por ninguém: inútil e inofensivo, que é
  // o lado certo para errar.
  const { error: erroAuditoria } = await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'convite_criado',
    recurso_tipo: 'invitation',
    recurso_id: data.id,
    org_id: dados.orgId ?? null,
    metadata: { papel_destino: dados.papelDestino },
  });
  if (erroAuditoria) {
    throw new Error(`Falha ao registrar a auditoria do convite: ${erroAuditoria.message}`);
  }

  // Uma falha de envio NÃO pode derrubar esta função. O convite já existe e é
  // válido, mas o token só existe aqui: o banco guarda apenas o hash. Se
  // deixássemos a exceção subir, a URL morreria com ela, e o único recurso da
  // facilitadora seria criar um segundo convite para o mesmo endereço.
  // Devolvemos o link e contamos que o e-mail não saiu — ela copia e manda pelo
  // caminho que quiser.
  let emailEnviado = true;
  try {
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
  } catch (erroEmail) {
    emailEnviado = false;
    console.error(`[convite] convite ${data.id} criado, mas o e-mail falhou:`, erroEmail);
  }

  return { url, emailEnviado };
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
    .select('id, org_id, email, papel_destino, expira_em, aceito_em, revogado_em')
    .eq('token_hash', hashToken(dados.token))
    .maybeSingle();

  // Mensagem única para token inexistente, expirado, revogado ou já usado:
  // não damos pistas sobre convites de terceiros.
  const invalido =
    !convite ||
    convite.aceito_em !== null ||
    convite.revogado_em !== null ||
    new Date(convite.expira_em).getTime() < Date.now();

  if (invalido) throw new Error('Convite inválido ou expirado.');

  // REIVINDICAÇÃO ATÔMICA. A checagem acima é feita em memória, e duas
  // requisições simultâneas com o mesmo token passariam as duas por ela. Aqui o
  // `.is(...)` dentro do próprio UPDATE faz o Postgres decidir quem ganha: só
  // uma das duas afeta uma linha, e a outra sai por esta porta com a mesma
  // mensagem genérica de sempre.
  //
  // Reivindicar ANTES de criar o acesso, e não depois, é o que impede o estado
  // pela metade: sem isso, uma falha entre criar o usuário e gravar o vínculo
  // deixaria a pessoa com conta, sem organização e com o convite ainda aberto —
  // e a nova tentativa esbarraria em "e-mail já cadastrado", sem saída.
  //
  // A reivindicação marca `reivindicado_em`, NÃO `aceito_em`. Ver a migration
  // 0006: usar `aceito_em` para as duas coisas fazia `revogarConvite` recusar
  // revogar um convite meramente reivindicado, e a compensação seguinte apagava
  // a revogação junto — a admin lia "já aceito", e o token concedia papel
  // depois. `aceito_em` só é gravado no fim, quando o acesso existe de verdade.
  const { data: reivindicado } = await db
    .from('invitations')
    .update({ reivindicado_em: new Date().toISOString() })
    .eq('id', convite.id)
    .is('reivindicado_em', null)
    .is('aceito_em', null)
    .is('revogado_em', null)
    .select('id')
    .maybeSingle();

  if (!reivindicado) throw new Error('Convite inválido ou expirado.');

  let userIdCriado: string | null = null;
  // Depois da finalização, o convite passa a poder ter sido oferecido à admin
  // como "já aceito". Ver a compensação lá embaixo: a partir daqui, reabrir
  // deixa de ser gentileza e vira ressurreição de credencial.
  let finalizou = false;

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

    // FINALIZAÇÃO — só agora `aceito_em` é gravado, porque só agora o acesso
    // existe de verdade. E é aqui que a corrida com a revogação se resolve: o
    // `.is('revogado_em', null)` significa "se a admin revogou enquanto eu
    // trabalhava, eu perdi". Nesse caso nenhuma linha é afetada, caímos na
    // compensação, e a revogação dela permanece de pé — que é o desfecho certo,
    // porque quem decidiu por último foi uma pessoa, não uma requisição.
    const { data: finalizado } = await db
      .from('invitations')
      .update({ aceito_em: new Date().toISOString() })
      .eq('id', convite.id)
      .is('revogado_em', null)
      .select('id')
      .maybeSingle();

    if (!finalizado) throw new Error('Convite inválido ou expirado.');
    finalizou = true;

    // A auditoria fica DENTRO do try. `SECURITY_PRIVACY.md` lista mudança de
    // papel como a primeira ação que o audit_log registra — conceder papel de
    // plataforma sem deixar rastro não é sucesso, é falha silenciosa. Aqui
    // dentro, uma falha de auditoria aciona a compensação e desfaz tudo, em vez
    // de devolver "deu certo" para um papel concedido às escuras.
    const { error: e4 } = await db.from('audit_log').insert({
      actor_user_id: userIdCriado,
      acao: 'convite_aceito',
      recurso_tipo: 'invitation',
      recurso_id: convite.id,
      org_id: convite.org_id,
      metadata: { papel_destino: convite.papel_destino },
    });
    if (e4) throw new Error(`Falha ao registrar a auditoria: ${e4.message}`);
  } catch (erro) {
    // COMPENSAÇÃO. Uma falha transitória não pode queimar o único link que a
    // pessoa tem. Apagar o usuário de auth cascateia para public.users (o FK é
    // `on delete cascade`), e devolver o convite ao estado não usado permite
    // tentar de novo.
    //
    // `deleteUser` NÃO LANÇA — devolve `{ error }`. Uma versão anterior deste
    // bloco ignorava esse retorno e afirmava, no comentário, que a ordem das
    // duas operações bastava. Não bastava: com o delete falhando, o convite era
    // reaberto com a conta ainda de pé E COM O PAPEL JÁ CONCEDIDO. A pessoa
    // ficava com acesso sem perfil, sem auditoria, e o convite entrava num laço
    // — cada nova tentativa esbarrava em "e-mail já cadastrado", compensava e
    // reabria de novo, para sempre.
    //
    // Por isso: se não conseguimos apagar a conta, o convite FICA reivindicado.
    // Estado travado que grita no log é melhor do que estado que parece
    // disponível e nunca funciona.
    if (userIdCriado) {
      const { error: erroDelete } = await db.auth.admin.deleteUser(userIdCriado);
      if (erroDelete) {
        console.error(
          `[convite] COMPENSAÇÃO INCOMPLETA — conta ${userIdCriado} não pôde ser ` +
            `removida (${erroDelete.message}). O convite ${convite.id} fica ` +
            'reivindicado de propósito; é preciso intervenção manual.',
        );
        throw erro;
      }
    }

    // DEPOIS DA FINALIZAÇÃO, NÃO SE REABRE. Aqui só chega quem falhou na
    // auditoria, e nesse ponto `aceito_em` já está gravado há alguns
    // milissegundos — tempo suficiente para a admin ter clicado em Revogar e
    // ter lido "já aceito". Se reabríssemos, aquela recusa viraria mentira e o
    // token voltaria a conceder papel de plataforma: exatamente o defeito que
    // a migration 0006 diz ter eliminado, só que por uma janela mais estreita.
    // Estreitar não é fechar.
    //
    // Então o convite fica CONSUMIDO e inerte. A conta foi apagada logo acima,
    // ninguém entra com aquele link, e a admin emite outro. O princípio é o
    // mesmo do ramo do `deleteUser`: entre um estado travado que grita no log e
    // um estado que parece disponível, o travado é sempre o certo. Errar para o
    // lado da credencial viva não é opção.
    if (finalizou) {
      console.error(
        `[convite] convite ${convite.id} permanece CONSUMIDO de propósito: a ` +
          'auditoria falhou depois da finalização, e reabri-lo ressuscitaria um ' +
          'link que já pode ter sido recusado à admin como "já aceito". ' +
          'Emita um convite novo.',
      );
      throw erro;
    }

    // Antes da finalização, reabrir é seguro e desejável: uma falha transitória
    // não pode queimar o único link que a pessoa tem. Solta APENAS a
    // reivindicação, nunca `revogado_em` — se a admin revogou durante a janela,
    // a revogação dela sobrevive a esta compensação.
    const { error: erroSoltar } = await db
      .from('invitations')
      .update({ reivindicado_em: null })
      .eq('id', convite.id)
      .is('revogado_em', null)
      .is('aceito_em', null);
    if (erroSoltar) {
      console.error(
        `[convite] convite ${convite.id} não pôde ser devolvido ao estado não ` +
          `usado (${erroSoltar.message}).`,
      );
    }

    throw erro;
  }

  return { userId: userIdCriado };
}

const revogarSchema = z.object({
  conviteId: z.string().uuid('Identificador de convite inválido.'),
});

export async function revogarConvite(
  ctx: AuthContext,
  input: { conviteId: string },
): Promise<void> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para revogar convites.');
  }

  const dados = revogarSchema.parse(input);
  const db = createAdminClient();

  // Condição no próprio UPDATE, para que seja o Postgres a decidir, não uma
  // checagem em memória. Quem chama aqui já é admin autenticado, então a
  // mensagem de "não encontrado" pode ser específica, ao contrário da mensagem
  // genérica do aceite.
  //
  // REPARE NO QUE NÃO ESTÁ AQUI: não há `.is('reivindicado_em', null)`, e a
  // ausência é deliberada. Um aceite em voo NÃO bloqueia a revogação — a admin
  // vence. Antes da migration 0006 as duas coisas moravam em `aceito_em`, e o
  // resultado era o pior desfecho possível: a revogação era recusada com "já
  // aceito", o aceite falhava logo depois, a compensação reabria o convite, e o
  // token seguia concedendo papel de plataforma. A admin tinha lido na tela que
  // havia cancelado.
  //
  // Consequência boa de graça: convite preso porque o processo morreu no meio
  // do aceite continua revogável. Antes, ficava travado para sempre.
  const { data: revogado, error: erroRevogar } = await db
    .from('invitations')
    .update({ revogado_em: new Date().toISOString(), revogado_por: ctx.userId })
    .eq('id', dados.conviteId)
    .is('aceito_em', null)
    .is('revogado_em', null)
    .select('id, org_id')
    .maybeSingle();

  if (erroRevogar) {
    throw new Error(`Não foi possível revogar o convite: ${erroRevogar.message}`);
  }
  if (!revogado) {
    throw new Error('Convite não encontrado, já aceito ou já revogado.');
  }

  // Auditoria VERIFICADA — mesma regra do resto do arquivo: revogar um convite
  // que concederia papel de plataforma sem deixar rastro não é sucesso.
  //
  // Mas AQUI a compensação não pode ser desfazer. Uma versão anterior fazia
  // isso, e era o único ponto do arquivo que errava para o lado da credencial
  // VIVA: a facilitadora digita o e-mail errado num convite de empresário —
  // o caso que docs/BACKLOG.md aponta como o mais provável de todos —, clica
  // em Revogar, a auditoria está momentaneamente fora, e o link volta a valer
  // pelos 7 dias restantes. Se a falha de auditoria for persistente, aquele
  // convite não pode mais ser revogado nunca.
  //
  // Então a revogação FICA de pé, e a mensagem diz a verdade em vez de fingir
  // que nada aconteceu. Inerte sempre ganha de vivo.
  const { error: erroAuditoria } = await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'convite_revogado',
    recurso_tipo: 'invitation',
    recurso_id: revogado.id,
    org_id: revogado.org_id,
    metadata: {},
  });

  if (erroAuditoria) {
    console.error(
      `[convite] convite ${revogado.id} foi revogado, mas a auditoria falhou ` +
        `(${erroAuditoria.message}). A revogação permanece de pé de propósito.`,
    );
    throw new Error(
      'O convite FOI revogado e o link já não vale — mas o registro de ' +
        'auditoria falhou. Avise quem cuida do sistema.',
    );
  }
}

export type Convite = {
  id: string;
  email: string;
  papelDestino: 'owner' | 'advisor';
  orgId: string | null;
  orgNome: string | null;
  expiraEm: string;
  reivindicadoEm: string | null;
  aceitoEm: string | null;
  revogadoEm: string | null;
  criadoEm: string;
};

export async function listarConvites(ctx: AuthContext): Promise<Convite[]> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para listar convites.');
  }

  // Leitura pela RLS, e não por service_role: a política `invitations_le_admin`
  // já restringe a admin. Ler por aqui faz a política ser exercitada de
  // verdade em produção — se um dia ela quebrar, a tela some em vez de vazar.
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from('invitations')
    .select(
      'id, email, papel_destino, org_id, expira_em, reivindicado_em, aceito_em, revogado_em, created_at, organizations(nome)',
    )
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Não foi possível listar os convites: ${error.message}`);

  return (data ?? []).map((c) => {
    // O embed do PostgREST para uma FK many-to-one costuma vir como objeto,
    // mas tratamos os dois formatos por segurança — sem tipos gerados do
    // banco, o cliente não garante a forma exata em tempo de compilação.
    const org = c.organizations as { nome: string } | { nome: string }[] | null;
    const orgNome = Array.isArray(org) ? (org[0]?.nome ?? null) : (org?.nome ?? null);

    return {
      id: c.id as string,
      email: c.email as string,
      papelDestino: c.papel_destino as 'owner' | 'advisor',
      orgId: c.org_id as string | null,
      orgNome,
      expiraEm: c.expira_em as string,
      reivindicadoEm: c.reivindicado_em as string | null,
      aceitoEm: c.aceito_em as string | null,
      revogadoEm: c.revogado_em as string | null,
      criadoEm: c.created_at as string,
    };
  });
}
