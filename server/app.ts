// Servidor de Fygen: cuentas automáticas (sin registro), planes con un modelo fijo y límites, y puente con Gemini.
// Es una función (Request → Response) sin dependencias de la plataforma: corre en Cloudflare Workers, en Node o en cualquier otro lado.
import { isTask } from '../src/tasks';
import { DEFAULT_PARAMS, allPlansEconomics } from '../src/economics';
import { estimateCostUSD } from '../src/pricing';
import { consume, localDates, PLAN_RANK, PLANS, planNote, refund, type Plan, type PlanId, type Ticket } from '../src/plans';
import { ADMIN_HTML } from './admin-page';
import { CODE_RE, newId, newInviteCode, signToken, timingSafeEqual, verifyToken } from './auth';
import { chainFor, type ModelRouter } from './gemini';
import { googleJwks, verifyGoogleIdToken, type JwksFetcher } from './google';
import { computeMetrics, METRIC_EVENT_NAMES, addDays } from './metrics';
import { cleanEvent, FEATURES, FEEDBACK_KINDS } from '../src/telemetry';
import type { AccountRow, SqlStore, UserRow } from './store';
import { newRecoveryCode, normRecovery, recoveryHash } from './accounts';
import { gmailMailer, type Connect } from './smtp';
import { checkEmail, cleanProfile, CODE_MAX_ATTEMPTS, CODE_TTL_MS, codeHash, codeMail, DEFAULT_ITER, hashPassword, needsRehash, newMailCode, passwordIssue, profileOf, resendMailer, verifyPassword, type Mailer } from './accounts';
import { normUsername, usernameIssue } from '../src/countries';

export interface Env {
  JWT_SECRET: string; ADMIN_TOKEN: string;
  DAILY_BUDGET_USD?: string;        // tope de gasto diario (USD): importa cuando la clave de Gemini es de pago
  KILL_SWITCH?: string;             // "1" = mantenimiento
  GEMINI_TIER?: string;             // "free" (por defecto) o "paid": define qué se le dice al usuario sobre sus datos y la capacidad
  GEMINI_RPM?: string;              // pedidos por minuto que el servidor se permite hacerle a Gemini (cuida el cupo gratuito)
  GLOBAL_DAILY_ANSWERS?: string;    // respuestas nuevas por día en total (cuida el cupo gratuito)
  NEW_ACCOUNTS_PER_IP_DAY?: string; // cuentas nuevas por dirección IP y día (por defecto 5; en una prueba pública conviene subirlo: las operadoras móviles comparten IP entre muchos clientes)
  MAX_NEW_USERS_PER_DAY?: string;   // cuentas automáticas nuevas por día en total
  GOOGLE_CLIENT_ID?: string;        // client ID(s) de Google (separados por coma): si está, se habilita el inicio de sesión con Google
  RESEND_API_KEY?: string;          // clave de Resend: si está (con MAIL_FROM), se mandan los códigos de verificación y de recuperación por correo
  MAIL_FROM?: string;               // remitente, p. ej. "Fygen <hola@tudominio.com>" (sin dominio propio verificado, Resend solo entrega a tu propia dirección)
  PASSWORD_PEPPER?: string;         // secreto extra para las contraseñas (si falta se usa JWT_SECRET); no se cambia una vez que hay cuentas
  PBKDF2_ITER?: string;             // rondas de PBKDF2 (por defecto 50.000; con Workers pago se puede subir)
  GMAIL_USER?: string;              // cuenta de Gmail que manda los códigos (gratis, hasta 500 por día). Tiene prioridad sobre Resend
  GMAIL_APP_PASSWORD?: string;      // contraseña de aplicación de esa cuenta (16 letras; requiere verificación en dos pasos)
}
export interface Deps { store: SqlStore; env: Env; router: ModelRouter; now?: () => Date; tz?: string; version?: string; jwks?: JwksFetcher; mailer?: Mailer | null; /** sockets TCP (Workers) para mandar por Gmail */ connect?: Connect }

const TOKEN_TTL_SEC = 90 * 24 * 3600;     // la sesión dura 90 días
const TURN_TTL_MS = 10 * 60_000;          // una respuesta tiene 10 minutos para completarse
const MAX_CALLS_PER_TURN = 12;
const MAX_BODY_BYTES = 120_000;
const MAX_MEDIA_BODY_BYTES = 3_400_000;   // una consulta con un archivo, una captura o un audio adjunto (el teléfono los reduce antes)
const MEDIA_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac']);
/** Las partes de un mensaje: texto, llamadas de herramientas o UN adjunto en línea de un tipo conocido. Nada de enlaces a archivos ajenos. */
export function partsOk(parts: any[]): boolean {
  let media = 0;
  for (const p of parts) {
    if (!p || typeof p !== 'object') return false;
    if (p.inlineData !== undefined) {
      const d = p.inlineData;
      if (!d || typeof d.data !== 'string' || !MEDIA_MIMES.has(String(d.mimeType)) || d.data.length > 1_400_000 || !/^[A-Za-z0-9+/=]+$/.test(d.data) || ++media > 3) return false;
    } else if (p.fileData !== undefined || p.file_data !== undefined || p.inline_data !== undefined) return false;
  }
  return true;
}
const MAX_MESSAGES = 60;
const GENERATE_PER_MINUTE = 20;           // ráfaga por usuario
const DEVICE_AUTH_PER_HOUR = 30;          // intentos de crear/recuperar cuenta por dirección y hora
const NEW_ACCOUNTS_PER_IP_DAY = 5;        // cuentas nuevas por dirección y día (contra quien crea cuentas en masa para cobrar más cupo gratis)
const PLAN_REDEEM_PER_HOUR = 10;
const EVENT_BATCH_MAX = 40;               // eventos por envío
const EVENT_BATCHES_PER_HOUR = 90;        // envíos por usuario y hora (un uso normal manda unos pocos)
const FEEDBACK_PER_DAY = 20;
const EVENT_MAX_AGE_MS = 7 * 86_400_000;  // un evento guardado sin conexión se acepta hasta una semana después
const DEVICE_RE = /^[A-Za-z0-9_-]{8,80}$/;

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-max-age': '86400' };
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra } });

class HttpError extends Error { constructor(public status: number, public body: unknown) { super(String((body as any)?.error ?? status)); } }

/** Segundos que faltan para la medianoche en la zona horaria dada. */
function secondsToMidnight(now: Date, tz: string): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return 86_400 - (g('hour') * 3600 + g('minute') * 60 + g('second'));
}

export function createApp(d: Deps): (req: Request) => Promise<Response> {
  const { store, env, router } = d;
  const now = () => (d.now ? d.now() : new Date());
  const tz = d.tz ?? 'America/Argentina/Cordoba';
  const tier = env.GEMINI_TIER === 'paid' ? 'paid' : 'free';
  const num = (v: string | undefined, dflt: number) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) ? n : dflt; };
  const stat = (name: string) => store.incr(`stat:${name}:${localDates(now(), tz).day}`, 1);

  async function readJson(req: Request, max = MAX_BODY_BYTES): Promise<any> {
    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > max) throw new HttpError(413, { error: 'too_large' });
    const text = await req.text();
    if (new TextEncoder().encode(text).length > max) throw new HttpError(413, { error: 'too_large' });
    try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, { error: 'bad_json' }); }
  }

  async function authUser(req: Request): Promise<{ user: UserRow; plan: Plan }> {
    const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '');
    const p = m ? await verifyToken(m[1], env.JWT_SECRET, Math.floor(now().getTime() / 1000)) : null;
    const user = p ? await store.getUser(p.sub) : null;
    if (!user || user.disabled) throw new HttpError(401, { error: 'session' });
    if (p!.ep !== undefined && (await store.getAccount(user.id))?.epoch !== p!.ep) throw new HttpError(401, { error: 'session' });   // contraseña cambiada: esta sesión ya no vale
    return { user, plan: PLANS[user.plan as PlanId] ?? PLANS.free };
  }

  async function remainingFor(user: UserRow, plan: Plan) {
    const dt = localDates(now(), tz);
    const day = await store.peek(`${user.id}:d:${dt.day}`), month = await store.peek(`${user.id}:m:${dt.month}`);
    return { day: Math.max(0, plan.dailyLimit - day), month: Math.max(0, plan.monthlyLimit - month) };
  }
  const planInfo = (p: Plan) => ({ id: p.id, label: p.label, modelLabel: p.modelLabel, dailyLimit: p.dailyLimit, monthlyLimit: p.monthlyLimit, available: p.available });
  const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
  const capacity = (scope: 'minute' | 'day' | 'signups', retryAfterSec: number) => json(503, { error: 'capacity', scope, retryAfterSec, tier }, { 'retry-after': String(retryAfterSec) });

  // ------------------------------------------------------------------ rutas
  /** Cuenta automática: el teléfono se presenta con su identificador y el servidor le da una sesión. Sin registro ni códigos. */
  async function deviceAuth(req: Request): Promise<Response> {
    const ip = clientIp(req), dt = localDates(now(), tz);
    if (await store.incr(`rl:device:${ip}:${Math.floor(now().getTime() / 3_600_000)}`, 1) > DEVICE_AUTH_PER_HOUR) return json(429, { error: 'rate', retryAfterSec: 3600 });
    const deviceId = String((await readJson(req)).deviceId ?? '');
    if (!DEVICE_RE.test(deviceId)) return json(400, { error: 'bad_request' });
    let user = await store.findUser('device', deviceId);
    if (!user) {
      if (await store.peek(`new:all:${dt.day}`) >= num(env.MAX_NEW_USERS_PER_DAY, 300)) return capacity('signups', secondsToMidnight(now(), tz));
      if (await store.peek(`new:ip:${ip}:${dt.day}`) >= num(env.NEW_ACCOUNTS_PER_IP_DAY, NEW_ACCOUNTS_PER_IP_DAY)) return json(429, { error: 'signups_ip', retryAfterSec: secondsToMidnight(now(), tz) });
      user = { id: newId(), code: 'device', device_id: deviceId, plan: 'free', created_at: now().toISOString(), disabled: 0, plan_code: null };
      await store.createUser(user);
      await store.incr(`new:all:${dt.day}`, 1); await store.incr(`new:ip:${ip}:${dt.day}`, 1);
    }
    if (user.disabled) return json(403, { error: 'disabled' });
    const iat = Math.floor(now().getTime() / 1000);
    return json(200, { token: await signToken({ sub: user.id, iat, exp: iat + TOKEN_TTL_SEC }, env.JWT_SECRET), plan: planInfo(PLANS[user.plan] ?? PLANS.free), tier, expiresAt: (iat + TOKEN_TTL_SEC) * 1000 });
  }

  /** Inicio de sesión con Google. Si la persona ya usaba la app como invitada, esa cuenta pasa a ser la de Google (conserva plan y uso). */
  async function googleAuth(req: Request): Promise<Response> {
    const audiences = (env.GOOGLE_CLIENT_ID ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!audiences.length) return json(501, { error: 'google_disabled' });
    const ip = clientIp(req), dt = localDates(now(), tz);
    if (await store.incr(`rl:google:${ip}:${Math.floor(now().getTime() / 3_600_000)}`, 1) > DEVICE_AUTH_PER_HOUR) return json(429, { error: 'rate', retryAfterSec: 3600 });
    const b = await readJson(req);
    const id = await verifyGoogleIdToken(String(b.idToken ?? ''), { audiences, nowSec: Math.floor(now().getTime() / 1000), jwks: d.jwks ?? googleJwks });
    if (!id) return json(401, { error: 'google_token' });
    const code = `google:${id.sub}`;
    let user = await store.findUser(code, '-'), linked = false;
    if (!user && id.email && id.emailVerified) {   // ya tenía cuenta con ese correo (verificado): entra a esa misma cuenta y queda vinculada a Google
      const acc = await store.accountByEmail(id.email);
      if (acc?.email_verified) user = await store.getUser(acc.user_id);
    }
    if (!user) {
      const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '');
      const p = m ? await verifyToken(m[1], env.JWT_SECRET, Math.floor(now().getTime() / 1000)) : null;
      const cur = p ? await store.getUser(p.sub) : null;
      if (cur && !cur.disabled && cur.code === 'device') { await store.convertUser(cur.id, code, '-'); user = { ...cur, code, device_id: '-' }; linked = true; }   // la cuenta de invitado pasa a Google
      else {
        if (await store.peek(`new:all:${dt.day}`) >= num(env.MAX_NEW_USERS_PER_DAY, 300)) return capacity('signups', secondsToMidnight(now(), tz));
        user = { id: newId(), code, device_id: '-', plan: 'free', created_at: now().toISOString(), disabled: 0, plan_code: null };
        await store.createUser(user); await store.incr(`new:all:${dt.day}`, 1);
      }
    }
    if (user.disabled) return json(403, { error: 'disabled' });
    // Solo se guarda el identificador de Google (como siempre). El correo del token se usa al vuelo para entrar a una cuenta existente
    // con ese correo verificado; el nombre vuelve a la app solo como sugerencia para completar el perfil (la persona decide si lo guarda).
    if (!(await store.getAccount(user.id))?.google_sub) await store.upsertAccount(user.id, { google_sub: id.sub }, now().toISOString());
    const account = await store.getAccount(user.id);
    return json(200, { ...(await sessionBody(user, account)), linked, profile: profileOf(account, user), suggest: { name: id.name ?? null } });
  }


  // ------------------------------------------------------------------ cuentas con correo y contraseña
  const pepper = () => env.PASSWORD_PEPPER || env.JWT_SECRET;
  /** Pimientas aceptadas al verificar: la actual y, si se agregó PASSWORD_PEPPER después, la anterior (JWT_SECRET). Lo verificado con la vieja se migra solo. */
  const peppers = () => [...new Set([pepper(), env.JWT_SECRET])];
  async function checkPassword(password: string, stored: string): Promise<{ ok: boolean; stale: boolean }> {
    for (const [i, p] of peppers().entries()) if (await verifyPassword(password, stored, p)) return { ok: true, stale: i > 0 };
    return { ok: false, stale: false };
  }
  async function checkRecovery(code: string, stored: string): Promise<boolean> {
    for (const p of peppers()) if (timingSafeEqual(await recoveryHash(code, p), stored)) return true;
    return false;
  }
  const iterations = () => Math.min(Math.max(num(env.PBKDF2_ITER, DEFAULT_ITER), 10_000), 600_000);
  const mailer: Mailer | null = d.mailer !== undefined ? d.mailer
    : env.GMAIL_USER && env.GMAIL_APP_PASSWORD && d.connect ? gmailMailer(env.GMAIL_USER, env.GMAIL_APP_PASSWORD, d.connect)
    : env.RESEND_API_KEY && env.MAIL_FROM ? resendMailer(env.RESEND_API_KEY, env.MAIL_FROM) : null;
  const hourKey = () => Math.floor(now().getTime() / 3_600_000);
  /** Límite por hora: true si todavía hay lugar. */
  const allow = async (key: string, max: number) => await store.incr(`rl:${key}:${hourKey()}`, 1) <= max;
  const tooMany = () => json(429, { error: 'rate', retryAfterSec: 3600 - Math.floor(now().getTime() / 1000) % 3600 });
  async function sessionBody(user: UserRow, account: AccountRow | null) {
    const iat = Math.floor(now().getTime() / 1000), ep = account?.pass_hash ? account.epoch : undefined;
    return { token: await signToken({ sub: user.id, iat, exp: iat + TOKEN_TTL_SEC, ...(ep !== undefined ? { ep } : {}) }, env.JWT_SECRET), plan: planInfo(PLANS[user.plan] ?? PLANS.free), tier, expiresAt: (iat + TOKEN_TTL_SEC) * 1000 };
  }
  async function sendCode(user: UserRow, account: AccountRow, kind: 'verify' | 'reset', lang: string): Promise<'sent' | 'off' | 'failed'> {
    if (!mailer || !account.email) return 'off';
    const code = newMailCode();
    await store.putCode({ user_id: user.id, kind, code_hash: await codeHash(code, env.JWT_SECRET, user.id, kind), email: account.email, expires_at: now().getTime() + CODE_TTL_MS });
    return (await mailer.send(codeMail(kind, account.email, code, account.display_name ?? '', lang))) ? 'sent' : 'failed';
  }
  /** Revisa un código de correo: ok, o el motivo (vencido, incorrecto con intentos que quedan, demasiados intentos). */
  async function checkCode(userId: string, kind: 'verify' | 'reset', code: string): Promise<{ ok: true } | { error: string; attemptsLeft?: number }> {
    const row = await store.getCode(userId, kind);
    if (!row) return { error: 'code_missing' };
    if (row.expires_at < now().getTime()) return { error: 'code_expired' };
    if (row.attempts >= CODE_MAX_ATTEMPTS) return { error: 'code_locked' };
    if (!/^\d{6}$/.test(code) || !timingSafeEqual(await codeHash(code, env.JWT_SECRET, userId, kind), row.code_hash)) {
      await store.bumpCode(userId, kind);
      return { error: 'code_invalid', attemptsLeft: Math.max(0, CODE_MAX_ATTEMPTS - row.attempts - 1) };
    }
    await store.dropCode(userId, kind);
    return { ok: true };
  }
  const langOf = (b: any) => (['es', 'en', 'pt'].includes(b?.lang) ? b.lang : 'es');

  /** Crear cuenta con correo y contraseña. Si la persona venía como invitada, esa cuenta se convierte (conserva plan y uso). */
  async function register(req: Request): Promise<Response> {
    const ip = clientIp(req), dt = localDates(now(), tz);
    if (!(await allow(`reg:${ip}`, 30))) return tooMany();   // las operadoras móviles comparten IP: el tope real de cuentas nuevas es NEW_ACCOUNTS_PER_IP_DAY
    const b = await readJson(req), email = checkEmail(b.email), password = String(b.password ?? '');
    if (!email) return json(400, { error: 'email' });
    const pw = passwordIssue(password); if (pw) return json(400, { error: `password_${pw}` });
    for (const k of ['username', 'name', 'country']) if (b[k] === undefined) return json(400, { error: k });
    const prof = await cleanProfile(b, store, null);
    if ('error' in prof) return json(prof.error === 'username_taken' ? 409 : 400, prof);
    if (await store.accountByEmail(email)) return json(409, { error: 'email_taken' });
    const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '');
    const p = m ? await verifyToken(m[1], env.JWT_SECRET, Math.floor(now().getTime() / 1000)) : null;
    const cur = p ? await store.getUser(p.sub) : null;
    let user: UserRow;
    if (cur && !cur.disabled && cur.code === 'device' && !(await store.getAccount(cur.id))) { await store.convertUser(cur.id, `email:${cur.id}`, '-'); user = { ...cur, code: `email:${cur.id}`, device_id: '-' }; }
    else {
      if (await store.peek(`new:all:${dt.day}`) >= num(env.MAX_NEW_USERS_PER_DAY, 300)) return capacity('signups', secondsToMidnight(now(), tz));
      if (await store.peek(`new:ip:${ip}:${dt.day}`) >= num(env.NEW_ACCOUNTS_PER_IP_DAY, NEW_ACCOUNTS_PER_IP_DAY)) return json(429, { error: 'signups_ip', retryAfterSec: secondsToMidnight(now(), tz) });
      const id = newId();
      user = { id, code: `email:${id}`, device_id: '-', plan: 'free', created_at: now().toISOString(), disabled: 0, plan_code: null };
      await store.createUser(user); await store.incr(`new:all:${dt.day}`, 1); await store.incr(`new:ip:${ip}:${dt.day}`, 1);
    }
    const recoveryCode = newRecoveryCode();
    await store.upsertAccount(user.id, { ...prof, email, email_verified: 0, pass_hash: await hashPassword(password, pepper(), iterations()), recovery_hash: await recoveryHash(recoveryCode, pepper()), epoch: 0 }, now().toISOString());
    const account = (await store.getAccount(user.id))!;
    const mail = await sendCode(user, account, 'verify', langOf(b));
    await stat('register');
    return json(200, { ...(await sessionBody(user, account)), profile: profileOf(account, user), mail, recoveryCode });
  }

  /** Iniciar sesión con correo o usuario y contraseña. El error es el mismo exista o no la cuenta. */
  async function login(req: Request): Promise<Response> {
    const ip = clientIp(req);
    if (!(await allow(`login:${ip}`, 30))) return tooMany();
    const b = await readJson(req), id = String(b.login ?? '').trim(), password = String(b.password ?? '');
    if (!id || !password || password.length > 256) return json(400, { error: 'bad_request' });
    const account = /^[^@]+@/.test(id) ? await store.accountByEmail(checkEmail(id) ?? '') : await store.accountByUsername(normUsername(id));
    if (account && (await store.peek(`rl:loginfail:${account.user_id}:${hourKey()}`)) >= 8) return json(429, { error: 'locked', retryAfterSec: 3600 - Math.floor(now().getTime() / 1000) % 3600 });
    const chk = account?.pass_hash ? await checkPassword(password, account.pass_hash) : (await hashPassword(password, pepper(), iterations()), { ok: false, stale: false });
    const ok = chk.ok;   // sin cuenta se hace la misma cuenta: no se distingue por el tiempo
    if (!ok || !account) { if (account) await store.incr(`rl:loginfail:${account.user_id}:${hourKey()}`, 1); return json(401, { error: 'credentials' }); }
    const user = await store.getUser(account.user_id);
    if (!user) return json(401, { error: 'credentials' });
    if (user.disabled) return json(403, { error: 'disabled' });
    if (chk.stale || needsRehash(account.pass_hash!, iterations())) await store.upsertAccount(user.id, { pass_hash: await hashPassword(password, pepper(), iterations()) }, now().toISOString());
    return json(200, { ...(await sessionBody(user, account)), profile: profileOf(account, user) });
  }

  /** Entrar sin correo: correo o usuario + código de recuperación + contraseña nueva. Da un código de recuperación nuevo (el viejo deja de servir). */
  async function recoverWithCode(req: Request): Promise<Response> {
    const ip = clientIp(req);
    if (!(await allow(`recover:${ip}`, 10))) return tooMany();
    const b = await readJson(req), id = String(b.login ?? '').trim(), password = String(b.password ?? '');
    const pw = passwordIssue(password); if (pw) return json(400, { error: `password_${pw}` });
    const account = /^[^@]+@/.test(id) ? await store.accountByEmail(checkEmail(id) ?? '') : await store.accountByUsername(normUsername(id));
    if (account && (await store.peek(`rl:loginfail:${account.user_id}:${hourKey()}`)) >= 8) return json(429, { error: 'locked', retryAfterSec: 3600 - Math.floor(now().getTime() / 1000) % 3600 });
    const given = normRecovery(b.recoveryCode);
    const ok = !!account?.recovery_hash && given.length === 16 && await checkRecovery(given, account.recovery_hash);
    if (!ok || !account) { if (account) await store.incr(`rl:loginfail:${account.user_id}:${hourKey()}`, 1); return json(401, { error: 'recovery' }); }
    const user = await store.getUser(account.user_id);
    if (!user) return json(401, { error: 'recovery' });
    if (user.disabled) return json(403, { error: 'disabled' });
    const recoveryCode = newRecoveryCode();
    await store.upsertAccount(user.id, { pass_hash: await hashPassword(password, pepper(), iterations()), recovery_hash: await recoveryHash(recoveryCode, pepper()), epoch: account.epoch + 1 }, now().toISOString());
    const fresh = (await store.getAccount(user.id))!;
    return json(200, { ...(await sessionBody(user, fresh)), profile: profileOf(fresh, user), recoveryCode });
  }
  /** Generar un código de recuperación nuevo (pide la contraseña). */
  async function newRecovery(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (!(await allow(`rcnew:${user.id}`, 5))) return tooMany();
    const account = await store.getAccount(user.id);
    if (!account?.pass_hash) return json(400, { error: 'no_password' });
    if (!(await checkPassword(String((await readJson(req)).password ?? ''), account.pass_hash)).ok) return json(401, { error: 'current' });
    const recoveryCode = newRecoveryCode();
    await store.upsertAccount(user.id, { recovery_hash: await recoveryHash(recoveryCode, pepper()) }, now().toISOString());
    return json(200, { recoveryCode, profile: profileOf(await store.getAccount(user.id), user) });
  }

  async function verifyEmail(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    const r = await checkCode(user.id, 'verify', String((await readJson(req)).code ?? '').trim());
    if ('error' in r) return json(r.error === 'code_invalid' ? 400 : r.error === 'code_locked' ? 429 : 410, r);
    await store.upsertAccount(user.id, { email_verified: 1 }, now().toISOString());
    return json(200, { profile: profileOf(await store.getAccount(user.id), user) });
  }
  async function resendVerify(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (!(await allow(`resend:${user.id}`, 3))) return tooMany();
    const account = await store.getAccount(user.id);
    if (!account?.email || account.email_verified) return json(400, { error: 'nothing_to_verify' });
    return json(200, { mail: await sendCode(user, account, 'verify', langOf(await readJson(req))) });
  }
  /** Olvidé mi contraseña: siempre responde lo mismo (no revela si el correo tiene cuenta). */
  async function forgot(req: Request): Promise<Response> {
    if (!mailer) return json(503, { error: 'mail_off' });
    const ip = clientIp(req), b = await readJson(req), email = checkEmail(b.email);
    if (!email) return json(400, { error: 'email' });
    if (!(await allow(`forgot:${ip}`, 10)) || !(await allow(`forgot:${email}`, 3))) return tooMany();
    const account = await store.accountByEmail(email), user = account ? await store.getUser(account.user_id) : null;
    if (account && user && !user.disabled) await sendCode(user, account, 'reset', langOf(b));
    return json(200, { ok: true });
  }
  async function reset(req: Request): Promise<Response> {
    const ip = clientIp(req);
    if (!(await allow(`reset:${ip}`, 20))) return tooMany();
    const b = await readJson(req), email = checkEmail(b.email), password = String(b.password ?? '');
    const pw = passwordIssue(password); if (pw) return json(400, { error: `password_${pw}` });
    const account = email ? await store.accountByEmail(email) : null, user = account ? await store.getUser(account.user_id) : null;
    if (!account || !user) return json(400, { error: 'code_invalid', attemptsLeft: CODE_MAX_ATTEMPTS - 1 });
    const r = await checkCode(user.id, 'reset', String(b.code ?? '').trim());
    if ('error' in r) return json(r.error === 'code_invalid' ? 400 : r.error === 'code_locked' ? 429 : 410, r);
    if (user.disabled) return json(403, { error: 'disabled' });
    await store.upsertAccount(user.id, { pass_hash: await hashPassword(password, pepper(), iterations()), email_verified: 1, epoch: account.epoch + 1 }, now().toISOString());
    const fresh = (await store.getAccount(user.id))!;
    return json(200, { ...(await sessionBody(user, fresh)), profile: profileOf(fresh, user) });
  }
  /** Cambiar la contraseña (o crear una, si la cuenta es de Google y tiene correo). Cierra las demás sesiones. */
  async function changePassword(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (!(await allow(`pwchange:${user.id}`, 10))) return tooMany();
    const b = await readJson(req), account = await store.getAccount(user.id), password = String(b.password ?? '');
    if (!account?.email) return json(400, { error: 'no_email' });
    if (account.pass_hash && !(await checkPassword(String(b.current ?? ''), account.pass_hash)).ok) return json(401, { error: 'current' });
    const pw = passwordIssue(password); if (pw) return json(400, { error: `password_${pw}` });
    await store.upsertAccount(user.id, { pass_hash: await hashPassword(password, pepper(), iterations()), epoch: account.epoch + 1 }, now().toISOString());
    const fresh = (await store.getAccount(user.id))!;
    return json(200, { ...(await sessionBody(user, fresh)), profile: profileOf(fresh, user) });
  }
  async function getProfile(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    return json(200, { profile: profileOf(await store.getAccount(user.id), user), mail: !!mailer });
  }
  async function putProfile(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (!(await allow(`profile:${user.id}`, 30))) return tooMany();
    const prof = await cleanProfile(await readJson(req), store, user.id);
    if ('error' in prof) return json(prof.error === 'username_taken' ? 409 : 400, prof);
    await store.upsertAccount(user.id, prof, now().toISOString());
    return json(200, { profile: profileOf(await store.getAccount(user.id), user) });
  }
  async function usernameAvailable(req: Request, url: URL): Promise<Response> {
    if (!(await allow(`uname:${clientIp(req)}`, 120))) return tooMany();
    const u = normUsername(url.searchParams.get('u')), issue = usernameIssue(u);
    if (issue) return json(200, { available: false, reason: issue });
    return json(200, { available: !(await store.accountByUsername(u)) });
  }

  async function me(req: Request): Promise<Response> {
    const { user, plan } = await authUser(req);
    return json(200, { plan: planInfo(plan), remaining: await remainingFor(user, plan), resetsOn: localDates(now(), tz).nextDay, tier, profile: profileOf(await store.getAccount(user.id), user) });
  }

  /** Catálogo público de planes: la app lo muestra tal cual (una sola fuente de verdad). */
  function plans(): Response {
    return json(200, { tier, plans: Object.values(PLANS).map((p) => ({ id: p.id, label: p.label, available: p.available, blurb: p.blurb, modelLabel: p.modelLabel, deepModelLabel: p.deepModelLabel ?? null,
      dailyLimit: p.dailyLimit, monthlyLimit: p.monthlyLimit, deepMonthlyLimit: p.deepMonthlyLimit, hasFallback: p.fallbacks.length > 0 })) });
  }

  /** Eliminar la cuenta y todos sus datos del servidor (lo exige Google Play y es un derecho de la persona). La sesión deja de valer en el acto. */
  async function deleteAccount(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    await store.deleteUser(user.id);
    return json(200, { ok: true });
  }

  /** Un código de acceso desbloquea un plan (para testers): no se usa para entrar. */
  async function planRedeem(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (await store.incr(`rl:plan:${user.id}:${Math.floor(now().getTime() / 3_600_000)}`, 1) > PLAN_REDEEM_PER_HOUR) return json(429, { error: 'rate', retryAfterSec: 3600 });
    const code = String((await readJson(req)).code ?? '').trim().toUpperCase();
    if (!CODE_RE.test(code)) return json(400, { error: 'bad_request' });
    const invite = await store.getInvite(code);
    if (!invite || invite.disabled) return json(404, { error: 'code' });          // mismo mensaje exista o no: no se pueden adivinar códigos
    const current = PLANS[user.plan] ?? PLANS.free, target = PLANS[invite.plan];
    if (user.plan_code === code || PLAN_RANK[invite.plan] <= PLAN_RANK[current.id]) return json(200, { plan: planInfo(current), unchanged: true }); // ya lo tiene (o tendría un plan menor): no se gasta el código
    if (await store.countRedemptions(code) >= invite.max_devices) return json(403, { error: 'used' });
    await store.setUserPlan(user.id, invite.plan, code);
    return json(200, { plan: planInfo(target), unchanged: false, remaining: await remainingFor({ ...user, plan: invite.plan }, target) });
  }

  /** "Avisame cuando esté": mide cuánta gente querría cada plan de pago. */
  async function interest(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    const b = await readJson(req);
    if (typeof b.feature === 'string') {                                                // voto por una función que todavía no existe (un voto por persona y función)
      if (!(FEATURES as readonly string[]).includes(b.feature)) return json(400, { error: 'feature' });
      return json(200, { ok: true, first: await store.addInterest(user.id, `feature:${b.feature}`, now().getTime()) });
    }
    const plan = String(b.plan ?? '');
    if (!PLANS[plan as PlanId] || PLANS[plan as PlanId].available) return json(400, { error: 'plan' });
    return json(200, { ok: true, first: await store.addInterest(user.id, plan, now().getTime()) });
  }

  // ------------------------------------------------------------------ estadísticas de uso de la beta (solo con el consentimiento de la persona)
  async function consent(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    const on = (await readJson(req)).analytics === true;
    await store.setConsent(user.id, on, now().getTime());
    return json(200, { ok: true, analytics: on });
  }
  /** Recibe eventos. Sin consentimiento guardado en el servidor, se descartan aunque la app los mande. Solo se guardan los que cumplen el vocabulario cerrado (src/telemetry.ts): nada de texto libre. */
  async function events(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (await store.incr(`rl:ev:${user.id}:${Math.floor(now().getTime() / 3_600_000)}`, 1) > EVENT_BATCHES_PER_HOUR) return json(429, { error: 'rate', retryAfterSec: 3600 });
    const body = await readJson(req), list: any[] = Array.isArray(body.events) ? body.events : [];
    return events2(user.id, list.slice(0, EVENT_BATCH_MAX), list.length);
  }
  async function events2(userId: string, list: any[], total: number): Promise<Response> {
    if (!(await store.hasConsent(userId))) return json(200, { accepted: 0, dropped: total, consent: false });
    const t0 = now().getTime(), rows: Array<{ ts: number; day: string; name: string; props: string | null }> = [];
    for (const e of list) {
      const props = cleanEvent(e?.n, e?.p);
      if (!props) continue;
      const t = Number(e?.t), ts = Number.isFinite(t) && t > t0 - EVENT_MAX_AGE_MS ? Math.min(t, t0) : t0;
      rows.push({ ts, day: localDates(new Date(ts), tz).day, name: e.n, props: Object.keys(props).length ? JSON.stringify(props) : null });
    }
    await store.addEvents(userId, rows);
    return json(200, { accepted: rows.length, dropped: total - rows.length, consent: true });
  }
  /** Comentarios que la persona decide enviar (idea, problema, algo que falta o puntaje de recomendación). Esto sí es texto libre, escrito a propósito. */
  async function feedback(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    if (await store.incr(`rl:fb:${user.id}:${localDates(now(), tz).day}`, 1) > FEEDBACK_PER_DAY) return json(429, { error: 'rate', retryAfterSec: 86400 });
    const b = await readJson(req), kind = String(b.kind ?? '');
    if (!(FEEDBACK_KINDS as readonly string[]).includes(kind)) return json(400, { error: 'kind' });
    const score = Number.isInteger(b.score) && b.score >= 0 && b.score <= 10 ? (b.score as number) : null;
    const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1000) : '';
    if (!text && score === null) return json(400, { error: 'empty' });
    if (kind === 'nps' && score === null) return json(400, { error: 'score' });
    const version = typeof b.version === 'string' && /^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(b.version) ? b.version : null;
    await store.addFeedback({ user_id: user.id, ts: now().getTime(), kind, score, text: text || null, version });
    return json(200, { ok: true });
  }
  async function adminMetrics(req: Request, url: URL): Promise<Response> {
    admin(req);
    const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 14), 1), 60), today = localDates(now(), tz).day;
    return json(200, computeMetrics(await store.metricsRaw(addDays(today, -(days + 14)), METRIC_EVENT_NAMES), today, days));
  }
  async function adminEventsCsv(req: Request, url: URL): Promise<Response> {
    admin(req);
    const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 30), 1), 90), rows = await store.eventsCsvRows(addDays(localDates(now(), tz).day, -days), 50_000);
    const q = (s: string | null) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const csv = 'usuario,fecha_hora,dia,evento,propiedades\n' + rows.map((r) => [r.user_id.slice(0, 8), new Date(r.ts).toISOString(), r.day, r.name, q(r.props)].join(',')).join('\n') + '\n';
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="finagent-eventos.csv"', 'cache-control': 'no-store', ...CORS } });
  }

  async function generate(req: Request): Promise<Response> {
    if (env.KILL_SWITCH === '1') return json(503, { error: 'maintenance' });
    const { user, plan } = await authUser(req);
    const b = await readJson(req, MAX_MEDIA_BODY_BYTES);
    const contents = b.contents;
    if (!Array.isArray(contents) || !contents.length || contents.length > MAX_MESSAGES || contents.some((c) => !c || (c.role !== 'user' && c.role !== 'model') || !Array.isArray(c.parts) || !partsOk(c.parts))) return json(400, { error: 'bad_request' });
    const task = isTask(b.task) ? b.task : undefined;
    const media = contents.flatMap((c) => c.parts.filter((p: any) => p.inlineData));
    if (media.length > (task ? 3 : 1) || media.reduce((n: number, p: any) => n + p.inlineData.data.length, 0) > 2_500_000) return json(400, { error: 'bad_request' });
    const hasMedia = contents.some((c) => c.parts.some((p: any) => p.inlineData));
    if (JSON.stringify(contents).length > MAX_BODY_BYTES && !hasMedia) return json(413, { error: 'too_large' });

    const t = now().getTime(), dt = localDates(now(), tz);
    if (await store.incr(`rl:gen:${user.id}:${Math.floor(t / 60_000)}`, 1) > GENERATE_PER_MINUTE) return json(429, { error: 'rate', retryAfterSec: 30 }); // ráfaga: no cuenta como consulta
    const dayStart = Date.UTC(now().getUTCFullYear(), now().getUTCMonth(), now().getUTCDate());
    if (await store.costSince(dayStart) >= num(env.DAILY_BUDGET_USD, 5)) return json(503, { error: 'budget' });   // corte de emergencia: tope de gasto diario

    // Cuidado del cupo de Gemini (clave gratuita): el servidor se limita ANTES de pedir, así no choca contra el límite de Google.
    const minute = Math.floor(t / 60_000), rpm = Math.max(1, num(env.GEMINI_RPM, 8));
    if (await store.incr(`rl:gemini:${minute}`, 1) > rpm) { await store.incr(`rl:gemini:${minute}`, -1); await stat('cap'); return capacity('minute', 60 - Math.floor((t % 60_000) / 1000)); }
    const answersKey = `cap:ans:${dt.day}`;
    const release = () => store.incr(`rl:gemini:${minute}`, -1); // si al final no se le pide nada a Gemini, el pedido no cuenta contra el límite por minuto
    if (!b.turn && await store.peek(answersKey) >= num(env.GLOBAL_DAILY_ANSWERS, 150)) { await release(); await stat('cap'); return capacity('day', secondsToMidnight(now(), tz)); }

    // Una respuesta de Fygen = varios pedidos al modelo (herramientas, corrección), pero cuenta como UNA consulta: se descuenta en el primero.
    let turnId: string | undefined, pinned: string | undefined, ticket: Ticket | undefined;
    let remaining: { day: number; month: number } | undefined;
    if (b.turn) {
      const turn = await store.getTurn(String(b.turn));
      if (!turn || turn.user_id !== user.id) { await release(); return json(400, { error: 'turn' }); }
      if (t - turn.created_at > TURN_TTL_MS || turn.refunded) { await release(); return json(400, { error: 'turn_expired' }); }
      if (turn.calls >= MAX_CALLS_PER_TURN) { await release(); return json(429, { error: 'turn_limit' }); }
      await store.bumpTurn(turn.id); turnId = turn.id; pinned = turn.model;
    } else {
      const c = await consume(store, user.id, plan, now(), tz, { deep: !!b.deep });
      if (!c.ok) { await release(); return json(429, { error: 'limit', reason: c.reason, resetsOn: c.resetsOn, plan: planInfo(plan) }); }
      ticket = c.ticket; remaining = c.remaining;
    }

    const r = await router.generate({ chain: chainFor(plan, !!b.deep), pinned, contents, withTools: task ? false : !!b.withTools, note: planNote(plan), thinking: b.deep ? (plan.deepThinking ?? plan.thinking) : plan.thinking, deep: !!b.deep, task });
    if (!r.ok) {
      if (ticket) await refund(store, ticket);                                                       // no se entregó nada: no se cobra la consulta
      if (r.error === 'capacity') { await stat('429'); return capacity(r.scope, r.retryAfterSec); }  // el cupo de Gemini se agotó: se explica, no es una falla
      return json(r.status, { error: r.error, retryAfterSec: r.retryAfterSec, tier }, r.retryAfterSec ? { 'retry-after': String(r.retryAfterSec) } : {});
    }
    const u = r.data?.usageMetadata ?? {};
    const tokens = { input: u.promptTokenCount ?? 0, output: u.candidatesTokenCount ?? 0, thoughts: u.thoughtsTokenCount ?? 0, cached: u.cachedContentTokenCount ?? 0 };
    await store.logCall({ user_id: user.id, ts: t, model: r.model, in_tokens: tokens.input, out_tokens: tokens.output, thoughts: tokens.thoughts, cached: tokens.cached, cost_usd: estimateCostUSD(r.model, tokens, now()) ?? 0 });
    if (!turnId) { turnId = newId(); await store.incr(answersKey, 1); await store.putTurn({ id: turnId, user_id: user.id, created_at: t, calls: 1, model: r.model, ticket: JSON.stringify(ticket), refunded: 0 }); }
    return json(200, { data: r.data, model: r.model, turn: turnId, remaining: remaining ?? await remainingFor(user, plan), plan: planInfo(plan), tier });
  }

  /** La respuesta no pudo completarse (después de haber descontado la consulta): se devuelve, una sola vez. */
  async function abandon(req: Request): Promise<Response> {
    const { user } = await authUser(req);
    const b = await readJson(req);
    const turn = b.turn ? await store.getTurn(String(b.turn)) : null;
    if (!turn || turn.user_id !== user.id) return json(400, { error: 'turn' });
    if (await store.markRefunded(turn.id)) await refund(store, JSON.parse(turn.ticket) as Ticket);
    return json(200, { ok: true });
  }

  function admin(req: Request): void {
    const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '');
    if (!env.ADMIN_TOKEN || !m || !timingSafeEqual(m[1], env.ADMIN_TOKEN)) throw new HttpError(401, { error: 'admin' });
  }

  async function adminInvites(req: Request): Promise<Response> {
    admin(req);
    const b = await readJson(req);
    const count = Math.min(Math.max(Number(b.count ?? 1), 1), 200);
    const plan = (b.plan ?? 'plus') as PlanId;
    if (!PLANS[plan]) return json(400, { error: 'plan' });
    const uses = Math.min(Math.max(Number(b.uses ?? b.maxDevices ?? 1), 1), 1000);       // cuántas personas pueden canjear cada código
    const codes: string[] = [];
    while (codes.length < count) { const code = newInviteCode(); if (await store.createInvite(code, plan, uses, b.note ? String(b.note).slice(0, 80) : null, now().toISOString())) codes.push(code); }
    return json(200, { codes, plan, uses });
  }

  async function adminUsage(req: Request, url: URL): Promise<Response> {
    admin(req);
    const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 7), 1), 90);
    const rep = await store.usageReport(now().getTime() - days * 86_400_000);
    const total = rep.byDay.reduce((a, r) => ({ calls: a.calls + r.calls, cost: a.cost + r.cost }), { calls: 0, cost: 0 });
    let gemini429 = 0, capacityRejects = 0;
    for (let i = 0; i < days; i++) {                                                     // cuántas veces el cupo de Gemini o el del servidor dijo "no"
      const day = localDates(new Date(now().getTime() - i * 86_400_000), tz).day;
      gemini429 += await store.peek(`stat:429:${day}`); capacityRejects += await store.peek(`stat:cap:${day}`);
    }
    return json(200, { days, tier, ...rep, usersByPlan: await store.usersByPlan(), interest: await store.interestCounts(), stats: { gemini429, capacityRejects },
      total: { ...total, answers: rep.answers, costPerAnswer: rep.answers ? total.cost / rep.answers : null } });
  }

  /** Calculadora de precios: costo de cada plan y precio que conviene, con los costos REALES medidos cuando hay muestra (si no, estimados con el precio oficial). */
  async function adminPricing(req: Request, url: URL): Promise<Response> {
    admin(req);
    const f = (name: string, dflt: number, lo: number, hi: number) => { const v = Number(url.searchParams.get(name)); return url.searchParams.get(name) !== null && Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : dflt; };
    const measured = await store.measuredCostPerAnswer(now().getTime() - f('days', 30, 1, 90) * 86_400_000);
    const params = { ...DEFAULT_PARAMS, measured, now: now(), daysActive: f('daysActive', DEFAULT_PARAMS.daysActive, 1, 30), utilization: f('utilization', DEFAULT_PARAMS.utilization, 0.01, 1),
      playFee: f('playFee', DEFAULT_PARAMS.playFee, 0, 0.5), taxRate: f('tax', DEFAULT_PARAMS.taxRate, 0, 0.6), targetMargin: f('margin', DEFAULT_PARAMS.targetMargin, 0.05, 0.95), fixedPerUserMonth: f('fixed', 0, 0, 20) };
    return json(200, { params: { ...params, now: undefined }, measuredModels: Object.keys(measured), plans: allPlansEconomics(params),
      note: 'Los costos por respuesta son estimados con el precio oficial y los tokens medidos con Gemini 3.5 Flash-Lite, salvo los modelos con costo medido por este servidor. No incluye tokens de razonamiento.' });
  }

  async function adminUsers(req: Request): Promise<Response> {
    admin(req);
    const b = await readJson(req);
    if (b.plan !== undefined && !PLANS[b.plan as PlanId]) return json(400, { error: 'plan' });
    const n = await store.updateUsers({ userId: b.userId, code: b.code }, { plan: b.plan, disabled: b.disabled });
    return json(200, { updated: n });
  }

  return async (req) => {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      const route = `${req.method} ${url.pathname.replace(/\/+$/, '') || '/'}`;
      switch (route) {
        case 'GET /admin': return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'", 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' } });
        case 'GET /health': return json(200, { ok: true, version: d.version ?? 'dev', tier, google: !!(env.GOOGLE_CLIENT_ID ?? '').trim(), mail: !!mailer, accounts: true });
        case 'GET /v1/plans': return plans();
        case 'POST /v1/auth/device': return await deviceAuth(req);
        case 'POST /v1/auth/google': return await googleAuth(req);
        case 'GET /v1/me': return await me(req);
        case 'POST /v1/auth/register': return await register(req);
        case 'POST /v1/auth/login': return await login(req);
        case 'POST /v1/auth/verify': return await verifyEmail(req);
        case 'POST /v1/auth/verify/resend': return await resendVerify(req);
        case 'POST /v1/auth/forgot': return await forgot(req);
        case 'POST /v1/auth/reset': return await reset(req);
        case 'POST /v1/auth/recover': return await recoverWithCode(req);
        case 'POST /v1/auth/recovery-code': return await newRecovery(req);
        case 'POST /v1/auth/password': return await changePassword(req);
        case 'GET /v1/auth/username': return await usernameAvailable(req, url);
        case 'GET /v1/profile': return await getProfile(req);
        case 'POST /v1/profile': return await putProfile(req);
        case 'POST /v1/plan/redeem': return await planRedeem(req);
        case 'POST /v1/interest': return await interest(req);
        case 'DELETE /v1/account': return await deleteAccount(req);
        case 'POST /v1/consent': return await consent(req);
        case 'POST /v1/events': return await events(req);
        case 'POST /v1/feedback': return await feedback(req);
        case 'POST /v1/generate': return await generate(req);
        case 'POST /v1/turn/abandon': return await abandon(req);
        case 'POST /v1/admin/invites': return await adminInvites(req);
        case 'GET /v1/admin/usage': return await adminUsage(req, url);
        case 'GET /v1/admin/metrics': return await adminMetrics(req, url);
        case 'GET /v1/admin/events.csv': return await adminEventsCsv(req, url);
        case 'GET /v1/admin/pricing': return await adminPricing(req, url);
        case 'POST /v1/admin/users': return await adminUsers(req);
        default: return json(404, { error: 'not_found' });
      }
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, e.body);
      return json(500, { error: 'internal' }); // sin detalles hacia afuera
    }
  };
}
