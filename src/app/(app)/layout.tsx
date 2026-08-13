import Link from 'next/link';
import { requireAuth } from '@/auth/context';
import { sair } from '@/auth/actions';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAuth();

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-neutral-200 px-6 py-3">
        <span className="font-medium">Sintera</span>
        <div className="flex items-center gap-4 text-sm text-neutral-600">
          {/* Esconder o link é conveniência, não guarda: quem chega direto em
              /admin sem ser admin recebe 404 (page.tsx) e cada action verifica
              o papel por conta própria. */}
          {ctx.role === 'admin' ? (
            <Link href="/admin" className="underline">
              Administração
            </Link>
          ) : null}
          <span>{ctx.nome || ctx.email}</span>
          <form action={sair}>
            <button type="submit" className="underline">
              Sair
            </button>
          </form>
        </div>
      </header>
      <main className="px-6 py-8">{children}</main>
    </div>
  );
}
