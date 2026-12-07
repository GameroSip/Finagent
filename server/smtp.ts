// Cliente SMTP mínimo para mandar los códigos desde una cuenta de Gmail (smtp.gmail.com:465, TLS directo, AUTH PLAIN con una
// "contraseña de aplicación"). En Cloudflare Workers usa los sockets TCP (`cloudflare:sockets`); en las pruebas se le pasa un socket falso.
// Sin dependencias. Gmail personal: hasta 500 destinatarios por día.
import type { Mail, Mailer } from './accounts';

export interface Duplex { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close?(): Promise<void> | void }
export type Connect = (host: string, port: number) => Promise<Duplex> | Duplex;

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (s: string) => { const b = enc.encode(s); let out = ''; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(out); };
/** Base64 en líneas de 76 caracteres (RFC 2045). */
const b64lines = (s: string) => b64(s).replace(/.{1,76}/g, '$&\r\n');
/** Encabezado con caracteres no ASCII (RFC 2047). */
export const encWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const clean = (s: string) => s.replace(/[\r\n]/g, ' ');   // nada de saltos de línea en encabezados (evita inyección de encabezados)

/** Arma el mensaje MIME (texto + HTML) listo para el comando DATA, con las líneas que empiezan con "." duplicadas. */
export function buildMessage(from: { name: string; email: string }, m: Mail, now = new Date(), id = crypto.randomUUID()): string {
  const boundary = `fa-${id.replace(/-/g, '')}`, domain = from.email.split('@')[1] ?? 'finagent';
  const head = [
    `From: ${encWord(clean(from.name))} <${clean(from.email)}>`, `To: <${clean(m.to)}>`, `Subject: ${encWord(clean(m.subject))}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${id}@${domain}>`, 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join('\r\n');
  const part = (type: string, body: string) => `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64lines(body)}`;
  const msg = `${head}\r\n\r\n${part('text/plain', m.text)}${part('text/html', m.html)}--${boundary}--\r\n`;
  return msg.replace(/^\./gm, '..');
}

/** Lee respuestas SMTP completas (las de varias líneas terminan con "250 " sin guion). */
function replies(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let buf = '';
  return async (timeoutMs = 15_000): Promise<{ code: number; text: string }> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) {
          const text = lines.slice(0, i + 1).join('\n'); buf = lines.slice(i + 1).join('\r\n');
          return { code: Number(lines[i].slice(0, 3)), text };
        }
      }
      if (Date.now() > deadline) throw new Error('smtp: sin respuesta');
      const r = await Promise.race([reader.read(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('smtp: tiempo agotado')), Math.max(1, deadline - Date.now())))]);
      if (r.done) throw new Error('smtp: conexión cerrada');
      buf += dec.decode(r.value, { stream: true });
    }
  };
}

export interface SmtpOpts { host: string; port: number; user: string; pass: string; fromName: string; connect: Connect; ehlo?: string }
/** Manda un correo. Devuelve true si el servidor lo aceptó (250 después del DATA). */
export async function smtpSend(o: SmtpOpts, m: Mail): Promise<boolean> {
  const sock = await o.connect(o.host, o.port);
  const reader = sock.readable.getReader(), writer = sock.writable.getWriter(), next = replies(reader);
  const send = (line: string) => writer.write(enc.encode(`${line}\r\n`));
  const expect = async (ok: number[], what: string) => { const r = await next(); if (!ok.includes(r.code)) throw new Error(`smtp ${what}: ${r.code} ${r.text.slice(0, 120)}`); return r; };
  try {
    await expect([220], 'saludo');
    await send(`EHLO ${o.ehlo ?? 'finagent'}`); await expect([250], 'EHLO');
    await send(`AUTH PLAIN ${b64(`\u0000${o.user}\u0000${o.pass}`)}`); await expect([235], 'AUTH');
    await send(`MAIL FROM:<${clean(o.user)}>`); await expect([250], 'MAIL FROM');
    await send(`RCPT TO:<${clean(m.to)}>`); await expect([250, 251], 'RCPT TO');
    await send('DATA'); await expect([354], 'DATA');
    await writer.write(enc.encode(`${buildMessage({ name: o.fromName, email: o.user }, m)}\r\n.\r\n`)); await expect([250], 'envío');
    await send('QUIT').catch(() => {});
    return true;
  } finally {
    try { reader.releaseLock(); writer.releaseLock(); await sock.close?.(); } catch { /* ya cerrado */ }
  }
}

/** Mailer de Gmail: usuario = la dirección de Gmail, contraseña = la contraseña de aplicación de 16 letras (con o sin espacios). */
export function gmailMailer(user: string, appPassword: string, connect: Connect, fromName = 'FinAgent'): Mailer {
  return {
    async send(m) {
      try { return await smtpSend({ host: 'smtp.gmail.com', port: 465, user, pass: appPassword.replace(/\s+/g, ''), fromName, connect }, m); }
      catch (e) { console.log('correo:', (e as Error).message); return false; }
    },
  };
}
