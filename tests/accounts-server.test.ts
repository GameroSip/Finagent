import { describe, expect, it } from 'vitest';
import { makeServer } from './helpers/make-server';
import { hashPassword, needsRehash, verifyPassword } from '../server/accounts';

const REG = { email: 'Matias@Ejemplo.com ', password: 'clave-segura-1', username: 'Mati.Inversor', name: 'Matías', country: 'AR', lang: 'es' };
const codeOf = (s: { outbox: Array<{ text: string }> }) => /\b(\d{6})\b/.exec(s.outbox[s.outbox.length - 1].text)![1];

describe('contraseñas', () => {
  it('PBKDF2 con sal y pimienta: verifica la correcta, rechaza otra y otra pimienta, y avisa cuando hay que subir las rondas', async () => {
    const h = await hashPassword('clave-1234', 'pim', 20_000);
    expect(h).toMatch(/^pbkdf2\$20000\$/); expect(h).not.toContain('clave');
    expect(await verifyPassword('clave-1234', h, 'pim')).toBe(true);
    expect(await verifyPassword('clave-1235', h, 'pim')).toBe(false);
    expect(await verifyPassword('clave-1234', h, 'otra')).toBe(false);
    expect(await hashPassword('clave-1234', 'pim', 20_000)).not.toBe(h);   // sal distinta cada vez
    expect(needsRehash(h, 50_000)).toBe(true); expect(needsRehash(h, 20_000)).toBe(false);
  });
});

describe('crear cuenta, verificar el correo e iniciar sesión', () => {
  it('registra, normaliza correo y usuario, manda el código y la sesión funciona', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    expect(r.status).toBe(200); expect(r.json.mail).toBe('sent');
    expect(r.json.profile).toMatchObject({ username: 'mati.inversor', name: 'Matías', country: 'AR', email: 'matias@ejemplo.com', emailVerified: false, hasPassword: true, complete: true });
    expect(s.outbox[0].to).toBe('matias@ejemplo.com'); expect(s.outbox[0].subject).toMatch(/\d{6}/); expect(s.outbox[0].text).toMatch(/Hola, Matías/);
    const me = await s.call('GET', '/v1/me', { token: r.json.token });
    expect(me.status).toBe(200); expect(me.json.profile.username).toBe('mati.inversor');
    const row = (await (s.store as any).sql.all('SELECT pass_hash FROM accounts'))[0];
    expect(row.pass_hash).not.toContain('clave-segura-1');
  });
  it('valida cada campo y no repite correo ni usuario', async () => {
    const s = await makeServer(), reg = (b: object) => s.call('POST', '/v1/auth/register', { body: { ...REG, ...b } });
    expect((await reg({ email: 'nada' })).json.error).toBe('email');
    expect((await reg({ password: 'corta1' })).json.error).toBe('password_short');
    expect((await reg({ password: 'solamenteletras' })).json.error).toBe('password_weak');
    expect((await reg({ password: '12345678' })).json.error).toBe('password_common');
    expect((await reg({ username: 'ab' })).json.error).toBe('username_length');
    expect((await reg({ username: 'hola mundo' })).json.error).toBe('username_chars');
    expect((await reg({ username: 'admin' })).json.error).toBe('username_reserved');
    expect((await reg({ name: 'x' })).json.error).toBe('name');
    expect((await reg({ country: 'ZZ' })).json.error).toBe('country');
    expect((await reg({})).status).toBe(200);
    const dup = await reg({ username: 'otro_usuario' });
    expect(dup.status).toBe(409); expect(dup.json.error).toBe('email_taken');
    const dupU = await reg({ email: 'otra@ejemplo.com', username: 'MATI.INVERSOR' });
    expect(dupU.status).toBe(409); expect(dupU.json.error).toBe('username_taken');
  });
  it('verifica el correo con el código; un código mal escrito descuenta intentos y a los 5 se bloquea', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG }), tk = r.json.token;
    const bad = await s.call('POST', '/v1/auth/verify', { token: tk, body: { code: '000000' === codeOf(s) ? '111111' : '000000' } });
    expect(bad.status).toBe(400); expect(bad.json).toEqual({ error: 'code_invalid', attemptsLeft: 4 });
    const ok = await s.call('POST', '/v1/auth/verify', { token: tk, body: { code: codeOf(s) } });
    expect(ok.status).toBe(200); expect(ok.json.profile.emailVerified).toBe(true);
    expect((await s.call('POST', '/v1/auth/verify', { token: tk, body: { code: codeOf(s) } })).json.error).toBe('code_missing');   // un solo uso
  });
  it('el código vence a los 15 minutos', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    s.advance(16 * 60_000);
    const v = await s.call('POST', '/v1/auth/verify', { token: r.json.token, body: { code: codeOf(s) } });
    expect(v.status).toBe(410); expect(v.json.error).toBe('code_expired');
    expect((await s.call('POST', '/v1/auth/verify/resend', { token: r.json.token, body: {} })).json.mail).toBe('sent');
    expect((await s.call('POST', '/v1/auth/verify', { token: r.json.token, body: { code: codeOf(s) } })).status).toBe(200);
  });
  it('inicia sesión con correo o con usuario; el error no dice si la cuenta existe; bloquea tras muchos intentos', async () => {
    const s = await makeServer(); await s.call('POST', '/v1/auth/register', { body: REG });
    const login = (l: string, p: string) => s.call('POST', '/v1/auth/login', { body: { login: l, password: p } });
    expect((await login('MATIAS@ejemplo.com', REG.password)).status).toBe(200);
    expect((await login('@mati.inversor', REG.password)).json.profile.name).toBe('Matías');
    const wrong = await login('matias@ejemplo.com', 'otra-clave-9'), none = await login('nadie@ejemplo.com', 'otra-clave-9');
    expect(wrong.status).toBe(401); expect(none.status).toBe(401); expect(wrong.json).toEqual(none.json);
    for (let i = 0; i < 8; i++) await login('matias@ejemplo.com', 'otra-clave-9');
    const locked = await login('matias@ejemplo.com', REG.password);
    expect(locked.status).toBe(429); expect(locked.json.error).toBe('locked');
    s.advance(3_600_000);
    expect((await login('matias@ejemplo.com', REG.password)).status).toBe(200);
  });
  it('quien venía como invitado conserva su cuenta (plan y uso) al registrarse', async () => {
    const s = await makeServer(), guest = await s.session('plus', 'tel-invitado-1');
    const r = await s.call('POST', '/v1/auth/register', { body: REG, token: guest.token });
    expect(r.json.plan.id).toBe('plus');
    const me = await s.call('GET', '/v1/me', { token: r.json.token });
    expect(me.json.profile.username).toBe('mati.inversor');
    expect((await (s.store as any).sql.all('SELECT COUNT(*) AS n FROM users'))[0].n).toBe(1);
  });
});

