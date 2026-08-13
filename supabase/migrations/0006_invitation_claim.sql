-- `aceito_em` carregava DOIS significados, e essa ambiguidade era um defeito de
-- segurança, não de estilo.
--
-- O aceite marcava `aceito_em` logo no início, como reivindicação, para que duas
-- requisições simultâneas não criassem dois acessos. Só que `revogarConvite`
-- também olhava `aceito_em` para decidir se o convite ainda estava aberto — e
-- portanto RECUSAVA revogar um convite que estava apenas reivindicado. Se o
-- aceite falhasse depois (o gatilho mais provável: convidar alguém que já tem
-- conta, o que faz o aceite falhar sempre), a compensação zerava `aceito_em` e
-- reabria o convite. A revogação, já recusada, sumia sem rastro: a admin lia
-- "já aceito ou já revogado", e o mesmo token concedia papel de plataforma
-- depois.
--
-- Separar os dois estados resolve na raiz:
--   reivindicado_em → um aceite está em voo
--   aceito_em       → o acesso foi criado, de fato e para valer
--   revogado_em     → cancelado pela admin
--
-- Com a separação, a revogação deixa de olhar `reivindicado_em` e passa a
-- VENCER dentro da janela; o aceite, ao finalizar, revalida `revogado_em` e
-- compensa se perdeu a corrida.
--
-- Efeito colateral desejado: um convite que ficou preso porque o processo
-- morreu no meio do aceite continua revogável pela admin, porque a revogação
-- ignora `reivindicado_em`. Antes, ficava travado para sempre.
alter table public.invitations
  add column reivindicado_em timestamptz;

comment on column public.invitations.reivindicado_em is
  'Um aceite está em voo. NÃO significa aceito — quem afirma isso é aceito_em. '
  'A revogação ignora esta coluna de propósito: revogar vence sobre reivindicar.';

-- Convites existentes com aceito_em preenchido foram aceitos de fato (as linhas
-- reivindicadas e não concluídas já haviam sido zeradas pela compensação).
update public.invitations
   set reivindicado_em = aceito_em
 where aceito_em is not null;
