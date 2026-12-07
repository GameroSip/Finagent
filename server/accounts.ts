// Cuentas con correo y contraseña, perfil (usuario, nombre, país) y códigos por correo (verificación y recuperación) con Resend.
// Todo corre con WebCrypto: igual en Cloudflare Workers y en Node. Sin dependencias.
import { cleanName, isCountry, isEmail, normEmail, normUsername, passwordIssue, usernameIssue } from '../src/countries';
import type { AccountRow, SqlStore, UserRow } from './store';

const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// ------------------------------------------------------------------ contraseñas
/** Rondas de PBKDF2. Cloudflare gratis da 10 ms de procesador por pedido: con la "pimienta" secreta, 50.000 rondas es un buen equilibrio.
 *  Con un plan pago se puede subir con PBKDF2_ITER: las contraseñas viejas se actualizan solas al iniciar sesión. */
export const DEFAULT_ITER = 50_000;
async function hmacBytes(secret: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
async function derive(password: string, salt: Uint8Array, iter: number, pepper: string): Promise<Uint8Array> {
  const peppered = await hmacBytes(pepper, password);   // la pimienta vive solo en el servidor: si se filtrara la base, los hashes no sirven sin ella
  const key = await crypto.subtle.importKey('raw', peppered as BufferSource, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256));
}
export async function hashPassword(password: string, pepper: string, iter = DEFAULT_ITER): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iter}$${b64(salt)}$${b64(await derive(password, salt, iter, pepper))}`;
}
export async function verifyPassword(password: string, stored: string, pepper: string): Promise<boolean> {
  const [alg, it, salt, hash] = stored.split('$');
  const iter = Number(it);
  if (alg !== 'pbkdf2' || !Number.isInteger(iter) || iter < 1000 || iter > 1_000_000 || !salt || !hash) return false;
  const got = b64(await derive(password, unb64(salt), iter, pepper));
  let diff = got.length ^ hash.length;
  for (let i = 0; i < Math.max(got.length, hash.length); i++) diff |= (got.charCodeAt(i) || 0) ^ (hash.charCodeAt(i) || 0);
  return diff === 0;
}
export const needsRehash = (stored: string, iter: number) => Number(stored.split('$')[1]) < iter;

// ------------------------------------------------------------------ códigos por correo (6 dígitos, 15 minutos, 5 intentos)
export const CODE_TTL_MS = 15 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const newMailCode = (): string => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
export const codeHash = async (code: string, secret: string, userId: string, kind: string) => b64(await hmacBytes(secret, `${kind}:${userId}:${code}`));

// ------------------------------------------------------------------ código de recuperación (para entrar sin correo)
/** 16 caracteres sin letras que se confundan (≈ 80 bits), en grupos de 4: "7KQ2-M9X3-…". Se muestra una sola vez. */
const RC_ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newRecoveryCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(16));
  return [...r].map((b) => RC_ALPHA[b % RC_ALPHA.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
export const normRecovery = (c: unknown) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
export const recoveryHash = async (code: string, pepper: string) => b64(await hmacBytes(pepper, `recovery:${normRecovery(code)}`));

// ------------------------------------------------------------------ correo
export interface Mail { to: string; subject: string; text: string; html: string }
export interface Mailer { send(m: Mail): Promise<boolean> }
/** Resend (https://resend.com). Sin un dominio propio verificado, Resend solo entrega a la dirección de la cuenta de Resend. */
export function resendMailer(apiKey: string, from: string, f: typeof fetch = fetch): Mailer {
  return {
    async send(m) {
      try {
        const r = await f('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }) });
        return r.ok;
      } catch { return false; }
    },
  };
}

type L = 'es' | 'en' | 'pt';
const MAIL: Record<L, { verify: [string, string]; reset: [string, string]; hello: (n: string) => string; foot: string; ignore: string }> = {
  es: { verify: ['Tu código para verificar tu correo en FinAgent: {c}', 'Usá este código para confirmar tu correo:'], reset: ['Tu código para recuperar tu cuenta de FinAgent: {c}', 'Usá este código para crear una contraseña nueva:'],
    hello: (n) => (n ? `Hola, ${n}:` : 'Hola:'), foot: 'Vence en 15 minutos.', ignore: 'Si no fuiste vos, ignorá este correo: tu cuenta sigue segura.' },
  en: { verify: ['Your FinAgent email verification code: {c}', 'Use this code to confirm your email:'], reset: ['Your FinAgent account recovery code: {c}', 'Use this code to set a new password:'],
    hello: (n) => (n ? `Hi ${n},` : 'Hi,'), foot: 'It expires in 15 minutes.', ignore: "If this wasn't you, ignore this email: your account is still safe." },
  pt: { verify: ['Seu código para verificar seu e-mail no FinAgent: {c}', 'Use este código para confirmar seu e-mail:'], reset: ['Seu código para recuperar sua conta do FinAgent: {c}', 'Use este código para criar uma nova senha:'],
    hello: (n) => (n ? `Olá, ${n}:` : 'Olá:'), foot: 'Expira em 15 minutos.', ignore: 'Se não foi você, ignore este e-mail: sua conta continua segura.' },
};
const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function codeMail(kind: 'verify' | 'reset', to: string, code: string, name: string, lang: string): Mail {
  const T = MAIL[(['es', 'en', 'pt'].includes(lang) ? lang : 'es') as L], [subject, lead] = T[kind];
  const text = `${T.hello(name)}\n\n${lead}\n\n${code}\n\n${T.foot}\n${T.ignore}\n\n— FinAgent`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:460px;margin:0 auto;padding:28px 22px;color:#1d1d1f">
<div style="font-weight:800;font-size:18px;letter-spacing:-.01em;color:#9C7524">FinAgent</div>
<p style="margin:22px 0 6px">${escHtml(T.hello(name))}</p><p style="margin:0 0 18px">${escHtml(lead)}</p>
<div style="font-size:34px;font-weight:800;letter-spacing:.32em;font-family:ui-monospace,Menlo,monospace;padding:16px 0;text-align:center;background:#F7F1E3;border-radius:14px">${code}</div>
<p style="color:#6e6e73;font-size:13px;margin:18px 0 4px">${escHtml(T.foot)}</p><p style="color:#6e6e73;font-size:13px;margin:0">${escHtml(T.ignore)}</p></div>`;
  return { to, subject: subject.replace('{c}', code), text, html };
}

