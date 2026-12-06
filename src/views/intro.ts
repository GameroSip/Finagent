// Primera apertura: pantalla de carga con el logo en 3D que despega → cuenta → idioma → recorrido por la app. Después, la app es tuya.
// Las aperturas siguientes solo muestran la pantalla de carga (ver main.ts).
import { TOUR, BACKING, type SlideId } from '../content/tour';
import { COMING_LANGS, getLang, LANGS, setLang, t, type UiLang } from '../i18n';
import { AccessDeniedError, accountProfile, accountsAvailable, busyMessage, ensureSession, fetchServerFlags, googleAvailable, GoogleError, googleMessage, googleSuggestedName, ServerBusyError, signInWithGoogle } from '../server';
import { $, esc, h } from '../ui/dom';
import { icon } from '../ui/icons';
import { markSvg } from '../ui/logo';
import { mountLaunch } from './launch';
import { hasDecided, setAnalytics, track } from '../analytics';
import { consentBody } from './feedback';
import { openAuth } from './account';
import { firstName } from '../persona';

const DONE = 'finagent.intro.v1';
export const introDone = (): boolean => { try { return globalThis.localStorage?.getItem(DONE) === '1'; } catch { return false; } };
const markDone = () => { try { globalThis.localStorage?.setItem(DONE, '1'); } catch { /* sin almacenamiento */ } };

/** Motivo legible cuando falla el arranque (sirve para la pantalla de carga con y sin introducción). */
export function startupFailure(e: unknown): { text: string; retry: boolean } {
  if (e instanceof AccessDeniedError) return { text: t('Tu acceso a FinAgent fue desactivado. Si creés que es un error, escribinos.'), retry: false };
  if (e instanceof ServerBusyError) return { text: busyMessage(e), retry: true };
  return { text: t('No pude preparar tu cuenta. Revisá tu conexión e intentá de nuevo.'), retry: true };
}

const SCENE_OF: Record<SlideId, string> = { welcome: 'columns', world: 'towers', verified: 'glass', better: 'metal', charts: 'towers', backing: 'columns', plans: 'glass' };
const notif = (sym: string, line: string) => `<div class="notif"><span class="nf-ic">${icon('check', 15)}</span><div><b>${esc(t('Cifra verificada'))}</b><small><span data-notrans>${esc(sym)}</span> · ${esc(line)}</small></div></div>`;

