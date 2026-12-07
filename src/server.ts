// Cliente del servidor de FinAgent: cuenta automática (sin registro), plan y límites, y transporte de las consultas al modelo.
// Si la app se compila con VITE_API_BASE, funciona SIN que el usuario cargue ninguna clave de Gemini ni ningún código.
import { http } from './http';
import { getLang, t } from './i18n';
import type { GenerateArgs, GenerateResult, Transport } from './transport';
import { getAccountProfile, setAccountProfile, type AccountProfile } from './persona';
export type { AccountProfile } from './persona';

let apiBase: string = String((import.meta as any).env?.VITE_API_BASE ?? '').replace(/\/+$/, '');
export const getApiBase = (): string => apiBase;
export const setApiBase = (b: string): void => { apiBase = b.replace(/\/+$/, ''); }; // para pruebas
export const isServerMode = (): boolean => !!apiBase;

// ------------------------------------------------------------------ almacenamiento (localStorage; en memoria si no hay)
const mem = new Map<string, string>();
const store = {
  get(k: string): string | null { try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
  set(k: string, v: string): void { mem.set(k, v); try { globalThis.localStorage?.setItem(k, v); } catch { /* sin almacenamiento */ } },
  remove(k: string): void { mem.delete(k); try { globalThis.localStorage?.removeItem(k); } catch { /* */ } },
};
const SESSION_KEY = 'finagent.session.v1';
const INTEREST_KEY = 'finagent.interest.v1';
// Fuera del prefijo "finagent." A PROPÓSITO: "borrar todo" no debe hacer que este teléfono cree otra cuenta (y otro cupo gratis).
const DEVICE_KEY = 'fa-device';

export type Tier = 'free' | 'paid';
export interface PlanInfo { id: string; label: string; modelLabel: string; dailyLimit: number; monthlyLimit: number; available?: boolean }
export interface Remaining { day: number; month: number }
export interface Session { token: string; expiresAt: number; plan: PlanInfo }
export interface PlanEntry extends PlanInfo { blurb: string; deepModelLabel: string | null; deepMonthlyLimit: number; available: boolean; hasFallback?: boolean }

export function deviceId(): string {
  let d = store.get(DEVICE_KEY);
  if (!d) { d = globalThis.crypto?.randomUUID?.() ?? `d-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`; store.set(DEVICE_KEY, d); }
  return d;
}
export function getSession(): Session | null {
  try {
    const s = JSON.parse(store.get(SESSION_KEY) ?? 'null') as Session | null;
    return s && typeof s.token === 'string' && s.expiresAt > Date.now() ? s : null;
  } catch { return null; }
}
export const hasSession = (): boolean => !!getSession();
/** Solo para pruebas: olvida el identificador de este teléfono (equivale a reinstalar la app). */
export const forgetDevice = (): void => store.remove(DEVICE_KEY);
export function signOut(): void { store.remove(SESSION_KEY); setAccountProfile(null); quota = {}; notifyQuota(); }

// ------------------------------------------------------------------ plan y consultas que quedan (visibles en la app)
export interface QuotaInfo { remaining?: Remaining; plan?: PlanInfo; resetsOn?: string; tier?: Tier }
let quota: QuotaInfo = {};
const qListeners = new Set<() => void>();
const notifyQuota = () => qListeners.forEach((f) => f());
export const quotaInfo = (): QuotaInfo => quota;
export const subscribeQuota = (fn: () => void): (() => void) => { qListeners.add(fn); return () => qListeners.delete(fn); };
const setQuota = (q: QuotaInfo) => { quota = { ...quota, ...q }; notifyQuota(); };

// ------------------------------------------------------------------ errores (cada uno con un mensaje que el usuario entiende)
export class LimitError extends Error {
  constructor(public reason: string, public resetsOn: string, public plan?: PlanInfo) { super('limit'); this.name = 'LimitError'; }
}
export class SessionError extends Error { constructor() { super('session'); this.name = 'SessionError'; } }
export class AccessDeniedError extends Error { constructor() { super('disabled'); this.name = 'AccessDeniedError'; } }
export type BusyKind = 'busy' | 'maintenance' | 'budget' | 'config' | 'network' | 'rate' | 'capacity';
export class ServerBusyError extends Error {
  constructor(public kind: BusyKind, public retryAfterSec?: number, public scope?: 'minute' | 'day' | 'signups', public tier?: Tier) { super(kind); this.name = 'ServerBusyError'; }
}
export class PlanCodeError extends Error {
  constructor(public code: 'code' | 'used' | 'rate' | 'network' | 'other') { super(code); this.name = 'PlanCodeError'; }
}

/** "2026-10-20" → "mañana a las 00:00" / "el 20/10" (según el día de hoy en el teléfono). */
export function resetLabel(resetsOn: string, today = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(resetsOn);
  if (!m) return t('más tarde');
  const tm = new Date(today.getTime() + 86_400_000);
  const tomorrow = `${tm.getFullYear()}-${String(tm.getMonth() + 1).padStart(2, '0')}-${String(tm.getDate()).padStart(2, '0')}`;
  return resetsOn === tomorrow ? t('mañana a las 00:00') : t('el {d}/{m}', { d: m[3], m: m[2] });
}
const fmtWait = (s: number) => (s < 60 ? t('{n} segundos', { n: Math.max(1, s) }) : s < 5400 ? t('{n} minutos', { n: Math.ceil(s / 60) }) : t('{n} horas', { n: Math.ceil(s / 3600) }));
const fmtLater = (s: number) => (s <= 3600 ? t('en menos de una hora') : s < 6 * 3600 ? t('en unas {n} horas', { n: Math.ceil(s / 3600) }) : t('mañana'));

export function limitMessage(e: LimitError, today = new Date()): string {
  const when = resetLabel(e.resetsOn, today), p = e.plan, label = p?.label ? t(p.label) : '';
  const upsell = p?.id === 'free' ? ` ${t('Los planes de pago (próximamente) tendrán más conversaciones por día: podés anotarte en Ajustes → Tu plan.')}` : '';
  if (e.reason === 'daily') return `${p?.label ? t('Usaste las {n} conversaciones de hoy de tu plan {p}.', { n: p.dailyLimit, p: label }) : t('Usaste todas las conversaciones de hoy.')} ${t('Se reinician {when}.', { when })} ${t('Mientras tanto podés mirar Mercados, el dólar y los gráficos, que no gastan conversaciones.')}${upsell}`;
  if (e.reason === 'monthly') return `${p?.label ? t('Llegaste al límite mensual de tu plan {p}.', { p: label }) : t('Llegaste al límite mensual.')} ${t('Se reinicia {when}.', { when })}${upsell}`;
  return t('Tu plan actual no incluye esta función.');
}
export function busyMessage(e: ServerBusyError): string {
  const free = e.tier !== 'paid';
  switch (e.kind) {
    case 'network': return t('No pude conectarme con FinAgent. Revisá tu conexión e intentá de nuevo.');
    case 'maintenance': return t('FinAgent está en mantenimiento. Volvé a intentar en unos minutos.');
    case 'budget': return t('FinAgent alcanzó su límite de uso de hoy. Probá de nuevo mañana: tu conversación no se descontó.');
    case 'config': return t('FinAgent tiene un problema de configuración. Ya estamos al tanto: tu conversación no se descontó.');
    case 'rate': return t('Estás consultando muy rápido. Esperá un momento e intentá de nuevo.');
    case 'capacity':
      if (e.scope === 'day') return `${t(free ? 'Hoy se agotó la capacidad gratuita de FinAgent.' : 'Hoy se agotó la capacidad de FinAgent.')} ${t('Se reinicia {when}.', { when: fmtLater(e.retryAfterSec ?? 0) })} ${t('Tu conversación no se descontó.')}${free ? ` ${t('Los planes de pago (próximamente) tendrán capacidad reservada.')}` : ''}`;
      if (e.scope === 'signups') return t('FinAgent llegó hoy a su límite de usuarios nuevos. Probá de nuevo mañana.');
      return `${t(free ? 'Hay mucha demanda en este momento (FinAgent usa un cupo gratuito compartido).' : 'Hay mucha demanda en este momento.')} ${t('Probá de nuevo en {w}.', { w: fmtWait(e.retryAfterSec ?? 30) })} ${t('Tu conversación no se descontó.')}`;
    default: return `${e.retryAfterSec ? t('FinAgent tuvo un problema momentáneo; probá de nuevo en {w}.', { w: fmtWait(e.retryAfterSec) }) : t('FinAgent tuvo un problema momentáneo.')} ${t('Tu conversación no se descontó.')}`;
  }
}
export function planCodeMessage(e: PlanCodeError): string {
  return t(({ code: 'Ese código no es válido. Revisá que lo hayas escrito completo (FA-XXXX-XXXX).', used: 'Ese código ya se usó el máximo de veces. Pedí uno nuevo.',
    rate: 'Demasiados intentos. Esperá un rato e intentá de nuevo.', provider: 'Google no pudo completar el inicio de sesión.', network: 'No pude conectarme con FinAgent. Revisá tu conexión e intentá de nuevo.',
    other: 'No pude validar el código. Intentá de nuevo en un momento.' } as const)[e.code]);
}

/** Acepta el código con o sin guiones y en minúsculas: "fak7p29xqm" → "FA-K7P2-9XQM". */
export function normalizeCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.startsWith('FA') && c.length === 10 ? `FA-${c.slice(2, 6)}-${c.slice(6)}` : raw.trim().toUpperCase();
}
/** Mientras se escribe: mayúsculas, solo letras y números, y los guiones se ponen solos (FA-XXXX-XXXX). Si falta el "FA" del principio, se agrega. */
export function formatCode(raw: string): string {
  let c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c && !c.startsWith('FA')) c = 'F'.startsWith(c) ? c : 'FA' + c;
  c = c.slice(0, 10);
  return c.length <= 2 ? c : c.length <= 6 ? `${c.slice(0, 2)}-${c.slice(2)}` : `${c.slice(0, 2)}-${c.slice(2, 6)}-${c.slice(6)}`;
}
export const isCodeShape = (s: string): boolean => /^FA-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(s);

