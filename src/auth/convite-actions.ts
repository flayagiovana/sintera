'use server';

import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import { aceitarConvite } from '@/modules/auth/invitations';

/** A única mensagem de negócio que pode chegar a quem ainda não entrou. */
const CONVITE_INVALIDO = 'Convite inválido ou expirado.';

export async function aceitarConviteAction(
  _anterior: { erro: string } | null,
  formData: FormData,
): Promise<{ erro: string }> {
  try {
    await aceitarConvite({
      token: String(formData.get('token') ?? ''),
      nome: String(formData.get('nome') ?? ''),
      senha: String(formData.get('senha') ?? ''),
    });
  } catch (erro) {
    // Quem vê esta tela NÃO está autenticado, e devolver `erro.message` cru
    // entregaria a ela o texto interno do provedor de auth ("email already
    // registered" diz que aquele endereço já tem conta) e o JSON de um
    // ZodError. Nada disso é para os olhos de um visitante. Três casos:

    // 1. Validação do formulário — a mensagem é nossa e é útil.
    if (erro instanceof ZodError) {
      return { erro: erro.issues[0]?.message ?? 'Confira os dados informados.' };
    }

    // 2. Token inexistente, expirado ou já usado — mensagem única de propósito,
    //    para não dar pistas sobre convites de terceiros.
    if (erro instanceof Error && erro.message === CONVITE_INVALIDO) {
      return { erro: CONVITE_INVALIDO };
    }

    // 3. Qualquer outra coisa é falha nossa. A pessoa recebe uma frase que não
    //    revela nada; o detalhe fica no servidor, onde alguém pode agir.
    //    `console.error` aqui carrega mensagem de erro e identificadores — não
    //    conteúdo empresarial, conforme CLAUDE.md.
    console.error('[convite] falha ao aceitar:', erro);
    return {
      erro: 'Não foi possível criar seu acesso. Tente novamente em instantes.',
    };
  }

  // FORA do try de propósito: `redirect()` sinaliza por exceção, e se ficasse
  // dentro seria capturada pelo `catch` acima e viraria mensagem de erro numa
  // operação que deu certo.
  redirect('/login');
}