// ------------------------------------------------------------------ perfil que ve la app
export interface Profile { username: string | null; name: string | null; country: string | null; email: string | null; emailVerified: boolean; hasPassword: boolean; hasRecovery: boolean; google: boolean; complete: boolean }
export const profileOf = (a: AccountRow | null, u: UserRow): Profile => ({
  username: a?.username ?? null, name: a?.display_name ?? null, country: a?.country ?? null, email: a?.email ?? null, emailVerified: !!a?.email_verified,
  hasPassword: !!a?.pass_hash, hasRecovery: !!a?.recovery_hash, google: u.code.startsWith('google:') || !!a?.google_sub, complete: !!(a?.username && a?.display_name),
});

/** Valida los campos de perfil que vengan (los que no vienen no se tocan). Devuelve el primer error o los valores limpios. */
export async function cleanProfile(b: any, store: SqlStore, selfId: string | null): Promise<{ error: string } | { username?: string; display_name?: string; country?: string }> {
  const out: { username?: string; display_name?: string; country?: string } = {};
  if (b.username !== undefined) {
    const u = normUsername(b.username), issue = usernameIssue(u);
    if (issue) return { error: `username_${issue}` };
    const other = await store.accountByUsername(u);
    if (other && other.user_id !== selfId) return { error: 'username_taken' };
    out.username = u;
  }
  if (b.name !== undefined) { const n = cleanName(b.name); if (n.length < 2) return { error: 'name' }; out.display_name = n; }
  if (b.country !== undefined) { if (!isCountry(b.country)) return { error: 'country' }; out.country = b.country; }
  return out;
}
export const checkEmail = (e: unknown) => { const x = normEmail(e); return isEmail(x) ? x : null; };
export { passwordIssue };