describe('recuperar la contraseña', () => {
  it('manda un código, cambia la contraseña con él e invalida las sesiones viejas', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG }), old = r.json.token;
    const f = await s.call('POST', '/v1/auth/forgot', { body: { email: 'matias@ejemplo.com' } });
    expect(f.status).toBe(200); expect(s.outbox.at(-1)!.subject).toMatch(/recuperar/);
    const done = await s.call('POST', '/v1/auth/reset', { body: { email: 'matias@ejemplo.com', code: codeOf(s), password: 'nueva-clave-2' } });
    expect(done.status).toBe(200); expect(done.json.profile.emailVerified).toBe(true);
    expect((await s.call('GET', '/v1/me', { token: old })).status).toBe(401);          // la sesión vieja ya no vale
    expect((await s.call('GET', '/v1/me', { token: done.json.token })).status).toBe(200);
    expect((await s.call('POST', '/v1/auth/login', { body: { login: 'matias@ejemplo.com', password: REG.password } })).status).toBe(401);
    expect((await s.call('POST', '/v1/auth/login', { body: { login: 'matias@ejemplo.com', password: 'nueva-clave-2' } })).status).toBe(200);
  });
  it('responde igual exista o no el correo, y sin servicio de correo lo dice', async () => {
    const s = await makeServer(), n = s.outbox.length;
    const a = await s.call('POST', '/v1/auth/forgot', { body: { email: 'nadie@ejemplo.com' } });
    expect(a.status).toBe(200); expect(a.json).toEqual({ ok: true }); expect(s.outbox.length).toBe(n);
    const off = await makeServer({ mail: false });
    expect((await off.call('POST', '/v1/auth/forgot', { body: { email: 'x@ejemplo.com' } })).json.error).toBe('mail_off');
    expect((await off.call('GET', '/health')).json.mail).toBe(false);
  });
  it('sin servicio de correo igual se puede registrar (el correo queda sin verificar)', async () => {
    const s = await makeServer({ mail: false }), r = await s.call('POST', '/v1/auth/register', { body: REG });
    expect(r.status).toBe(200); expect(r.json.mail).toBe('off'); expect(r.json.profile.emailVerified).toBe(false);
  });
});

