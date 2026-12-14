import nodemailer, { Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { env, isProduction } from '../config/env';
import { logger } from '../config/logger';
import { formatNaira } from '../utils/money';

let transporter: Transporter | null = null;
let resend: Resend | null = null;

function getResend(): Resend | null {
  if (!env.RESEND_API_KEY) return null;
  if (!resend) resend = new Resend(env.RESEND_API_KEY);
  return resend;
}

function getTransport(): Transporter | null {
  if (!env.EMAIL_HOST || !env.EMAIL_USER) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.EMAIL_HOST,
      port: env.EMAIL_PORT,
      secure: env.EMAIL_SECURE,
      auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASSWORD },
      pool: true,
      maxConnections: 3,
    });
  }
  return transporter;
}

interface MailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

async function sendMail(input: MailInput): Promise<boolean> {
  if (env.EMAIL_PROVIDER === 'resend') {
    const client = getResend();
    if (!client) {
      if (!isProduction) {
        logger.info({ to: input.to, subject: input.subject, preview: input.text.slice(0, 500) }, '[DEV EMAIL] not sent - Resend is not configured');
        return false;
      }
      logger.error({ to: input.to, subject: input.subject }, 'Resend is not configured; email not sent');
      return false;
    }

    try {
      const { data, error } = await client.emails.send({
        from: env.EMAIL_FROM,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
      if (error) {
        logger.error({ err: error, to: input.to, subject: input.subject }, 'Resend failed to send email');
        return false;
      }
      logger.info({ emailId: data?.id, to: input.to, subject: input.subject }, 'Email accepted by Resend');
      return true;
    } catch (error) {
      // Email must never break a financial workflow.
      logger.error({ err: error, to: input.to, subject: input.subject }, 'Failed to send email with Resend');
      return false;
    }
  }

  const transport = getTransport();
  if (!transport) {
    if (!isProduction) {
      logger.info({ to: input.to, subject: input.subject, preview: input.text.slice(0, 500) }, '[DEV EMAIL] not sent — SMTP not configured');
      return false;
    }
    logger.error({ to: input.to, subject: input.subject }, 'SMTP is not configured; email not sent');
    return false;
  }
  try {
    await transport.sendMail({ from: env.EMAIL_FROM, ...input });
    return true;
  } catch (error) {
    // Email must never break a financial workflow.
    logger.error({ err: error, to: input.to, subject: input.subject }, 'Failed to send email');
    return false;
  }
}

function layout(title: string, body: string): string {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">
    <div style="font-weight:800;font-size:20px;color:#0f766e;margin-bottom:24px">SubPlug</div>
    <h1 style="font-size:20px">${title}</h1>
    ${body}
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
    <p style="font-size:12px;color:#64748b">This is an automated message. Never share your password or one-time codes. If you did not request this email, contact support.</p>
  </div>`;
}

export async function sendVerificationEmail(to: string, fullName: string, verificationUrl: string) {
  await sendMail({
    to,
    subject: 'Verify your SubPlug email',
    text: `Hi ${fullName}, verify your email: ${verificationUrl} (expires in 24 hours).`,
    html: layout('Verify your email', `<p>Hi ${fullName},</p><p>Confirm your email address to activate purchases.</p>
      <p><a href="${verificationUrl}" style="background:#0f766e;color:white;padding:12px 18px;border-radius:8px;text-decoration:none;display:inline-block">Verify email</a></p>
      <p style="font-size:12px;color:#64748b">This link expires in 24 hours. If you did not create an account, ignore this email.</p>`),
  });
}

export async function sendPasswordResetEmail(to: string, fullName: string, resetUrl: string, validFor = 'one hour') {
  return sendMail({
    to,
    subject: 'Reset your SubPlug password',
    text: `Hi ${fullName}, reset your password: ${resetUrl} (expires in ${validFor}). If this wasn't you, ignore this email.`,
    html: layout('Reset your password', `<p>Hi ${fullName},</p><p>Use the button below to choose a new password. The link expires in ${validFor}.</p>
      <p><a href="${resetUrl}" style="background:#0f766e;color:white;padding:12px 18px;border-radius:8px;text-decoration:none;display:inline-block">Reset password</a></p>`),
  });
}

export async function sendFundingReceipt(to: string, reference: string, amountMinor: number) {
  await sendMail({
    to,
    subject: `Wallet funding received — ${reference}`,
    text: `Your wallet was credited with ${formatNaira(amountMinor)}. Reference: ${reference}.`,
    html: layout('Wallet funded', `<p>Your wallet has been credited with <strong>${formatNaira(amountMinor)}</strong>.</p><p>Reference: ${reference}</p>`),
  });
}

export async function sendPurchaseStatus(to: string, reference: string, status: string, description: string) {
  await sendMail({
    to,
    subject: `Transaction ${status.toLowerCase()} — ${reference}`,
    text: `${description} Reference: ${reference}. View details in your dashboard.`,
    html: layout(`Transaction ${status.toLowerCase()}`, `<p>${description}</p><p>Reference: <strong>${reference}</strong></p><p>You can view the full receipt in your dashboard.</p>`),
  });
}

export async function sendSecurityAlert(to: string, message: string) {
  await sendMail({
    to,
    subject: 'Security alert for your SubPlug account',
    text: message,
    html: layout('Security alert', `<p>${message}</p><p>If this was not you, reset your password immediately and contact support.</p>`),
  });
}

export async function sendContactMessage(input: {
  fullName: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
}) {
  await sendMail({
    to: env.EMAIL_FROM.match(/<(.+)>/)?.[1] ?? 'support@example.com',
    subject: `[Website contact] ${input.subject}`,
    text: `From: ${input.fullName} <${input.email}>${input.phone ? ` / ${input.phone}` : ''}\n\n${input.message}`,
    html: layout('Website contact', `<p><strong>${input.fullName}</strong> &lt;${input.email}&gt;${input.phone ? ` · ${input.phone}` : ''}</p><p>${input.message.replace(/\n/g, '<br/>')}</p>`),
  });
}

export async function sendSupportReply(to: string, ticketReference: string, body: string) {
  await sendMail({
    to,
    subject: `Support ticket ${ticketReference} updated`,
    text: body,
    html: layout('Support ticket updated', `<p>${body}</p><p>Ticket: <strong>${ticketReference}</strong></p>`),
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A broadcast written by an administrator. All content is escaped. */
export async function sendAnnouncementEmail(input: {
  to: string;
  fullName: string;
  title: string;
  body: string;
  linkUrl?: string | null;
  linkLabel?: string | null;
}) {
  const firstName = input.fullName.split(' ')[0] || 'there';
  const paragraphs = escapeHtml(input.body)
    .split(/\n{2,}/)
    .map((p) => `<p style="line-height:1.6">${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  const button = input.linkUrl
    ? `<p style="margin-top:20px"><a href="${escapeHtml(input.linkUrl)}" style="background:#0f766e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(input.linkLabel || 'Learn more')}</a></p>`
    : '';
  await sendMail({
    to: input.to,
    subject: input.title,
    text: `Hi ${firstName},\n\n${input.body}${input.linkUrl ? `\n\n${input.linkLabel || 'Learn more'}: ${input.linkUrl}` : ''}`,
    html: layout(escapeHtml(input.title), `<p>Hi ${escapeHtml(firstName)},</p>${paragraphs}${button}`),
  });
}
