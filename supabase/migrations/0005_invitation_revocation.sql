-- Revogar NÃO apaga a linha. Um convite revogado é evidência: quem convidou
-- quem, quando, e que foi cancelado. Apagar destruiria o rastro que o
-- audit_log referencia por id.
alter table public.invitations
  add column revogado_em  timestamptz,
  add column revogado_por uuid references public.users (id);

comment on column public.invitations.revogado_em is
  'Quando o convite foi cancelado. Linha preservada de propósito: é evidência.';

-- Não há grant novo: `authenticated` já tem `select` na tabela inteira, e a
-- política continua sendo `is_admin()`.