// ------------------------------------------------------------------ llamadas
async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, auth = true): Promise<{ status: number; json: any }> {
  const s = auth ? getSession() : null;
  const res = await http({ url: apiBase + path, method, headers: { 'content-type': 'application/json', ...(s ? { authorization: `Bearer ${s.token}` } : {}) }, body, timeoutMs: 90_000 });
  let json: any = null;
  try { json = JSON.parse(res.text); } catch { /* sin cuerpo JSON */ }
  return { status: res.status, json };
}
const netCall = async (...a: Parameters<typeof call>) => { try { return await call(...a); } catch { throw new ServerBusyError('network'); } };

/** Crea (o recupera) la cuenta automática de este teléfono. No hay registro: el teléfono se identifica solo. */
export async function registerDevice(): Promise<Session> {
  const r = await netCall('POST', '/v1/auth/device', { deviceId: deviceId() }, false);
  if (r.status === 200 && r.json?.token) {
    const s: Session = { token: r.json.token, expiresAt: r.json.expiresAt, plan: r.json.plan };
    store.set(SESSION_KEY, JSON.stringify(s));
    setQuota({ plan: s.plan, tier: r.json.tier });
    return s;
  }
  if (r.status === 403) throw new AccessDeniedError();
  if (r.status === 503 && r.json?.error === 'capacity') throw new ServerBusyError('capacity', r.json.retryAfterSec, r.json.scope, r.json.tier);
  if (r.status === 429) throw new ServerBusyError('rate', r.json?.retryAfterSec);
  throw new ServerBusyError('busy');
}
let registering: Promise<Session> | null = null;
/** Si ya hay sesión, la usa; si no, crea la cuenta automática (una sola vez aunque se pida varias veces a la vez). */
export async function ensureSession(): Promise<Session> {
  const s = getSession();
  if (s) return s;
  return (registering ??= registerDevice().finally(() => { registering = null; }));
}

