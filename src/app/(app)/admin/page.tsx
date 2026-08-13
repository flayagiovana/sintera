import { notFound } from 'next/navigation';
import { requireAuth } from '@/auth/context';
import { listarOrganizacoes } from '@/modules/admin/organizations';
import { listarConvites } from '@/modules/auth/invitations';
import { FormularioConvite, FormularioOrganizacao, ListaConvites } from './formularios';

export default async function AdminPage() {
  const ctx = await requireAuth();

  // `notFound()`, e não `redirect('/')`: para quem não é admin, a área
  // administrativa não existe. A tela não confirma nem nega que exista.
  if (ctx.role !== 'admin') notFound();

  const [organizacoes, convites] = await Promise.all([
    listarOrganizacoes(ctx),
    listarConvites(ctx),
  ]);

  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <div>
        <h1 className="text-xl font-medium">Administração</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Crie organizações e convide empresários e advisors para a Sintera.
        </p>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-base font-medium">Nova organização</h2>
        <FormularioOrganizacao />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-base font-medium">Convidar</h2>
        <FormularioConvite organizacoes={organizacoes} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-base font-medium">Convites</h2>
        <ListaConvites convites={convites} />
      </section>
    </div>
  );
}
