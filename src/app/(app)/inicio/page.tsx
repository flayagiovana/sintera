import { requireAuth } from '@/auth/context';

export default async function InicioPage() {
  const ctx = await requireAuth();

  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-medium">Olá, {ctx.nome || ctx.email}.</h1>
      <p className="text-sm text-neutral-600">
        Papel: {ctx.role} · Organizações vinculadas: {ctx.orgIds.length}
      </p>
    </div>
  );
}
