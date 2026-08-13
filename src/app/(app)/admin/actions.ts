'use server';

import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import { requireAuth } from '@/auth/context';
import { criarOrganizacao } from '@/modules/admin/organizations';
import { criarConvite, revogarConvite } from '@/modules/auth/invitations';

export type EstadoAdmin = { erro: string; ok?: string };

/**
 * Mensagem devolvida quando quem chama a action não é admin.
 *
 * A REGRA MAIS IMPORTANTE DESTA TAREFA: uma server action é um ENDPOINT,
 * alcançável por requisição direta, independente da tela que a renderizou.
 * Cada action abaixo resolve o próprio contexto por `requireAuth()` e
 * verifica `ctx.role === 'admin'` por conta própria, ANTES de chamar o
 * módulo — guardar só a página (`notFound()` em page.tsx) seria teatro, pois
 * bastaria descobrir o id da action. O `ctx` nunca vem do cliente: nem por
 * argumento, nem por campo de formulário, nem por prop.
 */
const SEM_PERMISSAO = 'Sem permissão.';

/**
 * Traduz um erro em mensagem de tela, seguindo o padrão de
 * `src/auth/convite-actions.ts`: ZodError devolve a mensagem do primeiro
 * issue; erro conhecido (lançado pelo próprio módulo) devolve a própria
 * mensagem — aqui quem vê a tela já é admin autenticado, então pode ser
 * específica; qualquer outra coisa vira frase genérica, com o detalhe só no
 * log do servidor.
 */
function paraErro(erro: unknown, generica: string): string {
  if (erro instanceof ZodError) {
    return erro.issues[0]?.message ?? 'Confira os dados informados.';
  }
  if (erro instanceof Error) {
    return erro.message;
  }
  console.error('[admin]', generica, erro);
  return generica;
}

export async function criarOrganizacaoAction(
  _anterior: EstadoAdmin,
  formData: FormData,
): Promise<EstadoAdmin> {
  const ctx = await requireAuth();
  if (ctx.role !== 'admin') return { erro: SEM_PERMISSAO };

  try {
    await criarOrganizacao(ctx, {
      nome: String(formData.get('nome') ?? ''),
      slug: String(formData.get('slug') ?? ''),
    });
  } catch (erro) {
    return {
      erro: paraErro(
        erro,
        'Não foi possível criar a organização. Tente novamente em instantes.',
      ),
    };
  }

  revalidatePath('/admin');
  return { erro: '', ok: 'Organização criada.' };
}

export async function criarConviteAction(
  _anterior: EstadoAdmin,
  formData: FormData,
): Promise<EstadoAdmin> {
  const ctx = await requireAuth();
  if (ctx.role !== 'admin') return { erro: SEM_PERMISSAO };

  const orgId = String(formData.get('orgId') ?? '');

  try {
    const { url } = await criarConvite(ctx, {
      email: String(formData.get('email') ?? ''),
      // Sem coerção para um valor padrão: um valor fora de 'owner'/'advisor'
      // (só possível por requisição direta, não pela tela) precisa cair no
      // z.enum(...) de `criarConvite` e virar ZodError, não silenciosamente
      // virar 'advisor'.
      papelDestino: String(formData.get('papelDestino') ?? '') as 'owner' | 'advisor',
      orgId: orgId || undefined,
    });

    revalidatePath('/admin');
    // A URL aparece só agora: o banco guarda apenas o hash do token, e este é
    // o único momento em que o link completo existe fora do e-mail enviado.
    return {
      erro: '',
      ok: `Convite criado. Copie o link agora — depois desta tela, ele não aparece de novo: ${url}`,
    };
  } catch (erro) {
    return {
      erro: paraErro(
        erro,
        'Não foi possível criar o convite. Tente novamente em instantes.',
      ),
    };
  }
}

export async function revogarConviteAction(
  _anterior: EstadoAdmin,
  formData: FormData,
): Promise<EstadoAdmin> {
  const ctx = await requireAuth();
  if (ctx.role !== 'admin') return { erro: SEM_PERMISSAO };

  try {
    await revogarConvite(ctx, { conviteId: String(formData.get('conviteId') ?? '') });
  } catch (erro) {
    return {
      erro: paraErro(
        erro,
        'Não foi possível revogar o convite. Tente novamente em instantes.',
      ),
    };
  }

  revalidatePath('/admin');
  return { erro: '', ok: 'Convite revogado.' };
}
