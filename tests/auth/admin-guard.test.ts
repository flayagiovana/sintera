// Varredura explícita sobre uma lista fechada de funções de admin. Cada uma
// precisa recusar `role: 'owner'` e `role: 'advisor'` antes de tocar em
// qualquer coisa (banco, e-mail). Acrescentar uma função de admin nova em
// src/modules/**/* SEM acrescentá-la à lista `FUNCOES_DE_ADMIN` abaixo é
// exatamente o esquecimento que este arquivo existe para pegar — ele não
// prova nada sobre uma função que não está na lista.
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/context';

vi.mock('@/lib/mailer', () => ({
  enviarEmail: vi.fn(async () => undefined),
}));

const { criarOrganizacao, listarOrganizacoes } = await import(
  '@/modules/admin/organizations'
);
const { criarConvite, revogarConvite, listarConvites } = await import(
  '@/modules/auth/invitations'
);

function ctx(role: 'owner' | 'advisor'): AuthContext {
  return {
    userId: '00000000-0000-0000-0000-000000000000',
    email: 'alguem@exemplo.com',
    nome: 'Alguém',
    role,
    orgIds: [],
  };
}

const FUNCOES_DE_ADMIN = [
  {
    nome: 'criarOrganizacao',
    chamar: (c: AuthContext) => criarOrganizacao(c, { nome: 'X', slug: 'x' }),
  },
  {
    nome: 'criarConvite',
    chamar: (c: AuthContext) =>
      criarConvite(c, { email: 'a@exemplo.com', papelDestino: 'advisor' }),
  },
  {
    nome: 'revogarConvite',
    chamar: (c: AuthContext) =>
      revogarConvite(c, { conviteId: '00000000-0000-0000-0000-000000000001' }),
  },
  {
    nome: 'listarConvites',
    chamar: (c: AuthContext) => listarConvites(c),
  },
  {
    nome: 'listarOrganizacoes',
    chamar: (c: AuthContext) => listarOrganizacoes(c),
  },
] as const;

describe('guarda de admin — varredura sobre a lista explícita acima', () => {
  const papeis = ['owner', 'advisor'] as const;

  for (const { nome, chamar } of FUNCOES_DE_ADMIN) {
    for (const role of papeis) {
      it(`${nome} recusa role '${role}'`, async () => {
        await expect(chamar(ctx(role))).rejects.toThrow(/permissão/i);
      });
    }
  }
});
