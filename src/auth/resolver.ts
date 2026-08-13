import type { SupabaseClient } from '@supabase/supabase-js';

export type PapelPlataforma = 'owner' | 'advisor' | 'admin';

export type AuthContext = {
  userId: string;
  email: string;
  nome: string;
  role: PapelPlataforma;
  orgIds: string[];
};

/**
 * Resolve quem é o usuário, a partir de um cliente Supabase já autenticado.
 *
 * O papel vem SEMPRE de `public.users`, lido sob RLS — nunca de cookie, header,
 * corpo da requisição ou `user_metadata`. `user_metadata` é escrito pelo
 * próprio usuário no cadastro: confiar nele para autorização seria entregar a
 * escolha do papel a quem se cadastra. A migration 0002 já protege o banco
 * (o trigger ignora `raw_user_meta_data` e a política de update proíbe
 * autopromoção); esta função é a metade da aplicação da mesma regra, e
 * tests/auth/context.test.ts é o que a mantém honesta.
 *
 * Recebe o cliente em vez de construí-lo porque `createServerClient()` depende
 * de `cookies()` do Next, que não existe fora de uma requisição. Separar as
 * duas coisas é o que permite testar esta função contra o Supabase local, pelo
 * mesmo caminho que a aplicação usa: PostgREST com RLS ligada.
 */
export async function resolverContexto(
  supabase: SupabaseClient,
): Promise<AuthContext | null> {
  const { data: sessao } = await supabase.auth.getUser();
  const authUser = sessao.user;
  if (!authUser) return null;

  const { data: perfil } = await supabase
    .from('users')
    .select('id, email, nome, papel_plataforma')
    .eq('id', authUser.id)
    .single();

  // Sessão válida e sem linha em public.users é invariante quebrada: o trigger
  // handle_new_auth_user deveria ter criado a linha. NÃO devolvemos null aqui —
  // null significaria "não autenticado", requireAuth mandaria para /login, o
  // login funcionaria (a sessão é válida!) e voltaríamos para cá: um laço de
  // redirecionamento infinito, sem mensagem, impossível de diagnosticar pela
  // tela. Falhar alto é pior para uma pessoa e muito melhor para todas as
  // outras: o erro aparece, em vez de virar um cliente preso na porta.
  if (!perfil) {
    throw new Error(
      `Sessão válida sem perfil em public.users (id ${authUser.id}). ` +
        'O trigger handle_new_auth_user falhou ou a linha foi removida.',
    );
  }

  // Sem filtro por org_id de propósito: quem filtra é a RLS
  // (org_members_le_da_propria_org). Se um dia esta linha voltar org alheia, o
  // problema é a política, e tests/db/isolation.test.ts falha antes daqui.
  const { data: vinculos } = await supabase.from('org_members').select('org_id');

  return {
    userId: perfil.id,
    email: perfil.email,
    nome: perfil.nome,
    role: perfil.papel_plataforma as PapelPlataforma,
    orgIds: (vinculos ?? []).map((v) => v.org_id),
  };
}