/** Ilustración de cada diapositiva: líneas finas y un solo color, sin adornos. */
function art(id: SlideId): string {
  const rows = (items: Array<[string, string, string?]>) => items.map(([a, b, c]) => `<div class="a-row"><b data-notrans>${esc(a)}</b><span data-notrans>${esc(b)}</span>${c ? `<em>${c}</em>` : ''}</div>`).join('');
  switch (id) {
    case 'welcome': return `<div class="art art-welcome">${markSvg(84)}<div class="a-rule"></div></div>`;
    case 'world': return `<div class="art"><div class="a-strip" data-notrans>${['NYSE', 'NASDAQ', 'BCBA', 'LSE', 'XETRA', 'TSE', 'B3', 'HKEX'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="a-strip dim" data-notrans>${['FX', 'CRIPTO', 'ÍNDICES', 'ORO', 'PETRÓLEO', 'ETF'].map((x) => `<span>${x}</span>`).join('')}</div></div>`;
    case 'verified': return `<div class="art">${notif('AAPL', t('Fuente y fecha'))}<div class="a-table">${rows([['AAPL', '+2,41%', icon('check', 14)], ['BTC-USD', '+0,87%', icon('check', 14)], ['^GSPC', '-0,32%', icon('check', 14)]])}</div><div class="a-cap">${esc(t('Cifras verificadas'))} · ${esc(t('Ejemplo'))}</div></div>`;
    case 'better': return `<div class="art">${notif('+12,3%', t('calculado con herramientas'))}<div class="a-vs"><div><small>${esc(t('IA sin herramientas'))}</small><p class="strike">${esc(t('"Creo que subió un 12%…"'))}</p><small>${esc(t('Sin fuente'))}</small></div>
      <div class="on"><small data-notrans>FinAgent</small><p>${esc(t('+12,3% (calculado)'))}</p><small>${icon('check', 12)} ${esc(t('Fuente y fecha'))}</small></div></div></div>`;
    case 'charts': return `<div class="art"><svg viewBox="0 0 280 120" width="100%" aria-hidden="true">${[[18, 70, 96, 82, 1], [40, 78, 102, 88, 0], [62, 58, 88, 66, 1], [84, 48, 74, 56, 1], [106, 54, 80, 62, 0], [128, 40, 64, 46, 1], [150, 30, 56, 36, 1], [172, 36, 62, 52, 0], [194, 24, 46, 32, 1]]
      .map(([x, hi, lo, c, up]) => `<line x1="${x}" x2="${x}" y1="${hi}" y2="${lo}" stroke="currentColor" stroke-width="1" opacity=".7"/><rect x="${x - 5}" y="${Math.min(hi + 8, c)}" width="10" height="${Math.abs(c - hi - 8) + 12}" fill="${up ? 'var(--up)' : 'var(--down)'}"/>`).join('')}
      <line x1="10" x2="270" y1="56" y2="56" stroke="var(--brand)" stroke-dasharray="3 4"/><text x="272" y="52" text-anchor="end" fill="var(--brand)" font-size="8" font-family="IBM Plex Mono">61,8%</text></svg></div>`;
    case 'backing': return `<div class="art"><div class="a-kv">${[['IA', BACKING.ai], ['Datos', BACKING.data.join(' · ')], ['Gráficos', BACKING.charts]].map(([k, v]) => `<div><small>${esc(t(k))}</small><b data-notrans>${esc(v)}</b></div>`).join('')}</div></div>`;
    case 'plans': return `<div class="art"><div class="a-plans">${[['Gratis', true], ['Plus', false], ['Pro', false]].map(([n, on]) => `<div class="${on ? 'on' : ''}"><b>${esc(t(n as string))}</b><small>${on ? icon('check', 13) : esc(t('Próximamente'))}</small></div>`).join('')}</div></div>`;
  }
}

export interface IntroOpts {
  server: boolean;
  /** Modo desarrollo (sin servidor): al final se pide la clave de Gemini. */
  keyStep?: (done: () => void) => void;
  onDone: () => void;
}