describe('perfil y contraseña', () => {
  it('edita usuario, nombre y país; consulta si un usuario está libre', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG }), tk = r.json.token;
    expect((await s.call('GET', '/v1/auth/username?u=mati.inversor')).json.available).toBe(false);
    expect((await s.call('GET', '/v1/auth/username?u=nuevo_nombre')).json.available).toBe(true);
    expect((await s.call('GET', '/v1/auth/username?u=a')).json).toEqual({ available: false, reason: 'length' });
    const p = await s.call('POST', '/v1/profile', { token: tk, body: { username: 'nuevo_nombre', name: 'Matías G.', country: 'UY' } });
    expect(p.json.profile).toMatchObject({ username: 'nuevo_nombre', name: 'Matías G.', country: 'UY' });
    expect((await s.call('POST', '/v1/profile', { token: tk, body: { name: '<b>x</b>' } })).json.profile.name).toBe('bx/b');
  });
  it('cambiar la contraseña pide la actual y cierra las demás sesiones', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG }), tk = r.json.token;
    expect((await s.call('POST', '/v1/auth/password', { token: tk, body: { current: 'mala-1234', password: 'nueva-clave-3' } })).json.error).toBe('current');
    const ok = await s.call('POST', '/v1/auth/password', { token: tk, body: { current: REG.password, password: 'nueva-clave-3' } });
    expect(ok.status).toBe(200);
    expect((await s.call('GET', '/v1/me', { token: tk })).status).toBe(401);
    expect((await s.call('GET', '/v1/me', { token: ok.json.token })).status).toBe(200);
  });
  it('eliminar la cuenta borra también el perfil y los códigos', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    await s.call('DELETE', '/v1/account', { token: r.json.token });
    expect((await (s.store as any).sql.all('SELECT COUNT(*) AS n FROM accounts'))[0].n).toBe(0);
    expect((await (s.store as any).sql.all('SELECT COUNT(*) AS n FROM email_codes'))[0].n).toBe(0);
    expect((await s.call('POST', '/v1/auth/login', { body: { login: 'matias@ejemplo.com', password: REG.password } })).status).toBe(401);
  });
});

// ---------------------------------------------------------------- Google + cuentas
const CID = 'cid-123.apps.googleusercontent.com', NOW_SEC = Date.parse('2026-10-19T15:00:00Z') / 1000;
const b64u = (b: ArrayBuffer | Uint8Array | string) => Buffer.from(typeof b === 'string' ? b : new Uint8Array(b)).toString('base64url');
async function googleKit() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey), keys = [{ kid: 'k1', n: jwk.n!, e: jwk.e!, kty: 'RSA', alg: 'RS256' }];
  const sign = async (pay: Record<string, unknown> = {}) => {
    const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })), p = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: CID, sub: '990011', exp: NOW_SEC + 3600, iat: NOW_SEC, email: 'matias@ejemplo.com', email_verified: true, name: 'Matías Google', ...pay }));
    return `${h}.${p}.${b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(`${h}.${p}`)))}`;
  };
  return { sign, jwks: async () => keys };
}
describe('Google y las cuentas con perfil', () => {
  it('una cuenta nueva de Google queda con perfil incompleto, sugiere el nombre y NO guarda correo ni nombre', async () => {
    const k = await googleKit(), s = await makeServer({ env: { GOOGLE_CLIENT_ID: CID }, jwks: k.jwks });
    const g = await s.call('POST', '/v1/auth/google', { body: { idToken: await k.sign() } });
    expect(g.json.profile).toMatchObject({ complete: false, google: true, email: null, name: null }); expect(g.json.suggest.name).toBe('Matías Google');
    const dump = JSON.stringify(await (s.store as any).sql.all('SELECT * FROM accounts'));
    expect(dump).not.toMatch(/ejemplo|Matías/);
    const p = await s.call('POST', '/v1/profile', { token: g.json.token, body: { username: 'mati_g', name: 'Matías', country: 'AR' } });
    expect(p.json.profile.complete).toBe(true);
  });
  it('si ya tenía cuenta con ese correo VERIFICADO, Google entra a esa misma cuenta', async () => {
    const k = await googleKit(), s = await makeServer({ env: { GOOGLE_CLIENT_ID: CID }, jwks: k.jwks });
    const r = await s.call('POST', '/v1/auth/register', { body: REG });
    await s.call('POST', '/v1/auth/verify', { token: r.json.token, body: { code: codeOf(s) } });
    const g = await s.call('POST', '/v1/auth/google', { body: { idToken: await k.sign() } });
    expect(g.json.profile).toMatchObject({ username: 'mati.inversor', google: true, hasPassword: true });
  });
  it('si el correo NO estaba verificado, Google no entra a esa cuenta (nadie puede quedarse con la cuenta de otro anotando su correo)', async () => {
    const k = await googleKit(), s = await makeServer({ env: { GOOGLE_CLIENT_ID: CID }, jwks: k.jwks });
    await s.call('POST', '/v1/auth/register', { body: REG });
    const g = await s.call('POST', '/v1/auth/google', { body: { idToken: await k.sign() } });
    expect(g.json.profile.username).toBeNull();
  });
});

