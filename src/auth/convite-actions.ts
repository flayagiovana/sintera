'use server';

import { redirect } from 'next/navigation';
import { aceitarConvite } from '@/modules/auth/invitations';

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
    // `redirect()` sinaliza por exceção; deixe-a passar.
    if (erro instanceof Error && erro.message === 'NEXT_REDIRECT') throw erro;
    return {
      erro:
        erro instanceof Error
          ? erro.message
          : 'Não foi possível criar seu acesso.',
    };
  }

  redirect('/login');
}
