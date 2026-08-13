'use client';

import { useActionState } from 'react';
import { aceitarConviteAction } from '@/auth/convite-actions';

export function Formulario({ token }: { token: string }) {
  const [estado, acao, pendente] = useActionState(aceitarConviteAction, { erro: '' });

  return (
    <form action={acao} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />

      <label className="flex flex-col gap-1.5 text-sm">
        Nome
        <input
          name="nome"
          type="text"
          required
          minLength={2}
          autoComplete="name"
          className="rounded-md border border-neutral-300 px-3 py-2"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm">
        Senha
        <input
          name="senha"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          className="rounded-md border border-neutral-300 px-3 py-2"
        />
      </label>

      {estado.erro ? (
        <p role="alert" className="text-sm text-red-700">
          {estado.erro}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pendente}
        className="rounded-md bg-neutral-900 px-4 py-2 text-white disabled:opacity-60"
      >
        {pendente ? 'Criando acesso…' : 'Criar acesso'}
      </button>
    </form>
  );
}
