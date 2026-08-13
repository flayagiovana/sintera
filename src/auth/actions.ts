'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createServerClient } from '@/db/client';

const loginSchema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
  // Só presença. Comprimento mínimo é política de CADASTRO, e aplicá-la aqui
  // tranca para fora quem tenha uma senha legítima mais curta do que a regra
  // de hoje — com uma mensagem que descreve uma regra que aquela conta não
  // violou. Quem decide se a senha vale é o servidor de auth, não este form.
  senha: z.string().min(1, 'Informe a senha.'),
});

export async function entrar(
  _anterior: { erro: string } | null,
  formData: FormData,
): Promise<{ erro: string }> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    senha: formData.get('senha'),
  });

  if (!parsed.success) {
    return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = await createServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.senha,
  });

  // Mensagem genérica de propósito. Mas atenção ao que isto NÃO entrega:
  // medido nesta base, e-mail existente responde em ~245ms e inexistente em
  // ~84ms, sem sobreposição em 10 amostras — o servidor de auth não faz hash
  // de senha para usuário que não existe, e o TEMPO denuncia o que a mensagem
  // esconde. Uma requisição classifica um e-mail com certeza.
  //
  // Não corrigimos aqui de propósito. Um piso de tempo constante nesta função
  // fecharia a porta da aplicação e deixaria aberta a do Supabase: a chave
  // anônima é pública por desenho, e o mesmo oráculo responde em
  // /auth/v1/token. Fechar de verdade é CAPTCHA no projeto Supabase, e está
  // registrado em docs/BACKLOG.md com condição de pagamento antes do piloto.
  // O risco real é de privacidade, não de acesso: revela QUEM é cliente, não
  // dá acesso a linha alguma.
  if (error) return { erro: 'E-mail ou senha incorretos.' };

  redirect('/inicio');
}

export async function sair(): Promise<void> {
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  redirect('/login');
}
