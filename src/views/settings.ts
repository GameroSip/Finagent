// Ajustes: una lista corta de secciones (cuenta, notificaciones, apariencia, privacidad, beta, fuentes, ayuda); cada una abre su propia página.
import { getFx, setFx, type Fx } from '../ui/perf';
import { ABOUT } from '../about';
import { getLang, LANGS, setLang } from '../i18n';
import { VERSION } from '../version';
import { setSound, soundOn } from '../ui/sfx';
import { openAbout } from './about';
import { openPlans } from './plans';
import { fetchMe, formatCode, isCodeShape, isServerMode, normalizeCode, PlanCodeError, planCodeMessage, quotaInfo, redeemPlanCode, googleAvailable, GoogleError, googleMessage, signInWithGoogle, deleteAccount, pingServer, accountsAvailable, fetchServerFlags, accountProfile, isSignedIn, googleSuggestedName, resendVerification, AccountError, accountMessage, signOut } from '../server';
import type { Ctx, View } from '../ctx';
import { fetchFearGreed } from '../data/market';
import { fetchDolares, fetchRiesgoPais } from '../data/argentina';
import { fetchHeadlines } from '../data/news';
import { GeminiError, modelLabel } from '../models';
import { deleteAllChats, listChats } from '../chats';
import { clearWatchlist, getSettings, saveSettings, type Theme } from '../store';
import { fetchChart, fetchInfo } from '../yahoo';
import { $, esc, h, toast } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { logoSvg } from '../ui/logo';
import { celebrate } from '../ui/celebrate';
import { openAuth } from './account';
import { flag } from '../countries';
import { actionSheet, confirmSheet, openSheet } from '../ui/sheet';
import { t } from '../i18n';
import { analyticsOn, setAnalytics, track } from '../analytics';
import { openFeedback, openWishlist } from './feedback';
import { startHomeTour } from '../tour';
import { bindNotifySettings, notifySettingsHtml, notifyPrefsSummary } from './notifyUi';
import { clearProfile, loadProfile, profileSummary } from '../profile';
import { clearMemory, loadMemory, memoryOn, setMemoryOn } from '../memory';



interface Probe { name: string; run: () => Promise<unknown> }

