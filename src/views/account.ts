// Pantallas de cuenta: crear cuenta, iniciar sesión, verificar el correo con un código, recuperar la contraseña, completar y editar el perfil.
// Se abren a pantalla completa (encima de todo) y se cierran con la flecha o con el botón atrás de Android.
import { COUNTRIES, countryName, flag, isEmail, normEmail, normUsername, passwordIssue, usernameIssue } from '../countries';
import { getLang, t } from '../i18n';
import { AccountError, accountMessage, changePassword, forgotPassword, loginAccount, mailAvailable, registerAccount, resendVerification, resetPassword, updateProfile, usernameAvailable, verifyEmailCode, type AccountProfile } from '../server';
import { $, esc, h, toast } from '../ui/dom';
import { icon } from '../ui/icons';
import { markSvg } from '../ui/logo';
import { openSheet } from '../ui/sheet';

type Screen = 'register' | 'login' | 'verify' | 'forgot' | 'reset' | 'complete' | 'edit' | 'password';
export interface AuthOpts { start: Screen; onDone?: (p: AccountProfile | null) => void; suggestName?: string; profile?: AccountProfile | null }

const guessCountry = (): string => { try { const r = new Intl.Locale(navigator.language).maximize().region; return r && COUNTRIES.includes(r) ? r : 'AR'; } catch { return 'AR'; } };
const countryOptions = (sel: string) => {
  const lang = getLang(), list = COUNTRIES.map((c) => ({ c, n: countryName(c, lang) })).sort((a, b) => a.n.localeCompare(b.n, lang));
  return list.map(({ c, n }) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${flag(c)} ${esc(n)}</option>`).join('');
};
const field = (id: string, label: string, input: string, hint = '') => `<label class="af" for="${id}"><span class="af-l">${esc(t(label))}</span>${input}<span class="af-hint" id="${id}-hint">${hint}</span></label>`;
const pwInput = (id: string, ac: string) => `<div class="af-pw"><input id="${id}" type="password" autocomplete="${ac}" maxlength="128" required><button type="button" class="af-eye" data-eye="${id}" aria-label="${esc(t('Mostrar contraseña'))}">${icon('eye', 18)}</button></div>`;
/** Medidor simple: longitud y variedad. Es una guía, la regla real la valida el servidor. */
function strength(p: string): 0 | 1 | 2 | 3 {
  if (passwordIssue(p)) return p.length ? 1 : 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(p)).length;
  return p.length >= 12 && kinds >= 3 ? 3 : 2;
}

export function openAuth(o: AuthOpts): () => void {
  const root = h('div', { class: 'auth-flow' });
  let email = '', screen: Screen = o.start, closed = false;
  const close = openSheet(root, () => { closed = true; });
  root.parentElement?.classList.add('sheet-full');
  const finish = (p: AccountProfile | null) => { if (!closed) close(); o.onDone?.(p); };

  function frame(title: string, sub: string, body: string, back: Screen | null = null) {
    root.innerHTML = `<div class="af-top"><button class="af-back" data-back aria-label="${esc(t('Volver'))}">${icon(back ? 'chevronLeft' : 'x', 22)}</button><span class="af-brand">${markSvg(18)}<b data-notrans>FinAgent</b></span><span></span></div>
      <div class="af-body af-in"><h1 class="af-title">${esc(title)}</h1>${sub ? `<p class="af-sub">${esc(sub)}</p>` : ''}<div class="error-box hide" id="af-err"></div>${body}</div>`;
    root.querySelector<HTMLElement>('[data-back]')!.onclick = () => (back ? go(back) : finish(null));
    root.querySelectorAll<HTMLElement>('[data-eye]').forEach((b) => { b.onclick = () => { const i = $<HTMLInputElement>(`#${b.dataset.eye}`, root); i.type = i.type === 'password' ? 'text' : 'password'; b.innerHTML = icon(i.type === 'password' ? 'eye' : 'eyeOff', 18); }; });
    root.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go as Screen); });
  }
  const err = (m: string) => { const e = $('#af-err', root); e.innerHTML = `${icon('warn', 18)}<span>${esc(m)}</span>`; e.classList.remove('hide'); e.scrollIntoView?.({ block: 'nearest' }); };
  const clearErr = () => root.querySelector('#af-err')?.classList.add('hide');
  /** Ejecuta la acción del botón principal con su estado de carga y muestra el error que corresponda. */
  async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
    clearErr(); const label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try { await fn(); } catch (e) { err(e instanceof AccountError ? accountMessage(e) : t('Algo salió mal. Intentá de nuevo en un momento.')); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = label; } }
  }
  const hint = (id: string, text: string, kind: '' | 'ok' | 'bad' = '') => { const n = root.querySelector<HTMLElement>(`#${id}-hint`); if (n) { n.textContent = text; n.className = `af-hint ${kind}`; } };

  /** Usuario con aviso en vivo: formato y si está libre. */
  function bindUsername(id: string, own: string | null = null) {
    const inp = $<HTMLInputElement>(`#${id}`, root); let tm: ReturnType<typeof setTimeout> | undefined, seq = 0;
    inp.addEventListener('input', () => {
      const u = normUsername(inp.value); inp.value = inp.value.replace(/\s/g, '').toLowerCase(); clearTimeout(tm);
      const issue = usernameIssue(u);
      if (!u) return hint(id, '');
      if (issue) return hint(id, t(issue === 'length' ? 'Entre 3 y 20 caracteres.' : issue === 'chars' ? 'Letras, números, punto y guion bajo.' : 'Ese nombre está reservado.'), 'bad');
      if (u === own) return hint(id, '');
      hint(id, t('Revisando…')); const my = ++seq;
      tm = setTimeout(async () => { try { const r = await usernameAvailable(u); if (my === seq) hint(id, t(r.available ? 'Disponible' : 'Ya está en uso'), r.available ? 'ok' : 'bad'); } catch { if (my === seq) hint(id, ''); } }, 450);
    });
  }
  function bindStrength(id: string) {
    const inp = $<HTMLInputElement>(`#${id}`, root), bar = root.querySelector<HTMLElement>(`#${id}-bar`);
    inp.addEventListener('input', () => {
      const s = strength(inp.value); if (bar) bar.dataset.s = String(s);
      const issue = passwordIssue(inp.value);
      hint(id, !inp.value ? t('Mínimo 8 caracteres, con letras y números.') : issue === 'short' ? t('Mínimo 8 caracteres.') : issue === 'weak' ? t('Sumale letras y números.') : issue === 'common' ? t('Es demasiado común.') : t(s === 3 ? 'Muy buena' : 'Buena'), issue ? 'bad' : 'ok');
    });
  }
  const profileFields = (p: { name?: string; username?: string; country?: string }) =>
    field('f-name', 'Nombre', `<input id="f-name" autocomplete="name" maxlength="60" value="${esc(p.name ?? '')}" placeholder="${esc(t('Cómo querés que te llame'))}">`)
    + field('f-user', 'Nombre de usuario', `<div class="af-at"><span>@</span><input id="f-user" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" value="${esc(p.username ?? '')}"></div>`)
    + field('f-country', 'Nacionalidad', `<select id="f-country">${countryOptions(p.country ?? guessCountry())}</select>`);
  const readProfile = () => ({ name: $<HTMLInputElement>('#f-name', root).value.trim(), username: normUsername($<HTMLInputElement>('#f-user', root).value), country: $<HTMLSelectElement>('#f-country', root).value });
  const checkProfile = (p: { name: string; username: string }) => (p.name.length < 2 ? new AccountError('name') : usernameIssue(p.username) ? new AccountError(`username_${usernameIssue(p.username)}` as never) : null);

  function go(s: Screen) {
    screen = s;
    switch (s) {
      case 'register': {
        frame(t('Creá tu cuenta'), t('Así FinAgent te reconoce en cualquier teléfono y te trata por tu nombre.'), `<form id="af-form" novalidate>
          ${profileFields({})}
          ${field('f-email', 'Correo', `<input id="f-email" type="email" autocomplete="email" autocapitalize="none" inputmode="email" maxlength="254">`)}
          ${field('f-pass', 'Contraseña', pwInput('f-pass', 'new-password') + '<span class="af-meter" id="f-pass-bar" data-s="0"><i></i><i></i><i></i></span>', esc(t('Mínimo 8 caracteres, con letras y números.')))}
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t('Crear cuenta'))}</button></form>
          <p class="af-legal">${esc(t('Al crear la cuenta aceptás la política de privacidad. Tu cartera y tus chats siguen solo en tu teléfono.'))}</p>
          <p class="af-switch">${esc(t('¿Ya tenés cuenta?'))} <button class="link-btn" data-go="login">${esc(t('Iniciá sesión'))}</button></p>`);
        bindUsername('f-user'); bindStrength('f-pass');
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const p = readProfile(), em = normEmail($<HTMLInputElement>('#f-email', root).value), pw = $<HTMLInputElement>('#f-pass', root).value;
          const bad = checkProfile(p) ?? (!isEmail(em) ? new AccountError('email') : passwordIssue(pw) ? new AccountError(`password_${passwordIssue(pw)}` as never) : null);
          if (bad) throw bad;
          const r = await registerAccount({ ...p, email: em, password: pw }); email = em;
          if (r.mail === 'sent') go('verify'); else { toast(t('¡Listo, {name}! Tu cuenta está creada.', { name: p.name.split(' ')[0] })); finish(r.profile); }
        }); };
        break;
      }
      case 'login': {
        frame(t('Iniciá sesión'), t('Con tu correo o tu nombre de usuario.'), `<form id="af-form" novalidate>
          ${field('f-login', 'Correo o usuario', `<input id="f-login" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254">`)}
          ${field('f-pass', 'Contraseña', pwInput('f-pass', 'current-password'))}
          <button type="button" class="link-btn af-forgot" data-go="forgot">${esc(t('¿Olvidaste tu contraseña?'))}</button>
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t('Entrar'))}</button></form>
          <p class="af-switch">${esc(t('¿No tenés cuenta?'))} <button class="link-btn" data-go="register">${esc(t('Creá una'))}</button></p>`);
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const l = $<HTMLInputElement>('#f-login', root).value.trim(), pw = $<HTMLInputElement>('#f-pass', root).value;
          if (!l || !pw) throw new AccountError('credentials');
          const p = await loginAccount(l, pw);
          toast(p.name ? t('¡Hola de nuevo, {name}!', { name: p.name.split(' ')[0] }) : t('¡Hola de nuevo!'));
          finish(p);
        }); };
        break;
      }
      case 'verify': {
        frame(t('Revisá tu correo'), t('Te mandamos un código de 6 dígitos a {email}. Vence en 15 minutos.', { email: email || t('tu correo') }), `<form id="af-form" novalidate>
          <input id="f-code" class="af-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" placeholder="••••••" aria-label="${esc(t('Código'))}">
          <button class="btn btn-primary btn-block af-main" id="af-go" disabled>${esc(t('Verificar'))}</button></form>
          <div class="af-row"><button class="link-btn" id="af-resend">${esc(t('Reenviar código'))}</button><button class="link-btn" id="af-later">${esc(t('Más tarde'))}</button></div>
          <p class="af-legal">${esc(t('¿No llega? Revisá la carpeta de spam o promociones.'))}</p>`);
        const code = $<HTMLInputElement>('#f-code', root), go_ = $<HTMLButtonElement>('#af-go', root);
        code.focus();
        code.oninput = () => { code.value = code.value.replace(/\D/g, '').slice(0, 6); go_.disabled = code.value.length !== 6; if (code.value.length === 6) go_.click(); };
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy(go_, async () => { const p = await verifyEmailCode(code.value); toast(t('Correo verificado')); finish(p); }); };
        const resend = $<HTMLButtonElement>('#af-resend', root);
        let wait = 0, tm: ReturnType<typeof setInterval> | undefined;
        const tick = () => { resend.disabled = wait > 0; resend.textContent = wait > 0 ? t('Reenviar en {n} s', { n: wait }) : t('Reenviar código'); if (wait-- <= 0) clearInterval(tm); };
        resend.onclick = () => void busy(resend, async () => { const m = await resendVerification(); toast(t(m === 'sent' ? 'Te mandamos un código nuevo' : 'No pude mandar el correo. Intentá más tarde.')); wait = 60; tm = setInterval(tick, 1000); tick(); });
        $('#af-later', root).onclick = () => finish(null);
        break;
      }
      case 'forgot': {
        frame(t('Recuperá tu cuenta'), t('Escribí el correo de tu cuenta y te mandamos un código para crear una contraseña nueva.'), `<form id="af-form" novalidate>
          ${field('f-email', 'Correo', `<input id="f-email" type="email" autocomplete="email" autocapitalize="none" inputmode="email" maxlength="254" value="${esc(email)}">`)}
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t('Mandarme el código'))}</button></form>`, 'login');
        if (!mailAvailable()) err(t('El envío de correos todavía no está activo.'));
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const em = normEmail($<HTMLInputElement>('#f-email', root).value); if (!isEmail(em)) throw new AccountError('email');
          await forgotPassword(em); email = em; go('reset');
        }); };
        break;
      }
      case 'reset': {
        frame(t('Creá una contraseña nueva'), t('Si {email} tiene una cuenta, te llegó un código. Escribilo junto con tu contraseña nueva.', { email }), `<form id="af-form" novalidate>
          ${field('f-code', 'Código', `<input id="f-code" class="af-code af-code-sm" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">`)}
          ${field('f-pass', 'Contraseña nueva', pwInput('f-pass', 'new-password') + '<span class="af-meter" id="f-pass-bar" data-s="0"><i></i><i></i><i></i></span>', esc(t('Mínimo 8 caracteres, con letras y números.')))}
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t('Guardar y entrar'))}</button></form>
          <p class="af-legal">${esc(t('Por seguridad, se cierran las sesiones abiertas en otros teléfonos.'))}</p>`, 'forgot');
        bindStrength('f-pass');
        const code = $<HTMLInputElement>('#f-code', root); code.oninput = () => { code.value = code.value.replace(/\D/g, '').slice(0, 6); };
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const pw = $<HTMLInputElement>('#f-pass', root).value; if (passwordIssue(pw)) throw new AccountError(`password_${passwordIssue(pw)}` as never);
          const p = await resetPassword(email, code.value, pw); toast(t('Contraseña actualizada')); finish(p);
        }); };
        break;
      }
      case 'complete': case 'edit': {
        const cur = o.profile;
        frame(t(s === 'complete' ? 'Completá tu perfil' : 'Editar perfil'), t(s === 'complete' ? 'Así FinAgent te reconoce y te trata por tu nombre.' : 'Tu nombre y tu usuario se ven en la app; tu correo no se muestra.'), `<form id="af-form" novalidate>
          ${profileFields({ name: cur?.name ?? o.suggestName ?? '', username: cur?.username ?? '', country: cur?.country ?? undefined })}
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t(s === 'complete' ? 'Listo' : 'Guardar'))}</button></form>
          ${s === 'complete' ? `<p class="af-switch"><button class="link-btn" id="af-later">${esc(t('Más tarde'))}</button></p>` : ''}`);
        bindUsername('f-user', cur?.username ?? null);
        root.querySelector<HTMLElement>('#af-later')?.addEventListener('click', () => finish(null));
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const p = readProfile(), bad = checkProfile(p); if (bad) throw bad;
          const r = await updateProfile(p); toast(s === 'complete' ? t('¡Bienvenido, {name}!', { name: p.name.split(' ')[0] }) : t('Perfil guardado')); finish(r);
        }); };
        break;
      }
      case 'password': {
        const has = !!o.profile?.hasPassword;
        frame(t(has ? 'Cambiar contraseña' : 'Crear contraseña'), t(has ? 'Se cierran las sesiones abiertas en otros teléfonos.' : 'Para entrar también con tu correo, además de Google.'), `<form id="af-form" novalidate>
          ${has ? field('f-cur', 'Contraseña actual', pwInput('f-cur', 'current-password')) : ''}
          ${field('f-pass', 'Contraseña nueva', pwInput('f-pass', 'new-password') + '<span class="af-meter" id="f-pass-bar" data-s="0"><i></i><i></i><i></i></span>', esc(t('Mínimo 8 caracteres, con letras y números.')))}
          <button class="btn btn-primary btn-block af-main" id="af-go">${esc(t('Guardar'))}</button></form>`);
        bindStrength('f-pass');
        $('#af-form', root).onsubmit = (e) => { e.preventDefault(); void busy($<HTMLButtonElement>('#af-go', root), async () => {
          const pw = $<HTMLInputElement>('#f-pass', root).value; if (passwordIssue(pw)) throw new AccountError(`password_${passwordIssue(pw)}` as never);
          await changePassword(root.querySelector<HTMLInputElement>('#f-cur')?.value ?? '', pw); toast(t('Contraseña actualizada')); finish(o.profile ?? null);
        }); };
        break;
      }
    }
    void screen;
  }
  go(o.start);
  return close;
}
