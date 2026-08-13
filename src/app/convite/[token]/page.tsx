import { Formulario } from './formulario';

export default async function ConvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-8 px-6">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">Bem-vinda(o) à Sintera</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Crie sua senha para acessar a plataforma.
        </p>
      </div>

      <Formulario token={token} />
    </main>
  );
}