export function createSettingsView(ctx: Ctx): View {
  const el = h('div', { class: 'view' });
  const key = () => getSettings().apiKey;
  const quotaText = () => { const q = quotaInfo(); return q.remaining && q.plan ? t('{d} de {l} conversaciones hoy · {m} este mes', { d: q.remaining.day, l: q.plan.dailyLimit, m: q.remaining.month }) : t('Cargando…'); };
  /** Tarjeta de la cuenta: con perfil muestra nombre, usuario, país y el estado del correo; como invitado, invita a crear cuenta o entrar. */
  const profileCardHtml = () => {
    const a = accountProfile(), signed = isSignedIn();
    if (!signed) return `<div class="set-group"><div class="set-title">${esc(t('Tu cuenta'))}</div><div class="card set-card" style="padding:16px">
      <div class="acct-card"><span class="acct-av">${icon('circleUser', 26)}</span><div style="flex:1;min-width:0"><div class="acct-name">${esc(t('Invitado'))}</div><div class="acct-handle">${esc(t('Creá tu cuenta para no perder tu plan si cambiás de teléfono.'))}</div></div></div>
      ${accountsAvailable() ? `<div class="acct-cta"><button class="btn btn-primary" id="s-acc-register">${esc(t('Crear cuenta'))}</button><button class="btn btn-ghost" id="s-acc-login">${esc(t('Iniciar sesión'))}</button></div>` : ''}
      ${googleAvailable() ? `<button class="btn btn-ghost btn-block" id="s-google" style="margin-top:8px">${esc(t('Continuar con Google'))}</button>` : ''}</div></div>`;
    const initials = (a?.name ?? a?.username ?? '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    return `<div class="set-group"><div class="set-title">${esc(t('Tu cuenta'))}</div><div class="card set-card" style="padding:16px">
      <div class="acct-card"><span class="acct-av" data-notrans>${esc(initials)}</span><div style="flex:1;min-width:0">
        <div class="acct-name" data-notrans>${esc(a?.name ?? t('Sin nombre'))} ${a?.country ? `<span>${flag(a.country)}</span>` : ''}</div>
        <div class="acct-handle" data-notrans>${a?.username ? `@${esc(a.username)}` : ''}${a?.email ? ` · ${esc(a.email)}` : a?.google ? ' · Google' : ''}</div>
        ${a?.email ? `<span class="acct-badge ${a.emailVerified ? 'ok' : 'warn'}">${icon(a.emailVerified ? 'check' : 'warn', 12)} ${esc(t(a.emailVerified ? 'Correo verificado' : 'Correo sin verificar'))}</span>` : ''}</div></div></div>
      <div class="card set-card" style="margin-top:8px">
        ${!a?.complete ? `<button class="set-row" id="s-acc-complete"><span class="set-ic tone-amber">${icon('userPen', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Completá tu perfil'))}</div><div class="set-sub">${esc(t('Tu nombre y tu usuario, para que FinAgent te trate por tu nombre'))}</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>` : `<button class="set-row" id="s-acc-edit"><span class="set-ic">${icon('userPen', 18)}</span><div class="set-main" style="flex:1;text-align:left">${esc(t('Editar perfil'))}</div><span class="set-chev">${icon('chevronRight', 16)}</span></button>`}
        ${a?.email && !a.emailVerified ? `<button class="set-row" id="s-acc-verify"><span class="set-ic">${icon('mail', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Verificar mi correo'))}</div><div class="set-sub">${esc(t('Hace falta para recuperar la cuenta si olvidás la contraseña'))}</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>` : ''}
        ${a?.hasPassword ? `<button class="set-row" id="s-acc-recovery"><span class="set-ic">${icon('shield', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Código de recuperación'))}</div><div class="set-sub">${esc(t('Para entrar si olvidás la contraseña, sin depender del correo'))}</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>` : ''}
        ${a?.hasPassword ? `<button class="set-row" id="s-acc-password"><span class="set-ic">${icon('keyRound', 18)}</span><div class="set-main" style="flex:1;text-align:left">${esc(t('Cambiar contraseña'))}</div><span class="set-chev">${icon('chevronRight', 16)}</span></button>` : ''}
        <button class="set-row" id="s-acc-logout"><span class="set-ic">${icon('logOut', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Cerrar sesión'))}</div><div class="set-sub">${esc(t('Tus chats y tu cartera siguen en este teléfono'))}</div></div></button>
      </div></div>`;
  };
  const serverAccountHtml = () => { const q = quotaInfo(), p = q.plan;
    return `${profileCardHtml()}<div class="set-group"><div class="set-title">Tu plan</div><div class="card set-card">
        <div class="set-row"><span class="set-ic">${icon('layers', 18)}</span><div style="flex:1"><div class="set-main">${esc(t('Plan {name}', { name: t(p?.label ?? '') }))}</div><div class="set-sub" id="s-quota">${esc(quotaText())}</div></div></div>
        <div class="set-note" id="s-tiernote" ${q.tier === 'free' ? '' : 'hidden'}>${esc(ABOUT.freeTier)}</div>
      </div></div>
      <div class="set-group"><div class="set-title">Planes de pago</div><div class="card set-card">
        <div class="set-row"><span class="set-ic">${icon('gem', 18)}</span><div style="flex:1"><div class="set-main">Plus y Pro <span class="chip-soon">Próximamente</span></div><div class="set-sub">Muchas más conversaciones con la IA por día. Los gráficos, los mercados y las herramientas siguen gratis.</div></div></div>
        <button class="btn btn-primary btn-block" id="s-plans-open" style="margin-top:6px">Ver planes</button></div></div>
      <div class="set-group"><div class="set-title">Tengo un código</div><div class="card set-card">
        <div class="set-row"><div class="set-code-wrap"><input id="s-code" class="set-code" placeholder="FA-XXXX-XXXX" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" aria-label="${esc(t('Código'))}"><button class="btn btn-primary btn-sm" id="s-redeem">${esc(t('Canjear'))}</button></div></div>
        <div class="set-sub" id="s-code-msg" style="padding:0 2px 10px">Un código te da acceso a un plan (por ejemplo, si participás de las pruebas).</div>
      </div></div>`; };
  const masked = () => (key() ? `••••••••${key().slice(-4)}` : 'Sin clave');

  const probes: Probe[] = [
    { name: 'Yahoo Finance · precios', run: () => fetchChart('AAPL', '5d', '1d') },
    { name: 'Yahoo Finance · fundamentales', run: () => fetchInfo('AAPL') },
    { name: 'DolarAPI · cotizaciones', run: () => fetchDolares() },
    { name: 'ArgentinaDatos · riesgo país', run: () => fetchRiesgoPais() },
    { name: 'Google News · titulares', run: () => fetchHeadlines(undefined, 'ar', 3) },
    { name: 'alternative.me · miedo y codicia', run: () => fetchFearGreed() },
    // Con servidor, la clave de Gemini está en el servidor: el teléfono no puede (ni debe) consultar a Google, así que se chequea el servidor de FinAgent.
    isServerMode() ? { name: 'FinAgent AI · servidor', run: () => pingServer() } : { name: 'Google Gemini · modelos', run: () => ctx.models.discover(key(), true, true) },
  ];

  type Sec = 'account' | 'ai' | 'notify' | 'look' | 'privacy' | 'beta' | 'diag' | 'help';
  let sec: Sec | null = null;
  const TITLES: Record<Sec, string> = { account: 'Cuenta y plan', ai: 'Inteligencia artificial', notify: 'Notificaciones', look: 'Apariencia', privacy: 'Seguridad y privacidad', beta: 'Beta', diag: 'Estado de las fuentes', help: 'Ayuda y acerca de' };
  const nav = (id: Sec, ic: IconName, tone: string, sub: string) => `<button class="set-row set-nav" data-sec="${id}"><span class="set-ic tone-${tone}">${icon(ic, 18)}</span><div style="flex:1;text-align:left;min-width:0"><div class="set-main">${esc(t(TITLES[id]))}</div><div class="set-sub">${esc(sub)}</div></div><span class="set-chev">${icon('chevronRight', 18)}</span></button>`;
  const group = (title: string, body: string) => `<div class="set-group"><div class="set-title">${esc(t(title))}</div><div class="card set-card">${body}</div></div>`;

  function mainHtml(): string {
    const s = getSettings(), q = quotaInfo(), server = isServerMode();
    const id = ctx.models.active ?? ctx.models.pick();
    const themeName = { auto: t('Automático'), dark: t('Oscuro'), light: t('Claro') }[s.theme] ?? '';
    const prefs = notifyPrefsSummary();
    return `
      <div class="page-head"><div><div class="eyebrow">${esc(t('Tu cuenta y la app'))}</div><h1 class="title-xl">${esc(t('Ajustes'))}</h1></div></div>
      <div class="card prof set-hero"><div class="set-hero-logo">${logoSvg(52)}</div>
        <div style="flex:1;min-width:0"><div style="font-weight:750;font-size:18px" data-notrans>${esc(accountProfile()?.name ?? 'FinAgent')}${accountProfile()?.country ? ` ${flag(accountProfile()!.country!)}` : ''}</div>${accountProfile()?.username ? `<div class="muted" style="font-size:13px" data-notrans>@${esc(accountProfile()!.username!)}</div>` : ''}
          <div class="muted" style="font-size:13px">${server ? `${esc(t('Plan {name}', { name: t(q.plan?.label ?? '') }))} · <span id="s-quota-mini">${esc(quotaText())}</span>` : esc(t('todo en tu teléfono'))}</div></div></div>
      ${group('Tu cuenta', server ? nav('account', 'circleUser', 'brand', isSignedIn() ? t('Perfil, plan y códigos') : t('Creá tu cuenta o iniciá sesión')) : nav('ai', 'brain', 'brand', `${t('Modelo')}: ${id ? modelLabel(id) : 'Gemini'}`))}
      ${group('Preferencias', nav('notify', 'bell', 'amber', prefs) + nav('look', 'palette', 'violet', `${themeName} · ${LANGS.find((l) => l.id === getLang())!.native}`))}
      ${group('Privacidad', nav('privacy', 'shield', 'green', t('Tus datos, estadísticas y borrado')))}
      ${group('Más', (server ? nav('beta', 'flask', 'pink', t('Opiniones y funciones que querés')) : '') + nav('diag', 'serverCog', 'slate', t('Verificá que los datos respondan')) + nav('help', 'lifeBuoy', 'blue', t('Recorrido, introducción e información')))}
      <div class="set-foot muted">FinAgent ${VERSION} · ${esc(t(server ? 'beta cerrada' : 'todo en tu teléfono'))}</div>`;
  }

  function secHtml(x: Sec): string {
    const s = getSettings(), id = ctx.models.active ?? ctx.models.pick(), nChats = listChats().length, prof = loadProfile(), memCount = loadMemory().length;
    switch (x) {
      case 'account': return serverAccountHtml();
      case 'ai': return `<div class="set-group"><div class="card set-card">
        <div class="set-row"><span class="set-ic">${icon('layers', 18)}</span><div style="flex:1"><div class="set-main">Modelo</div><div class="set-sub">Automático: usa el mejor disponible y se actualiza solo</div></div><span class="val">${esc(id ? modelLabel(id) : 'Gemini')}</span></div>
        <button class="set-row" id="s-refresh"><span class="set-ic">${icon('refresh', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Buscar modelos nuevos</div></div></button>
        <div class="set-row"><span class="set-ic">${icon('keyRound', 18)}</span><div style="flex:1"><div class="set-main">Clave de Gemini</div><div class="set-sub num">${masked()}</div></div><button class="btn btn-ghost btn-sm" id="s-key">Cambiar</button></div></div></div>`;
      case 'notify': return notifySettingsHtml();
      case 'look': return `${group('Aspecto', `
        <div class="set-row set-stack"><div class="set-line"><span class="set-ic">${icon('moon', 18)}</span><div class="set-main" style="flex:1">Tema</div></div>
          <div class="seg seg-full" id="s-theme">${(['auto', 'dark', 'light'] as Theme[]).map((v) => `<button data-t="${v}" class="${s.theme === v ? 'on' : ''}">${{ auto: 'Auto', dark: 'Oscuro', light: 'Claro' }[v]}</button>`).join('')}</div></div>
        <div class="set-row set-stack"><div class="set-line"><span class="set-ic">${icon('sparkles', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Efectos visuales</div><div class="set-sub">Partículas y animaciones. "Ahorro" las apaga.</div></div></div>
          <div class="seg seg-full" id="s-fx">${(['auto', 'full', 'low'] as Fx[]).map((v) => `<button data-fx="${v}" class="${getFx() === v ? 'on' : ''}">${{ auto: 'Auto', full: 'Completo', low: 'Ahorro' }[v]}</button>`).join('')}</div></div>`)}
        ${group('Idioma y sonido', `
        <button class="set-row" id="s-lang"><span class="set-ic">${icon('globe', 18)}</span><div class="set-main" style="flex:1;text-align:left">Idioma</div><span class="val" data-notrans>${esc(LANGS.find((l) => l.id === getLang())!.native)}</span><span class="set-chev">${icon('chevronRight', 16)}</span></button>
        <label class="set-row" id="s-sound"><span class="set-ic">${icon('volume2', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Sonidos</div><div class="set-sub">Efecto de sonido al abrir la app</div></div><input type="checkbox" class="tgl" id="s-sound-t" ${soundOn() ? 'checked' : ''}></label>`)}`;
      case 'privacy': return `${isServerMode() ? group('Estadísticas', `<label class="set-row" id="s-analytics"><span class="set-ic">${icon('activity', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Ayudar a mejorar la beta'))}</div><div class="set-sub">${esc(t('Estadísticas de uso anónimas. Nunca incluyen lo que escribís ni tu plan.'))}</div></div><input type="checkbox" class="tgl" id="s-analytics-t" ${analyticsOn() ? 'checked' : ''}></label>`) : ''}
        ${group('Memoria', `<label class="set-row" id="s-memory"><span class="set-ic">${icon('brain', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Recordar lo que ya me explicó'))}</div><div class="set-sub">${esc(t(memCount ? 'Guarda en este teléfono lo que FinAgent te explicó de cada activo, para no repetírtelo en otros chats. Hoy recuerda {n}.' : 'Guarda en este teléfono lo que FinAgent te explicó de cada activo, para no repetírtelo en otros chats.', { n: memCount }))}</div></div><input type="checkbox" class="tgl" id="s-memory-t" ${memoryOn() ? 'checked' : ''}></label>${memCount ? `<button class="set-row" id="s-memory-clear"><span class="set-ic">${icon('trash', 18)}</span><div class="set-main" style="flex:1;text-align:left">${esc(t('Borrar la memoria'))}</div></button>` : ''}`)}
        ${group('Perfil de inversión', `<div class="set-row"><span class="set-ic">${icon('listChecks', 18)}</span><div style="flex:1;text-align:left;min-width:0"><div class="set-main">${esc(t(prof ? 'Perfil guardado en este teléfono' : 'Sin perfil guardado'))}</div><div class="set-sub">${esc(prof ? profileSummary(prof) : t('Se completa cuando preguntás si te conviene algo'))}</div></div>${prof ? `<button class="btn btn-ghost btn-sm" id="s-profile-reset">${esc(t('Borrar'))}</button>` : ''}</div>`)}
        ${group('Datos en este teléfono', `
        <button class="set-row" id="s-clear-chats"><span class="set-ic">${icon('messageSquare', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Borrar historial de chats</div><div class="set-sub">${nChats ? `${nChats} ${nChats === 1 ? 'chat guardado' : 'chats guardados'} en este teléfono` : 'No hay chats guardados'}</div></div></button>
        <button class="set-row" id="s-clear-w"><span class="set-ic">${icon('star', 18)}</span><div class="set-main" style="flex:1;text-align:left">Borrar favoritos</div></button>`)}
        ${group('Zona sensible', `
        ${isServerMode() ? `<button class="set-row danger" id="s-delete"><span class="set-ic">${icon('trash', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Eliminar mi cuenta y mis datos'))}</div><div class="set-sub">${esc(t('Borra tu cuenta y todo lo que guardamos de vos en el servidor'))}</div></div></button>` : ''}
        <button class="set-row danger" id="s-wipe"><span class="set-ic">${icon('logOut', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Cerrar sesión y borrar todo</div><div class="set-sub">Elimina tu clave y tus datos de este teléfono</div></div></button>`)}`;
      case 'beta': return group('Tu opinión', `
        <button class="set-row" id="s-feedback"><span class="set-ic">${icon('messageSquare', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Contanos qué falta o qué falló'))}</div><div class="set-sub">${esc(t('Tu opinión nos dice qué mejorar primero'))}</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>
        <button class="set-row" id="s-wishes"><span class="set-ic">${icon('gem', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">${esc(t('Qué te gustaría que sumemos'))}</div><div class="set-sub">${esc(t('Votá las funciones que más te servirían'))}</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>`);
      case 'diag': return `<div class="set-group"><div class="set-title" style="display:flex;justify-content:space-between;align-items:center">${esc(t('Fuentes de datos'))} <button class="link-btn" id="s-probe">Verificar</button></div>
        <div class="card set-card" id="s-sources">${probes.map((p, i) => `<div class="set-row src" data-i="${i}"><span class="sdot"></span><div class="set-main" style="flex:1;font-weight:550">${esc(p.name)}</div><span class="muted src-res" style="font-size:12px">sin verificar</span></div>`).join('')}</div></div>`;
      case 'help': return group('Aprender a usarla', `
        <button class="set-row" id="s-tour"><span class="set-ic">${icon('sparkles', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Repetir recorrido interactivo</div><div class="set-sub">Te muestra de nuevo qué hay en el inicio</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>
        <button class="set-row" id="s-intro"><span class="set-ic">${icon('arrowUpRight', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Ver la introducción otra vez</div><div class="set-sub">El recorrido por las funciones de la app</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>`)
        + group('FinAgent', `<button class="set-row" id="s-about"><span class="set-ic">${icon('info', 18)}</span><div style="flex:1;text-align:left"><div class="set-main">Acerca de FinAgent</div><div class="set-sub">Cómo funciona, qué hay detrás, privacidad y límites</div></div><span class="set-chev">${icon('chevronRight', 16)}</span></button>`);
    }
  }

  function render(dir: 'in' | 'out' | null = null) {
    el.innerHTML = sec
      ? `<div class="set-page${dir === 'in' ? ' slide-in' : ''}"><div class="set-bar"><button class="set-back" id="s-back" aria-label="${esc(t('Volver'))}">${icon('chevronLeft', 22)}</button><h1 class="set-bar-t">${esc(t(TITLES[sec]))}</h1></div>${secHtml(sec)}</div>`
      : `<div class="set-page${dir === 'out' ? ' slide-back' : ''}">${mainHtml()}</div>`;
    bind();
    if (isServerMode() && sec === 'account' && !accountsAvailable()) void fetchServerFlags().then((f) => { if (f.accounts && sec === 'account') render(); });
    if (isServerMode() && (!sec || sec === 'account')) {
      void fetchMe().then(() => {
        const q = quotaInfo(), set = (sel: string, v: string) => { const n = el.querySelector(sel); if (n) n.textContent = v; };
        set('#s-quota', quotaText()); set('#s-quota-mini', quotaText());
        const note = el.querySelector<HTMLElement>('#s-tiernote'); if (note) note.hidden = q.tier !== 'free';
      }).catch(() => {});
    }
  }
  function open(x: Sec) { sec = x; render('in'); el.scrollIntoView?.({ block: 'start' }); window.scrollTo?.(0, 0); }
  function back(): boolean { if (!sec) return false; sec = null; render('out'); return true; }

  /** Vuelve a mostrar la introducción (se reinicia la app para que arranque limpia). */
  function replayIntro() { try { localStorage.removeItem('finagent.intro.v1'); } catch { /* sin almacenamiento */ } location.reload(); }

  function changeKey() {
    const c = h('div');
    c.innerHTML = `<h3 style="font-size:19px;font-weight:750">Cambiar clave de Gemini</h3><p class="muted" style="margin:6px 0 14px;font-size:13.5px">Pegá la nueva clave. Se verifica antes de guardarla.</p>
      <div class="onb-field"><span class="muted">${icon('keyRound', 18)}</span><input id="k-in" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Nueva clave" /></div>
      <div id="k-err" class="error-box hide" style="margin-top:12px"></div>
      <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" id="k-cancel" style="flex:1">Cancelar</button><button class="btn btn-primary" id="k-ok" style="flex:1">Guardar</button></div>`;
    const close = openSheet(c);
    const err = $('#k-err', c);
    $('#k-cancel', c).onclick = close;
    $('#k-ok', c).onclick = async () => {
      const v = $<HTMLInputElement>('#k-in', c).value.trim();
      const ok = $<HTMLButtonElement>('#k-ok', c);
      if (v.length < 20) { err.textContent = 'La clave parece incompleta.'; err.classList.remove('hide'); return; }
      ok.disabled = true; ok.innerHTML = '<span class="spin"></span>';
      try { ctx.models.invalidate(); await ctx.models.discover(v, true, true); saveSettings({ apiKey: v }); close(); toast('Clave actualizada'); render(); }
      catch (e) { ok.disabled = false; ok.textContent = 'Guardar'; err.textContent = e instanceof GeminiError && e.kind === 'invalid_key' ? 'Esa clave no es válida.' : 'No pude conectarme para verificarla.'; err.classList.remove('hide'); }
    };
  }

  async function probeAll() {
    const btn = $<HTMLButtonElement>('#s-probe', el);
    btn.disabled = true; btn.textContent = 'Verificando…';
    for (let i = 0; i < probes.length; i++) {
      const row = $(`.src[data-i="${i}"]`, el), res = $('.src-res', row), dot = $('.sdot', row);
      dot.className = 'sdot wait'; res.textContent = '…';
      const t0 = performance.now();
      try { await probes[i].run(); dot.className = 'sdot ok'; res.textContent = `${Math.round(performance.now() - t0)} ms`; res.className = 'src-res up'; }
      catch (e: any) { dot.className = 'sdot bad'; res.textContent = String(e?.message ?? 'error').slice(0, 48); res.className = 'src-res down'; }
    }
    btn.disabled = false; btn.textContent = 'Verificar';
  }

  function bind() {
    const on = (sel: string, fn: (e: Event) => void, ev = 'click') => el.querySelector<HTMLElement>(sel)?.addEventListener(ev, fn);
    el.querySelectorAll<HTMLElement>('[data-sec]').forEach((b) => { b.onclick = () => open(b.dataset.sec as Sec); });
    on('#s-back', () => back());
    on('#s-memory-t', (e) => { setMemoryOn((e.target as HTMLInputElement).checked); render(); }, 'change');
    on('#s-memory-clear', async () => { if (await confirmSheet({ title: t('¿Borrar la memoria?'), text: t('FinAgent va a olvidar lo que ya te explicó de cada activo. Tus chats no se borran.'), confirm: t('Borrar'), danger: true })) { clearMemory(); toast(t('Memoria borrada')); render(); } });
    on('#s-profile-reset', async () => { if (await confirmSheet({ title: t('¿Borrar tu perfil de inversión?'), text: t('La próxima vez que preguntes si te conviene algo, FinAgent te va a volver a preguntar.'), confirm: t('Borrar'), danger: true })) { clearProfile(); toast(t('Perfil borrado')); render(); } });
    const refreshBtn = el.querySelector<HTMLElement>('#s-refresh');
    if (refreshBtn) refreshBtn.onclick = async () => {
      try { const chain = await ctx.models.discover(key(), true, true); toast(t('Usando {m}', { m: modelLabel(chain[0]) })); render(); }
      catch { toast('No pude consultar los modelos ahora'); }
    };
    const keyBtn = el.querySelector<HTMLElement>('#s-key');
    if (keyBtn) keyBtn.onclick = changeKey;
    on('#s-lang', () => actionSheet(t('Idioma'), LANGS.map((l) => ({ label: l.native, run: () => { if (l.id !== getLang()) { track('setting', { key: 'lang', value: l.id }); setLang(l.id); location.reload(); } } }))));
    on('#s-sound-t', (e) => { const on = (e.target as HTMLInputElement).checked; setSound(on); track('setting', { key: 'sound', value: on ? 'on' : 'off' }); }, 'change');
    const an = el.querySelector<HTMLInputElement>('#s-analytics-t');
    if (an) an.onchange = () => { void setAnalytics(an.checked); if (an.checked) track('setting', { key: 'analytics', value: 'on' }); };         // al apagarlas se borra todo lo pendiente y se le avisa al servidor
    el.querySelector<HTMLElement>('#s-feedback')?.addEventListener('click', openFeedback);
    el.querySelector<HTMLElement>('#s-wishes')?.addEventListener('click', openWishlist);
    on('#s-about', () => openAbout({ version: VERSION, onReplayIntro: replayIntro }));
    on('#s-intro', replayIntro);
    const afterAuth = () => { void fetchMe().catch(() => {}).finally(() => render()); render(); };
    on('#s-acc-register', () => openAuth({ start: 'register', onDone: afterAuth }));
    on('#s-acc-login', () => openAuth({ start: 'login', onDone: afterAuth }));
    on('#s-acc-complete', () => openAuth({ start: 'complete', profile: accountProfile(), suggestName: googleSuggestedName(), onDone: afterAuth }));
    on('#s-acc-edit', () => openAuth({ start: 'edit', profile: accountProfile(), onDone: afterAuth }));
    on('#s-acc-recovery', () => openAuth({ start: 'recovery-new', profile: accountProfile(), onDone: afterAuth }));
    on('#s-acc-password', () => openAuth({ start: 'password', profile: accountProfile(), onDone: afterAuth }));
    on('#s-acc-verify', async () => { try { const m = await resendVerification(); if (m !== 'sent') { toast(t('No pude mandar el correo. Intentá más tarde.')); return; } openAuth({ start: 'verify', onDone: afterAuth }); } catch (e) { toast(e instanceof AccountError ? accountMessage(e) : t('No pude mandar el correo. Intentá más tarde.')); } });
    on('#s-acc-logout', async () => {
      if (!(await confirmSheet({ title: t('¿Cerrar sesión?'), text: t('Vas a seguir usando FinAgent como invitado en este teléfono. Para volver a tu cuenta, iniciá sesión.'), confirm: t('Cerrar sesión') }))) return;
      signOut(); toast(t('Sesión cerrada')); void fetchMe().catch(() => {}).finally(() => render()); render();
    });
    const googleBtn = el.querySelector<HTMLElement>('#s-google');
    if (googleBtn) googleBtn.onclick = async () => { try { await signInWithGoogle(); toast(t('Listo: tu cuenta quedó vinculada a Google.')); render(); if (!accountProfile()?.complete) openAuth({ start: 'complete', profile: accountProfile(), suggestName: googleSuggestedName(), onDone: afterAuth }); } catch (e) { toast(e instanceof GoogleError ? googleMessage(e) : t('No pude iniciar sesión con Google. Intentá de nuevo en un momento.')); } };
    const plansBtn = el.querySelector<HTMLElement>('#s-plans-open');
    if (plansBtn) plansBtn.onclick = () => void openPlans();
    const codeIn = el.querySelector<HTMLInputElement>('#s-code');
    if (codeIn) codeIn.oninput = () => {
      const caret = codeIn.selectionStart ?? codeIn.value.length, before = codeIn.value.slice(0, caret).replace(/[^A-Za-z0-9]/g, '').length;
      const v = formatCode(codeIn.value); codeIn.value = v;
      let pos = 0, n = 0; while (pos < v.length && n < before) { if (/[A-Z0-9]/.test(v[pos])) n++; pos++; }
      if (pos < v.length && v[pos] === '-' && n === before && before > 0) pos++;
      try { codeIn.setSelectionRange(pos, pos); } catch { /* algunos teclados no lo permiten */ }
      codeIn.classList.toggle('ok', isCodeShape(v));
    };
    const redeemBtn = el.querySelector<HTMLButtonElement>('#s-redeem');
    if (redeemBtn) redeemBtn.onclick = async () => {
      const input = $<HTMLInputElement>('#s-code', el), msg = $('#s-code-msg', el), code = normalizeCode(input.value);
      if (!isCodeShape(code)) { msg.textContent = t('Revisá el código: tiene el formato FA-XXXX-XXXX.'); return; }
      redeemBtn.disabled = true; redeemBtn.innerHTML = '<span class="spin"></span>';
      try {
        const r = await redeemPlanCode(code);
        input.value = ''; input.classList.remove('ok');
        if (r.unchanged) msg.textContent = t('Tu plan ya incluye eso.');
        else {
          const p = t(r.plan.label);
          msg.textContent = t('¡Listo! Ahora tenés el plan {p}.', { p });
          await celebrate({ badge: t('Código canjeado'), title: t('¡Felicitaciones!'), icon: r.plan.id === 'pro' ? 'crown' : 'gem',
            text: t('Canjeaste oficialmente tu código de tester para el plan {p}. Ya tenés {n} conversaciones por día con la IA.', { p, n: r.plan.dailyLimit }), cta: t('Empezar a usarlo') });
          render();
        }
      } catch (e) { msg.textContent = e instanceof PlanCodeError ? planCodeMessage(e) : t('No pude validar el código.'); }
      finally { redeemBtn.disabled = false; redeemBtn.textContent = t('Canjear'); }
    };
    on('#s-theme', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return;
      saveSettings({ theme: b.dataset.t as Theme }); track('setting', { key: 'theme', value: b.dataset.t as Theme });
      $('#s-theme', el).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
    if (sec === 'notify') bindNotifySettings(el, () => render());
    on('#s-tour', () => { void startHomeTour({ force: true }); });
    on('#s-fx', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return;
      setFx(b.dataset.fx as Fx);
      $('#s-fx', el).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
    on('#s-probe', () => void probeAll());
    on('#s-clear-chats', async () => {
      if (!listChats().length) { toast('No hay chats para borrar'); return; }
      if (await confirmSheet({ title: '¿Borrar todo el historial de chats?', text: 'Se eliminan todas tus conversaciones de este teléfono. No se puede deshacer.', confirm: 'Borrar', danger: true })) { deleteAllChats(); toast('Historial borrado'); render(); }
    });
    on('#s-clear-w', async () => { if (await confirmSheet({ title: '¿Borrar todos tus favoritos?', confirm: 'Borrar', danger: true })) { clearWatchlist(); toast('Favoritos borrados'); } });
    const del = el.querySelector<HTMLElement>('#s-delete');
    if (del) del.onclick = async () => {
      if (!(await confirmSheet({ title: t('¿Eliminar tu cuenta y tus datos?'), text: t('Se borran tu cuenta y todo lo que guardamos de vos en el servidor (uso, estadísticas, comentarios y votos), y los datos de este teléfono. No se puede deshacer.'), confirm: t('Eliminar todo'), danger: true }))) return;
      try { await deleteAccount(); ctx.logout(); } catch { toast(t('No pude eliminar la cuenta ahora. Revisá tu conexión e intentá de nuevo.')); }     // si falla, no se borra nada del teléfono: se puede reintentar
    };
    on('#s-wipe', async () => {
      if (await confirmSheet({ title: '¿Cerrar sesión y borrar todo?', text: isServerMode() ? 'Se eliminan tu sesión, tus favoritos y todos tus chats de este teléfono. No se puede deshacer.' : 'Se eliminan tu clave, tus favoritos y todos tus chats de este teléfono. No se puede deshacer.', confirm: 'Borrar todo', danger: true })) ctx.logout();
    });
  }

  render();
  return { el, onShow: () => render(), back };
}