export function mountIntro(root: HTMLElement, o: IntroOpts): void {
  const el = h('div', { class: 'intro' });
  root.append(el);
  const finish = () => { track('intro_step', { step: 'done', skipped: false }); markDone(); el.classList.add('out'); setTimeout(() => { el.remove(); o.onDone(); }, 380); };
  const afterTour = (skipped = false) => { track('intro_step', { step: 'tour', skipped }); return o.keyStep ? (el.remove(), o.keyStep(() => { markDone(); o.onDone(); })) : finish(); };
  /** Cambia de pantalla con una transición corta (sale la actual, entra la nueva desde abajo). */
  const show = (render: () => void) => {
    const cur = el.firstElementChild;
    if (!cur) { render(); return; }
    cur.classList.add('screen-out'); setTimeout(render, 190);
  };
  const top = () => `<div class="s-top">${markSvg(20)}<span data-notrans>FinAgent</span></div>`;

  // ---------------------------------------------------------------- 2) cuenta
  function account() {
    if (!o.server) return language();
    void fetchServerFlags().then(() => {
      const b = el.querySelector<HTMLButtonElement>('#a-google'); if (b && googleAvailable()) { b.disabled = false; b.querySelector('em')?.remove(); }
      const m = el.querySelector<HTMLButtonElement>('#a-email'); if (m && accountsAvailable()) { m.disabled = false; m.querySelector('em')?.remove(); el.querySelector<HTMLElement>('#a-login-row')?.removeAttribute('hidden'); }
    });
    el.innerHTML = `<div class="screen screen-in">${top()}<div class="s-main"><h1 class="s-giant">${esc(t('Entrá a FinAgent'))}</h1><p class="s-lead">${esc(t('Tu cuenta guarda tu plan y tus límites diarios.'))}</p>
      <div id="a-err" class="error-box hide" style="margin:20px 0 0"></div>
      <button class="pill-main" id="a-google" ${googleAvailable() ? '' : 'disabled'}><svg class="g-logo" width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg><span>${esc(t('Continuar con Google'))}</span>${googleAvailable() ? '' : `<em>${esc(t('Próximamente'))}</em>`}</button>
      <div class="s-or"><span>${esc(t('o'))}</span></div>
      <div class="s-links"><button class="link-soft link-small" id="a-guest">${esc(t('Entrar como invitado'))}</button>
      <button class="link-soft link-small" id="a-email" ${accountsAvailable() ? '' : 'disabled'}>${icon('mail', 15)} <span class="auth-t">${esc(t('Continuar con correo'))}</span>${accountsAvailable() ? '' : `<em>${esc(t('Próximamente'))}</em>`}</button></div>
      <p class="s-note" id="a-login-row" style="margin-top:6px" ${accountsAvailable() ? '' : 'hidden'}>${esc(t('¿Ya tenés cuenta?'))} <button class="link-btn" id="a-login">${esc(t('Iniciá sesión'))}</button></p>
      <p class="s-note">${esc(t('Como invitado, tu cuenta queda en este teléfono: si desinstalás la app, perdés tu plan.'))}</p>
      <p class="s-trust">${icon('lock', 13)} ${esc(t('Tus datos de cartera se quedan en tu teléfono'))}</p></div></div>`;
    const err = $('#a-err', el), showErr = (m: string) => { err.innerHTML = `${icon('warn', 18)}<span>${esc(m)}</span>`; err.classList.remove('hide'); };
    $('#a-guest', el).onclick = () => show(language);
    const next = () => show(language);
    $('#a-email', el).onclick = () => openAuth({ start: 'register', onDone: (p) => { if (p) next(); } });
    $('#a-login', el).onclick = () => openAuth({ start: 'login', onDone: (p) => { if (p) next(); } });
    $('#a-google', el).onclick = async () => {
      err.classList.add('hide');
      try {
        await signInWithGoogle();
        const p = accountProfile();
        if (p && !p.complete) openAuth({ start: 'complete', profile: p, suggestName: googleSuggestedName(), onDone: () => show(language) }); else show(language);
      }
      catch (e) { showErr(e instanceof GoogleError ? googleMessage(e) : e instanceof AccessDeniedError ? t('Tu acceso a FinAgent fue desactivado. Si creés que es un error, escribinos.') : t('No pude iniciar sesión con Google. Intentá de nuevo en un momento.')); }
    };
  }

  // ---------------------------------------------------------------- 3) idioma
  function language(animate = true) {
    const cur = getLang();
    el.innerHTML = `<div class="screen ${animate ? 'screen-in' : ''}">${top()}<div class="s-main"><h1>${esc(t('Elegí tu idioma'))}</h1><p class="s-lead">${esc(t('Podés cambiarlo cuando quieras en Ajustes.'))}</p>
      <div class="lang-grid">${LANGS.map((l) => `<button class="lang-card ${l.id === cur ? 'on' : ''}" data-l="${l.id}" data-notrans><span>${esc(l.native)}</span><b>${l.badge}</b>${l.id === cur ? icon('check', 18) : '<i></i>'}</button>`).join('')}</div>
      <div class="lang-soon"><span>${esc(t('Próximamente'))}:</span> ${COMING_LANGS.map((x) => `<i data-notrans>${esc(x)}</i>`).join('')}</div>
      <p class="s-note">${esc(t('La IA responde en el idioma en que le escribas.'))}</p>
      <button class="btn btn-primary btn-block" id="l-next" style="margin-top:18px">${esc(t('Continuar'))}</button></div></div>`;
    el.querySelectorAll<HTMLElement>('.lang-card').forEach((b) => { b.onclick = () => { setLang(b.dataset.l as UiLang); language(false); }; });
    $('#l-next', el).onclick = () => show(consent);
  }

  // ---------------------------------------------------------------- 3b) estadísticas de la beta (solo con servidor y una sola vez): se elige con la misma prominencia "sí" y "no"
  function consent() {
    if (!o.server || hasDecided()) return tour(0);
    el.innerHTML = `<div class="screen screen-in">${top()}<div class="s-main">${consentBody()}
      <button class="btn btn-primary btn-block" id="c-yes" style="margin-top:18px">${esc(t('Sí, ayudar'))}</button><button class="btn btn-ghost btn-block" id="c-no" style="margin-top:8px">${esc(t('No, gracias'))}</button></div></div>`;
    const decide = (on: boolean) => { void setAnalytics(on).then(() => { if (on) track('intro_step', { step: 'consent', skipped: false }); }); show(() => tour(0)); };
    $('#c-yes', el).onclick = () => decide(true); $('#c-no', el).onclick = () => decide(false);
  }

  // ---------------------------------------------------------------- 4) recorrido
  function tour(start: number) {
    let i = start;
    const n = TOUR.length;
    el.innerHTML = `<div class="tour screen screen-in"><div class="tour-top"><div class="tour-dots" id="t-dots">${TOUR.map((_, k) => `<i data-k="${k}"></i>`).join('')}</div><button class="tour-skip" id="t-skip">${esc(t('Omitir'))}</button></div>
      <div class="tour-view"><div class="tour-track" id="t-track">${TOUR.map((s, k) => `<section class="slide" data-scene="${SCENE_OF[s.id]}"><div class="slide-art">${art(s.id)}</div><div class="slide-n" data-notrans>${String(k + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</div>${k === 0 && firstName() ? `<div class="slide-hello" data-notrans>${esc(t('Hola, {name}', { name: firstName() }))}</div>` : ''}<h2>${esc(t(s.title))}</h2><p>${esc(t(s.text))}</p>
        ${s.bullets ? `<ul>${s.bullets.map((b) => `<li>${icon('check', 15)}<span>${esc(t(b))}</span></li>`).join('')}</ul>` : ''}</section>`).join('')}</div></div>
      <div class="tour-nav"><button class="btn btn-ghost" id="t-back">${esc(t('Atrás'))}</button><button class="btn btn-primary" id="t-next"></button></div></div>`;
    const trackEl = $('#t-track', el), next = $('#t-next', el), back = $<HTMLButtonElement>('#t-back', el);
    const paint = () => {
      trackEl.style.transform = `translateX(${-100 * i}%)`;
      el.querySelectorAll<HTMLElement>('#t-dots i').forEach((d, k) => d.classList.toggle('on', k <= i));
      track('tour_slide', { n: i + 1 });
      el.querySelectorAll<HTMLElement>('.slide').forEach((s, k) => s.classList.toggle('active', k === i));
      back.style.visibility = i === 0 ? 'hidden' : 'visible';
      next.textContent = i === n - 1 ? t('Empezar') : t('Siguiente');
    };
    const go = (d: number) => { if (i + d >= n) return afterTour(); i = Math.max(0, i + d); paint(); };
    next.onclick = () => go(1); back.onclick = () => go(-1); $('#t-skip', el).onclick = () => afterTour(true);
    let x0: number | null = null;                                                // deslizar con el dedo
    const view = $('.tour-view', el);
    view.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    view.addEventListener('pointerup', (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 50) go(e.clientX < x0 ? 1 : -1); x0 = null; });
    paint();
  }

  // ---------------------------------------------------------------- 1) pantalla de carga: al despegar el logo aparece la cuenta
  mountLaunch(root, { run: () => (o.server ? ensureSession() : Promise.resolve()), failure: startupFailure, onReveal: account });
}