/** Llamada con sesión: si el servidor dice que la sesión venció, se renueva sola (misma cuenta del teléfono) y se repite UNA vez. */
async function authed(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<{ status: number; json: any }> {
  await ensureSession();
  let r = await netCall(method, path, body);
  if (r.status === 401) { store.remove(SESSION_KEY); await ensureSession(); r = await netCall(method, path, body); }
  return r;
}

export async function fetchMe(): Promise<QuotaInfo> {
  const r = await authed('GET', '/v1/me');
  if (r.status !== 200) throw new ServerBusyError('busy');
  setQuota({ plan: r.json.plan, remaining: r.json.remaining, resetsOn: r.json.resetsOn, tier: r.json.tier });
  if (r.json.profile) setAccountProfile(r.json.profile.username || r.json.profile.email || r.json.profile.google ? r.json.profile : null);
  return quota;
}

// ------------------------------------------------------------------ cuentas con correo y contraseña, perfil
export type AccountErrorCode = 'email' | 'email_taken' | 'username_taken' | 'username_length' | 'username_chars' | 'username_reserved' | 'name' | 'country'
  | 'password_short' | 'password_long' | 'password_weak' | 'password_common' | 'credentials' | 'locked' | 'current' | 'code_invalid' | 'code_expired' | 'code_locked' | 'code_missing'
  | 'mail_off' | 'no_email' | 'recovery' | 'no_password' | 'rate' | 'disabled' | 'network' | 'other';
export class AccountError extends Error { constructor(public code: AccountErrorCode, public attemptsLeft?: number) { super(code); this.name = 'AccountError'; } }
export function accountMessage(e: AccountError): string {
  const M: Record<AccountErrorCode, string> = {
    email: 'Revisá el correo: no parece una dirección válida.', email_taken: 'Ya hay una cuenta con ese correo. Probá iniciar sesión.',
    username_taken: 'Ese nombre de usuario ya está en uso.', username_length: 'El usuario tiene que tener entre 3 y 20 caracteres.',
    username_chars: 'El usuario puede tener letras, números, punto y guion bajo (sin empezar ni terminar con un símbolo).', username_reserved: 'Ese nombre de usuario está reservado.',
    name: 'Escribí tu nombre (al menos 2 letras).', country: 'Elegí tu país.',
    password_short: 'La contraseña tiene que tener al menos 8 caracteres.', password_long: 'La contraseña es demasiado larga.',
    password_weak: 'La contraseña tiene que combinar letras y números.', password_common: 'Esa contraseña es demasiado común. Elegí otra.',
    credentials: 'El correo, el usuario o la contraseña no coinciden.', locked: 'Demasiados intentos fallidos. Esperá un rato o recuperá tu contraseña.',
    current: 'La contraseña actual no es correcta.', code_invalid: 'El código no es correcto.', code_expired: 'El código venció. Pedí uno nuevo.',
    code_locked: 'Demasiados intentos con ese código. Pedí uno nuevo.', code_missing: 'No hay un código pendiente. Pedí uno nuevo.',
    mail_off: 'El envío de correos todavía no está activo.', no_email: 'Tu cuenta no tiene un correo asociado.',
    recovery: 'El usuario o el código de recuperación no coinciden.', no_password: 'Tu cuenta entra con Google: no necesita código de recuperación.',
    rate: 'Demasiados intentos. Esperá un rato e intentá de nuevo.', disabled: 'Tu acceso a FinAgent fue desactivado. Si creés que es un error, escribinos.',
    network: 'No pude conectarme con FinAgent. Revisá tu conexión e intentá de nuevo.', other: 'Algo salió mal. Intentá de nuevo en un momento.',
  };
  const base = t(M[e.code]);
  return e.code === 'code_invalid' && e.attemptsLeft !== undefined ? `${base} ${t(e.attemptsLeft === 1 ? 'Te queda 1 intento.' : 'Te quedan {n} intentos.', { n: e.attemptsLeft })}` : base;
}
const ACC_CODES: Record<string, true> = Object.fromEntries('email email_taken username_taken username_length username_chars username_reserved name country password_short password_long password_weak password_common credentials locked current code_invalid code_expired code_locked code_missing mail_off no_email recovery no_password'.split(' ').map((k) => [k, true]));
const accErr = (r: { status: number; json: any }): AccountError => {
  const c = String(r.json?.error ?? '');
  if (r.status === 403) return new AccountError('disabled');
  if (c && c !== 'rate' && c !== 'signups_ip' && c in ACC_CODES) return new AccountError(c as AccountErrorCode, r.json?.attemptsLeft);
  return new AccountError(r.status === 429 ? 'rate' : 'other');
};
const accCall = async (method: 'GET' | 'POST', path: string, body?: unknown, withSession = true) => { try { return await call(method, path, body, withSession); } catch { throw new AccountError('network'); } };
const accAuthed = async (method: 'GET' | 'POST', path: string, body?: unknown) => { try { return await authed(method, path, body); } catch { throw new AccountError('network'); } };
/** Guarda la sesión y el perfil que devuelve el servidor al entrar, registrarse o cambiar la contraseña. */
function adopt(j: any): void {
  if (j?.token) { const s: Session = { token: j.token, expiresAt: j.expiresAt, plan: j.plan }; store.set(SESSION_KEY, JSON.stringify(s)); setQuota({ plan: s.plan, tier: j.tier, remaining: undefined }); void fetchMe().catch(() => {}); }
  if (j?.profile) setAccountProfile(j.profile);
}
const lang = (): string => getLang();
export interface RegisterFields { email: string; password: string; username: string; name: string; country: string }
/** Crea la cuenta (si venías como invitado, esa cuenta pasa a ser la nueva). `mail`: si se mandó el código de verificación. */
export async function registerAccount(f: RegisterFields): Promise<{ profile: AccountProfile; mail: 'sent' | 'off' | 'failed'; recoveryCode: string }> {
  const r = await accCall('POST', '/v1/auth/register', { ...f, lang: lang() });
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return { profile: r.json.profile, mail: r.json.mail, recoveryCode: r.json.recoveryCode ?? '' };
}
/** Entrar sin correo con el código de recuperación (y elegir contraseña nueva). Devuelve el código nuevo: el anterior deja de servir. */
export async function recoverWithCode(login: string, recoveryCode: string, password: string): Promise<{ profile: AccountProfile; recoveryCode: string }> {
  const r = await accCall('POST', '/v1/auth/recover', { login, recoveryCode, password }, false);
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return { profile: r.json.profile, recoveryCode: r.json.recoveryCode };
}
export async function newRecoveryCode(password: string): Promise<string> {
  const r = await accAuthed('POST', '/v1/auth/recovery-code', { password });
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return r.json.recoveryCode;
}
export async function loginAccount(login: string, password: string): Promise<AccountProfile> {
  const r = await accCall('POST', '/v1/auth/login', { login, password }, false);
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return r.json.profile;
}
export async function verifyEmailCode(code: string): Promise<AccountProfile> {
  const r = await accAuthed('POST', '/v1/auth/verify', { code });
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return r.json.profile;
}
export async function resendVerification(): Promise<'sent' | 'off' | 'failed'> {
  const r = await accAuthed('POST', '/v1/auth/verify/resend', { lang: lang() });
  if (r.status !== 200) throw accErr(r);
  return r.json.mail;
}
export async function forgotPassword(email: string): Promise<void> {
  const r = await accCall('POST', '/v1/auth/forgot', { email, lang: lang() }, false);
  if (r.status !== 200) throw accErr(r);
}
export async function resetPassword(email: string, code: string, password: string): Promise<AccountProfile> {
  const r = await accCall('POST', '/v1/auth/reset', { email, code, password }, false);
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return r.json.profile;
}
export async function changePassword(current: string, password: string): Promise<void> {
  const r = await accAuthed('POST', '/v1/auth/password', { current, password });
  if (r.status !== 200) throw accErr(r);
  adopt(r.json);
}
export async function updateProfile(f: Partial<Pick<RegisterFields, 'username' | 'name' | 'country'>>): Promise<AccountProfile> {
  const r = await accAuthed('POST', '/v1/profile', f);
  if (r.status !== 200) throw accErr(r);
  adopt(r.json); return r.json.profile;
}
export async function usernameAvailable(u: string): Promise<{ available: boolean; reason?: string }> {
  const r = await accCall('GET', `/v1/auth/username?u=${encodeURIComponent(u)}`, undefined, false);
  if (r.status !== 200) throw accErr(r);
  return r.json;
}
export const accountProfile = (): AccountProfile | null => getAccountProfile();
/** ¿Esta sesión es de una cuenta (correo o Google) y no de invitado? */
export const isSignedIn = (): boolean => { const p = getAccountProfile(); return !!p && (p.hasPassword || p.google || !!p.email); };
let serverMail = false, serverAccounts = false;
/** ¿El servidor ya tiene cuentas con correo? (un servidor viejo no: la app muestra "Próximamente"). */
export const accountsAvailable = (): boolean => serverAccounts;
export const mailAvailable = (): boolean => serverMail;

/** Catálogo de planes (lo arma el servidor: una sola fuente de verdad). */
export async function fetchPlans(): Promise<{ tier: Tier; plans: PlanEntry[] }> {
  const r = await netCall('GET', '/v1/plans', undefined, false);
  if (r.status !== 200 || !Array.isArray(r.json?.plans)) throw new ServerBusyError('busy');
  setQuota({ tier: r.json.tier });
  return { tier: r.json.tier, plans: r.json.plans };
}

/** Un código de acceso desbloquea un plan (para testers). */
export async function redeemPlanCode(code: string): Promise<{ plan: PlanInfo; unchanged: boolean }> {
  let r: { status: number; json: any };
  try { r = await authed('POST', '/v1/plan/redeem', { code: normalizeCode(code) }); } catch { throw new PlanCodeError('network'); }
  if (r.status === 200) { setQuota({ plan: r.json.plan, ...(r.json.remaining ? { remaining: r.json.remaining } : {}) }); if (!r.json.unchanged) void fetchMe().catch(() => {}); return { plan: r.json.plan, unchanged: !!r.json.unchanged }; }
  throw new PlanCodeError(r.status === 404 || r.status === 400 ? 'code' : r.status === 403 ? 'used' : r.status === 429 ? 'rate' : 'other');
}

// "Avisame cuando esté disponible": se recuerda también en el teléfono para mostrarlo como anotado.
export const getInterests = (): string[] => { try { const v = JSON.parse(store.get(INTEREST_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
/** Elimina del servidor la cuenta y TODO lo que guarda de la persona. Si nunca se creó una cuenta, no hay nada que borrar; si la sesión ya no vale (401), la cuenta ya no existe. Falla (para reintentar) si no hay conexión. */
export async function deleteAccount(): Promise<void> {
  if (!getSession()) return;
  const r = await netCall('DELETE', '/v1/account');
  if (r.status !== 200 && r.status !== 401) throw new ServerBusyError('network');
}

/** Chequeo de estado para Ajustes: ¿responde el servidor de FinAgent? (La clave de Gemini la tiene el servidor, no el teléfono: llamar a Google desde acá daría un falso "Permission denied".) */
export async function pingServer(): Promise<void> {
  const r = await netCall('GET', '/health', undefined, false);
  if (r.status !== 200 || !r.json?.ok) throw new Error(`servidor ${r.status}`);
}

/** Estadísticas de uso: el servidor guarda el consentimiento y descarta los eventos si no está aceptado. */
export async function sendConsent(on: boolean): Promise<void> {
  const r = await authed('POST', '/v1/consent', { analytics: on });
  if (r.status !== 200) throw new Error(`consent ${r.status}`);
}
export async function sendEvents(events: Array<{ t: number; n: string; p: Record<string, unknown> }>): Promise<{ accepted: number; dropped: number; consent: boolean }> {
  const r = await authed('POST', '/v1/events', { events });
  if (r.status !== 200) throw new Error(`events ${r.status}`);
  return r.json;
}
/** Comentario que la persona decide enviar (idea, problema, algo que falta o puntaje de recomendación). */
export async function sendFeedback(kind: string, o: { text?: string; score?: number; version?: string }): Promise<void> {
  const r = await authed('POST', '/v1/feedback', { kind, ...o });
  if (r.status !== 200) throw new Error(`feedback ${r.status}`);
}
/** Voto "me interesa" por una función que todavía no existe. */
export async function sendFeatureVote(feature: string): Promise<void> {
  const r = await authed('POST', '/v1/interest', { feature });
  if (r.status !== 200) throw new Error(`vote ${r.status}`);
}

export async function sendInterest(plan: string): Promise<void> {
  const r = await authed('POST', '/v1/interest', { plan });
  if (r.status !== 200) throw new ServerBusyError('busy');
  store.set(INTEREST_KEY, JSON.stringify([...new Set([...getInterests(), plan])]));
}

export class ServerTransport implements Transport {
  async generate(a: GenerateArgs): Promise<GenerateResult> {
    const { status, json } = await authed('POST', '/v1/generate', { contents: a.contents, withTools: a.withTools, ...(a.turn ? { turn: a.turn } : {}), ...(a.task ? { task: a.task } : {}) });
    if (status === 200 && json?.data) {
      if (json.remaining) setQuota({ remaining: json.remaining, plan: json.plan, tier: json.tier });
      return { data: json.data, model: json.model, turn: json.turn };
    }
    if (status === 401) throw new SessionError();
    if (status === 429 && json?.error === 'limit') { setQuota({ remaining: { day: 0, month: json.reason === 'monthly' ? 0 : quota.remaining?.month ?? 0 }, plan: json.plan }); throw new LimitError(json.reason, json.resetsOn, json.plan); }
    if (status === 429) throw new ServerBusyError('rate', json?.retryAfterSec);
    if (status === 503 && json?.error === 'capacity') throw new ServerBusyError('capacity', json.retryAfterSec, json.scope, json.tier);
    if (status === 503 && ['maintenance', 'budget'].includes(json?.error)) throw new ServerBusyError(json.error);
    if (status === 500 && json?.error === 'config') throw new ServerBusyError('config');
    throw new ServerBusyError('busy', json?.retryAfterSec);
  }
  async abandon(turn: string): Promise<void> {
    try { await authed('POST', '/v1/turn/abandon', { turn }); await fetchMe().catch(() => {}); } catch { /* mejor esfuerzo */ }
  }
}
export const transport = new ServerTransport();

// ------------------------------------------------------------------ inicio de sesión con Google
// El servidor verifica el token de Google. En el teléfono, quien obtiene ese token es un "proveedor" (un plugin nativo de Google Sign-In) que se registra al arrancar;
// hasta que exista, el botón de Google se muestra como "próximamente". Así la parte de FinAgent está lista y probada sin depender de un plugin que no se puede probar sin un teléfono.
export type GoogleProvider = () => Promise<string>;
let googleProvider: GoogleProvider | null = null;
let serverGoogle = false;
export const registerGoogleProvider = (p: GoogleProvider | null): void => { googleProvider = p; };
export const googleAvailable = (): boolean => !!googleProvider && serverGoogle;
export class GoogleError extends Error { constructor(public code: 'unavailable' | 'cancelled' | 'token' | 'rate' | 'network' | 'provider' | 'other', public detail = '') { super(code); this.name = 'GoogleError'; } }
/** Traduce el error técnico del plugin de Google a una causa que se pueda entender y arreglar. */
export function googleCause(msg: string): string {
  const hint = msg.match(/ ‹web [^›]*›/)?.[0] ?? '';
  return googleCauseBase(msg.replace(/ ‹web [^›]*›/, '')) + hint;
}
function googleCauseBase(msg: string): string {
  const m = msg.slice(0, 300);
  if (/\[16\]|reauth/i.test(m)) return 'Google rechazó la credencial: revisá el ID web de la compilación y el paquete/SHA-1 del cliente Android';
  if (/28444|developer console|not set up correctly/i.test(m)) return 'credencial Android: revisá el paquete com.finagent.app y el SHA-1 en Google Cloud';
  if (/no credentials|NoCredential/i.test(m)) return 'no hay una cuenta de Google en el teléfono';
  if (/client id is not set/i.test(m)) return 'falta el ID de cliente web en esta versión de la app';
  if (/sin idToken/i.test(m)) return 'Google no devolvió el token de identidad';
  return m.replace(/^Google Sign-In failed:\s*/i, '').slice(0, 140) || 'error desconocido';
}
export function googleMessage(e: GoogleError): string {
  return t(({ unavailable: 'El inicio de sesión con Google todavía no está disponible.', cancelled: 'Cancelaste el inicio de sesión con Google.', token: 'Google no pudo verificar tu cuenta. Intentá de nuevo.',
    rate: 'Demasiados intentos. Esperá un rato e intentá de nuevo.', network: 'No pude conectarme con FinAgent. Revisá tu conexión e intentá de nuevo.', provider: 'Google no pudo completar el inicio de sesión.', other: 'No pude iniciar sesión con Google. Intentá de nuevo en un momento.' } as const)[e.code] + (e.code === 'provider' && e.detail ? ` (${e.detail})` : ''));
}
/** Pregunta al servidor si tiene habilitado el inicio de sesión con Google. */
export async function fetchServerFlags(): Promise<{ google: boolean; mail: boolean; accounts: boolean }> {
  try { const r = await call('GET', '/health', undefined, false); serverGoogle = r.status === 200 && !!r.json?.google; serverMail = r.status === 200 && !!r.json?.mail; serverAccounts = r.status === 200 && !!r.json?.accounts; } catch { serverGoogle = false; }
  return { google: serverGoogle, mail: serverMail, accounts: serverAccounts };
}
/** Nombre que sugirió Google al entrar (no se guarda en el servidor: la persona decide si lo usa en su perfil). */
let googleSuggest = '';
export const googleSuggestedName = (): string => googleSuggest;
export async function signInWithGoogle(): Promise<Session> {
  if (!googleProvider) throw new GoogleError('unavailable');
  let idToken: string;
  try { idToken = await googleProvider(); }
  catch (e) {   // solo es "cancelado" si la persona realmente cerró el selector; cualquier otra falla se muestra con su causa (antes todo se mostraba como "cancelaste")
    const code = String((e as { code?: unknown })?.code ?? ''), msg = String((e as { message?: unknown })?.message ?? e ?? '');
    if (code === 'USER_CANCELLED' || /cancel/i.test(msg) && !/fail|error/i.test(msg)) throw new GoogleError('cancelled');
    throw new GoogleError('provider', googleCause(msg));
  }
  let r: { status: number; json: any };
  try { r = await call('POST', '/v1/auth/google', { idToken }); } catch { throw new GoogleError('network'); }   // si ya hay sesión de invitado, viaja con ella: la cuenta pasa a ser la de Google
  if (r.status === 200 && r.json?.token) {
    const s: Session = { token: r.json.token, expiresAt: r.json.expiresAt, plan: r.json.plan };
    store.set(SESSION_KEY, JSON.stringify(s));
    setQuota({ plan: s.plan, tier: r.json.tier, remaining: undefined });
    if (r.json.profile) setAccountProfile(r.json.profile);
    googleSuggest = r.json.suggest?.name ?? '';
    void fetchMe().catch(() => {});
    return s;
  }
  if (r.status === 403) throw new AccessDeniedError();
  throw new GoogleError(r.status === 401 ? 'token' : r.status === 501 ? 'unavailable' : r.status === 429 ? 'rate' : 'other');
}