describe('código de recuperación (entrar sin correo)', () => {
  it('se da al registrarse, una sola vez, y no se guarda en texto', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    expect(r.json.recoveryCode).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(r.json.profile.hasRecovery).toBe(true);
    expect(JSON.stringify(await (s.store as any).sql.all('SELECT * FROM accounts'))).not.toContain(r.json.recoveryCode.replace(/-/g, ''));
    expect((await s.call('GET', '/v1/profile', { token: r.json.token })).json.recoveryCode).toBeUndefined();
  });
  it('con el código (escrito en minúsculas y sin guiones) entra, cambia la contraseña, cierra sesiones viejas y da un código nuevo', async () => {
    const s = await makeServer({ mail: false }), r = await s.call('POST', '/v1/auth/register', { body: REG }), code = r.json.recoveryCode as string;
    const done = await s.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: code.toLowerCase().replace(/-/g, ' '), password: 'nueva-clave-5' } });
    expect(done.status).toBe(200); expect(done.json.recoveryCode).not.toBe(code);
    expect((await s.call('GET', '/v1/me', { token: r.json.token })).status).toBe(401);
    expect((await s.call('POST', '/v1/auth/login', { body: { login: 'matias@ejemplo.com', password: 'nueva-clave-5' } })).status).toBe(200);
    const again = await s.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: code, password: 'otra-clave-6' } });
    expect(again.status).toBe(401); expect(again.json.error).toBe('recovery');   // el código viejo ya no sirve
  });
  it('un código equivocado no entra, responde igual exista o no la cuenta, y bloquea tras varios intentos', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    const bad = (login: string) => s.call('POST', '/v1/auth/recover', { body: { login, recoveryCode: 'AAAA-BBBB-CCCC-DDDD', password: 'nueva-clave-5' } });
    const a = await bad('mati.inversor'), b = await bad('nadie');
    expect(a.status).toBe(401); expect(a.json).toEqual(b.json);
    for (let i = 0; i < 8; i++) await bad('mati.inversor');
    s.advance(0);
    const locked = await s.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: r.json.recoveryCode, password: 'nueva-clave-5' } });
    expect(locked.status).toBe(429);
  });
  it('se puede generar uno nuevo desde la cuenta, con la contraseña', async () => {
    const s = await makeServer(), r = await s.call('POST', '/v1/auth/register', { body: REG });
    expect((await s.call('POST', '/v1/auth/recovery-code', { token: r.json.token, body: { password: 'mala-1234' } })).json.error).toBe('current');
    const n = await s.call('POST', '/v1/auth/recovery-code', { token: r.json.token, body: { password: REG.password } });
    expect(n.status).toBe(200); expect(n.json.recoveryCode).not.toBe(r.json.recoveryCode);
    expect((await s.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: r.json.recoveryCode, password: 'nueva-clave-5' } })).status).toBe(401);
    expect((await s.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: n.json.recoveryCode, password: 'nueva-clave-5' } })).status).toBe(200);
  });
});

describe('agregar PASSWORD_PEPPER después de tener cuentas no rompe nada', () => {
  it('las contraseñas y códigos guardados con la clave anterior siguen sirviendo y se migran solos', async () => {
    const a = await makeServer({ mail: false }), r = await a.call('POST', '/v1/auth/register', { body: REG });
    const before = (await (a.store as any).sql.all('SELECT pass_hash FROM accounts'))[0].pass_hash;
    const b = await makeServer({ mail: false, store: a.store, env: { PASSWORD_PEPPER: 'pimienta-nueva-larga-al-azar' } });
    expect((await b.call('POST', '/v1/auth/login', { body: { login: 'mati.inversor', password: REG.password } })).status).toBe(200);
    const after = (await (b.store as any).sql.all('SELECT pass_hash FROM accounts'))[0].pass_hash;
    expect(after).not.toBe(before);                                    // se volvió a guardar con la pimienta nueva
    const c = await makeServer({ mail: false, store: a.store, env: { PASSWORD_PEPPER: 'pimienta-nueva-larga-al-azar' } });
    expect((await c.call('POST', '/v1/auth/login', { body: { login: 'mati.inversor', password: REG.password } })).status).toBe(200);
    expect((await c.call('POST', '/v1/auth/recover', { body: { login: 'mati.inversor', recoveryCode: r.json.recoveryCode, password: 'nueva-clave-7' } })).status).toBe(200);
  });
});
