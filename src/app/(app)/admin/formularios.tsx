'use client';

import { useActionState, useState } from 'react';
import type { Org } from '@/modules/admin/organizations';
import type { Convite } from '@/modules/auth/invitations';
import {
  criarConviteAction,
  criarOrganizacaoAction,
  revogarConviteAction,
  type EstadoAdmin,
} from './actions';

const ESTADO_INICIAL: EstadoAdmin = { erro: '' };

const inputClasse = 'rounded-md border border-neutral-300 px-3 py-2';
const botaoClasse =
  'self-start rounded-md bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-60';

export function FormularioOrganizacao() {
  const [estado, acao, pendente] = useActionState(criarOrganizacaoAction, ESTADO_INICIAL);

  return (
    <form action={acao} className="flex max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm">
        Nome
        <input name="nome" type="text" required className={inputClasse} />
      </label>

      <label className="flex flex-col gap-1.5 text-sm">
        Slug
        <input
          name="slug"
          type="text"
          required
          pattern="[a-z0-9\-]+"
          placeholder="ex.: padaria-do-bairro"
          className={inputClasse}
        />
      </label>

      {estado.erro ? (
        <p role="alert" className="text-sm text-red-700">
          {estado.erro}
        </p>
      ) : null}
      {estado.ok ? (
        <p role="status" className="text-sm text-emerald-700">
          {estado.ok}
        </p>
      ) : null}

      <button type="submit" disabled={pendente} className={botaoClasse}>
        {pendente ? 'Criando…' : 'Criar organização'}
      </button>
    </form>
  );
}

export function FormularioConvite({ organizacoes }: { organizacoes: Org[] }) {
  const [estado, acao, pendente] = useActionState(criarConviteAction, ESTADO_INICIAL);
  const [papel, setPapel] = useState<'owner' | 'advisor'>('owner');

  return (
    <form action={acao} className="flex max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm">
        E-mail
        <input name="email" type="email" required autoComplete="email" className={inputClasse} />
      </label>

      <fieldset className="flex flex-col gap-1.5 text-sm">
        <legend>Papel</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="papelDestino"
              value="owner"
              checked={papel === 'owner'}
              onChange={() => setPapel('owner')}
            />
            Empresário
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="papelDestino"
              value="advisor"
              checked={papel === 'advisor'}
              onChange={() => setPapel('advisor')}
            />
            Advisor
          </label>
        </div>
      </fieldset>

      {papel === 'owner' ? (
        <label className="flex flex-col gap-1.5 text-sm">
          Organização
          <select name="orgId" required className={inputClasse}>
            <option value="">Selecione…</option>
            {organizacoes.map((org) => (
              <option key={org.id} value={org.id}>
                {org.nome}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {estado.erro ? (
        <p role="alert" className="text-sm text-red-700">
          {estado.erro}
        </p>
      ) : null}
      {estado.ok ? (
        <p role="status" className="break-all text-sm text-emerald-700">
          {estado.ok}
        </p>
      ) : null}

      <button type="submit" disabled={pendente} className={botaoClasse}>
        {pendente ? 'Convidando…' : 'Convidar'}
      </button>
    </form>
  );
}

type EstadoConvite = 'pendente' | 'em_uso' | 'aceito' | 'revogado' | 'expirado';

function estadoDoConvite(c: Convite): EstadoConvite {
  if (c.aceitoEm) return 'aceito';
  if (c.revogadoEm) return 'revogado';
  if (new Date(c.expiraEm).getTime() < Date.now()) return 'expirado';
  // Reivindicado e não aceito: alguém abriu o link e está preenchendo o
  // formulário agora — ou uma tentativa falhou e travou o convite (ver o ramo
  // "COMPENSAÇÃO INCOMPLETA" em src/modules/auth/invitations.ts). Sem este
  // estado, um convite travado para sempre aparecia aqui como "Pendente",
  // idêntico a um que ainda funciona: o log gritava e a única tela que alguém
  // olha não dizia nada. Continua revogável de propósito.
  if (c.reivindicadoEm) return 'em_uso';
  return 'pendente';
}

function rotuloPapel(papel: Convite['papelDestino']): string {
  return papel === 'owner' ? 'Empresário' : 'Advisor';
}

function rotuloEstado(estado: EstadoConvite): string {
  switch (estado) {
    case 'em_uso':
      return 'Em uso agora';
    case 'aceito':
      return 'Aceito';
    case 'revogado':
      return 'Revogado';
    case 'expirado':
      return 'Expirado';
    default:
      return '';
  }
}

export function ListaConvites({ convites }: { convites: Convite[] }) {
  // 'em_uso' fica com os pendentes, e não com os resolvidos, porque ainda pode
  // (e às vezes precisa) ser revogado: a revogação vence um aceite em voo, e é
  // o único jeito de destravar um convite que ficou preso.
  const aberto = (c: Convite) => ['pendente', 'em_uso'].includes(estadoDoConvite(c));
  const pendentes = convites.filter(aberto);
  const resolvidos = convites.filter((c) => !aberto(c));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium text-neutral-700">Pendentes</h3>
        {pendentes.length === 0 ? (
          <p className="text-sm text-neutral-500">Nenhum convite pendente.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pendentes.map((c) => (
              <LinhaConvitePendente key={c.id} convite={c} />
            ))}
          </ul>
        )}
      </div>

      {/* Convites aceitos ou revogados nunca somem da tela sem explicação —
          ficam aqui, visualmente apagados, com o estado escrito por extenso. */}
      {resolvidos.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-neutral-700">
            Aceitos, revogados e expirados
          </h3>
          <ul className="flex flex-col gap-2">
            {resolvidos.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-4 rounded-md border border-neutral-200 px-3 py-2 text-sm text-neutral-500"
              >
                <span>
                  {c.email} · {rotuloPapel(c.papelDestino)}
                  {c.orgNome ? ` · ${c.orgNome}` : ''}
                </span>
                <span className="italic">{rotuloEstado(estadoDoConvite(c))}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function LinhaConvitePendente({ convite }: { convite: Convite }) {
  const [estado, acao, pendente] = useActionState(revogarConviteAction, ESTADO_INICIAL);

  return (
    <li className="flex flex-col gap-1 rounded-md border border-neutral-200 px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-4">
        <span>
          {convite.email} · {rotuloPapel(convite.papelDestino)}
          {convite.orgNome ? ` · ${convite.orgNome}` : ''}
        </span>
        <form action={acao}>
          <input type="hidden" name="conviteId" value={convite.id} />
          <button
            type="submit"
            disabled={pendente}
            className="text-red-700 underline disabled:opacity-60"
          >
            {pendente ? 'Revogando…' : 'Revogar'}
          </button>
        </form>
      </div>
      <span className="text-xs text-neutral-500">
        Prazo: {new Date(convite.expiraEm).toLocaleDateString('pt-BR')}
      </span>
      {estado.erro ? (
        <p role="alert" className="text-xs text-red-700">
          {estado.erro}
        </p>
      ) : null}
    </li>
  );
}
