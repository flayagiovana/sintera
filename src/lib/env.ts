import { z } from 'zod';

const schema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    EMAIL_DRIVER: z.enum(['console', 'resend']),
    RESEND_API_KEY: z.string().min(1).optional(),
    EMAIL_FROM: z.string().min(1),
    APP_URL: z.string().url(),
  })
  .refine((v) => v.EMAIL_DRIVER !== 'resend' || Boolean(v.RESEND_API_KEY), {
    message: 'RESEND_API_KEY é obrigatória quando EMAIL_DRIVER=resend',
    path: ['RESEND_API_KEY'],
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const resultado = schema.safeParse(source);
  if (!resultado.success) {
    const detalhes = resultado.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Variáveis de ambiente inválidas — ${detalhes}`);
  }
  return resultado.data;
}
