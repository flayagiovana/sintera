import { redirect } from 'next/navigation';
import { getAuthContext } from '@/auth/context';

export default async function RootPage() {
  const ctx = await getAuthContext();
  redirect(ctx ? '/inicio' : '/login');
}
