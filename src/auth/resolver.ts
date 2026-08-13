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

  const { data: perfil, error: erroPerfil } = await supabase
    .from('users')
    .select('id, email, nome, papel_plataforma')
    .eq('id', authUser.id)
    .single();

  // PGRST116 é "nenhuma linha" — a invariante quebrada, tratada logo abaixo.
  // Qualquer OUTRO erro (privilégio negado, indisponibilidade, timeout) é
  // outra coisa, e precisa dizer o próprio nome. Sem esta distinção, um
  // `permission denied for table users` sairia daqui acusando um trigger que
  // está perfeito, e mandaria quem for depurar para o lugar errado.
  if (erroPerfil && erroPerfil.code !== 'PGRST116') {
    throw new Error(`Falha ao ler o perfil do usuário: ${erroPerfil.message}`);
  }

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
  const { data: vinculos, error: erroVinculos } = await supabase
    .from('org_members')
    .select('org_id');

  // Erro aqui NÃO pode virar `orgIds: []` em silêncio. Hoje seria inofensivo —
  // lista vazia não abre nada, e a RLS é a fronteira de leitura de qualquer
  // jeito. Mas `orgIds` é a camada 2 de SECURITY_PRIVACY.md, e a partir da
  // Tarefa 7 este contexto é passado para funções que rodam sob
  // createAdminClient(), que IGNORA RLS. Ali, "não pertence a organização
  // alguma" e "a consulta falhou" deixam de ser a mesma coisa — e a segunda,
  // silenciosa, vira exatamente o tipo de bug que ninguém encontra.
  if (erroVinculos) {
    throw new Error(
      `Falha ao resolver vínculos de organização: ${erroVinculos.message}`,
    );
  }

  return {
    userId: perfil.id,
    email: perfil.email,
    nome: perfil.nome,
    role: perfil.papel_plataforma as PapelPlataforma,
    orgIds: (vinculos ?? []).map((v) => v.org_id),
  };
}
