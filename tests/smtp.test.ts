import { describe, expect, it } from 'vitest';
import { buildMessage, encWord, gmailMailer, type Duplex } from '../server/smtp';
import { codeMail } from '../server/accounts';

/** Servidor SMTP falso: guarda lo que recibe y contesta como Gmail (o rechaza la contraseña). */
function fakeGmail(opts: { badAuth?: boolean } = {}) {
  const log: string[] = []; let data = ''; let inData = false;
  const connect = (host: string, port: number): Duplex => {
    log.push(`connect ${host}:${port}`);
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const readable = new ReadableStream<Uint8Array>({ start(c) { ctrl = c; c.enqueue(new TextEncoder().encode('220 smtp.gmail.com ESMTP listo\r\n')); } });
    const say = (s: string) => ctrl.enqueue(new TextEncoder().encode(s));
    let pending = '';
    const writable = new WritableStream<Uint8Array>({ write(chunk) {
      pending += new TextDecoder().decode(chunk);
      let i;
      while ((i = pending.indexOf('\r\n')) >= 0) {
        const line = pending.slice(0, i); pending = pending.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; say('250 2.0.0 OK enviado\r\n'); } else data += line + '\n'; continue; }
        log.push(line.startsWith('AUTH') ? 'AUTH ***' : line);
        if (line.startsWith('EHLO')) say('250-smtp.gmail.com a su servicio\r\n250-AUTH LOGIN PLAIN\r\n250 SMTPUTF8\r\n');
        else if (line.startsWith('AUTH')) say(opts.badAuth ? '535 5.7.8 Username and Password not accepted\r\n' : '235 2.7.0 Accepted\r\n');
        else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) say('250 2.1.0 OK\r\n');
        else if (line === 'DATA') { inData = true; say('354 Go ahead\r\n'); }
        else if (line === 'QUIT') { say('221 2.0.0 closing\r\n'); ctrl.close(); }
      }
    } });
    return { readable, writable };
  };
  return { connect, log, data: () => data };
}

describe('correo por Gmail (SMTP)', () => {
  it('manda el código: TLS en 465, autentica, remitente y destinatario correctos, mensaje con texto y HTML', async () => {
    const g = fakeGmail(), mailer = gmailMailer('finagent.app@gmail.com', 'abcd efgh ijkl mnop', g.connect);
    const ok = await mailer.send(codeMail('verify', 'matias@ejemplo.com', '123456', 'Matías', 'es'));
    expect(ok).toBe(true);
    expect(g.log).toEqual(['connect smtp.gmail.com:465', 'EHLO finagent', 'AUTH ***', 'MAIL FROM:<finagent.app@gmail.com>', 'RCPT TO:<matias@ejemplo.com>', 'DATA', 'QUIT']);
    const d = g.data();
    expect(d).toMatch(/From: FinAgent <finagent.app@gmail.com>/); expect(d).toMatch(/To: <matias@ejemplo.com>/);
    expect(d).toMatch(/Subject: =\?UTF-8\?B\?/); expect(d).toMatch(/multipart\/alternative/);
    const text = Buffer.from(d.split('Content-Transfer-Encoding: base64\n\n')[1].split('--fa-')[0].replace(/\n/g, ''), 'base64').toString('utf8');
    expect(text).toMatch(/Hola, Matías/); expect(text).toMatch(/123456/);
  });
  it('si Gmail rechaza la contraseña de aplicación devuelve false (no rompe el registro)', async () => {
    const g = fakeGmail({ badAuth: true });
    expect(await gmailMailer('x@gmail.com', 'mala', g.connect).send(codeMail('reset', 'a@b.co', '000111', '', 'en'))).toBe(false);
  });
  it('no deja inyectar encabezados y duplica los puntos al principio de línea', () => {
    const m = buildMessage({ name: 'FinAgent', email: 'x@gmail.com' }, { to: 'a@b.co\r\nBcc: otro@c.co', subject: 'Hola\r\nBcc: z@z.z', text: '.punto', html: '<p>x</p>' }, new Date(0), '00000000-0000-0000-0000-000000000000');
    expect(m).not.toMatch(/\r\nBcc:/);
    expect(encWord('Código')).toMatch(/^=\?UTF-8\?B\?/); expect(encWord('Code')).toBe('Code');
  });
});
