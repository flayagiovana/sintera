'use client';

import { useActionState } from 'react';
import { entrar } from '@/auth/actions';

export default function LoginPage() {
  const [estado, acao, pendente] = useActionState(entrar, { erro: '' });

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-8 px-6">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">Sintera</h1>
        <p className="mt-2 text-sm text-neutral-600">Entre para continuar.</p>
      </div>

      <form action={acao} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm">
          E-mail
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className="rounded-md border border-neutral-300 px-3 py-2"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          Senha
          <input
            name="senha"
            type="password"
            required
            autoComplete="current-password"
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
          {pendente ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
