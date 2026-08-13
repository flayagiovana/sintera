import { Resend } from 'resend';
import { env } from '@/lib/env.server';

export type EmailInput = {
  para: string;
  assunto: string;
  html: string;
};

export async function enviarEmail(input: EmailInput): Promise<void> {
  if (env.EMAIL_DRIVER === 'console') {
    // Em desenvolvimento o e-mail vai para o terminal. Nunca em produção.
    //
    // ATENÇÃO (emenda): o corpo do convite contém o TOKEN, que é credencial —
    // quem o tem cria o acesso. Este ramo despeja isso no log de propósito,
    // porque em desenvolvimento é a única forma de abrir o link. É também a
    // razão de `EMAIL_DRIVER=console` jamais poder existir em produção: a
    // Tarefa 9 precisa garantir `EMAIL_DRIVER=resend` no ambiente publicado.
    // O token nunca vai para `audit_log` — lá gravamos só o id do convite.
    console.info(`[email] para=${input.para} assunto=${input.assunto}\n${input.html}`);
    return;
  }

  const resend = new Resend(env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: input.para,
    subject: input.assunto,
    html: input.html,
  });

  if (error) throw new Error(`Falha ao enviar e-mail: ${error.message}`);
}
