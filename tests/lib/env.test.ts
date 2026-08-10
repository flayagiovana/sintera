import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';

const base = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  EMAIL_DRIVER: 'console',
  EMAIL_FROM: 'Sintera <ola@sintera.app>',
  APP_URL: 'http://localhost:3000',
};

describe('parseEnv', () => {
  it('aceita um ambiente completo', () => {
    const env = parseEnv(base);
    expect(env.EMAIL_DRIVER).toBe('console');
    expect(env.APP_URL).toBe('http://localhost:3000');
  });

  it('recusa quando falta uma variável obrigatória', () => {
    const incompleto = { ...base, SUPABASE_SERVICE_ROLE_KEY: undefined };
    expect(() => parseEnv(incompleto)).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it('exige RESEND_API_KEY quando o driver de e-mail é resend', () => {
    const semChave = { ...base, EMAIL_DRIVER: 'resend' };
    expect(() => parseEnv(semChave)).toThrow(/RESEND_API_KEY/);
  });

  it('recusa um driver de e-mail desconhecido', () => {
    expect(() => parseEnv({ ...base, EMAIL_DRIVER: 'smtp' })).toThrow();
  });
});
