// Asistente: chats guardados como en ChatGPT/Claude/Gemini. Cada chat tiene su historial, su título automático y su
// propio contexto; una respuesta en curso sigue aunque cambies de chat o de pestaña.
import { canSpeak, isSpeaking, pickFile, prepareFile, speak, stopSpeaking, wrapAttachment, AttachError, type Attachment } from '../attach';
import { canDictate, nativeVoice, startDictation, type Dictation, type DictationResult } from '../voice';
import { AbortedError, FinancialAgent, GeminiError, type AgentResult } from '../agent';
import { ABOUT } from '../about';
import { maybeUpsellCard } from '../ui/upsell';
import { noteAnswer } from '../upsell';
import { openPlans } from './plans';
import { AccessDeniedError, busyMessage, fetchMe, isServerMode, sendFeedback, LimitError, limitMessage, quotaInfo, ServerBusyError, SessionError, signOut, subscribeQuota, transport } from '../server';
import { chatExists, createChat, emptyData, getMeta, loadChat, newId, renameChat, saveChat, setAutoTitle, setUnread, subscribeChats,
  traceOf, uiOf, type ChatData, type ChatMeta, type StoredMsg, type TraceItem } from '../chats';
import type { Ctx, TabId, View } from '../ctx';
import { mountParticles } from '../ui/particles';
import { decorateFigures } from '../ui/figures';
import { revealText } from '../ui/reveal';
import { firstName } from '../persona';
import { renderMarkdown } from '../markdown';
import { modelLabel } from '../models';
import { getSettings, subscribe } from '../store';
import { aiTitle, fallbackTitle } from '../titles';
import { $, esc, h, openUrl, toast } from '../ui/dom';
import { markSvg } from '../ui/logo';
import { icon, type IconName } from '../ui/icons';
import { actionSheet, openSheet, promptSheet } from '../ui/sheet';
import { mediaConsent } from './mediaConsent';
import { renderRich, type Rich } from './cards';
import { openHistory } from './history';
import { profileDock } from './profileCard';
import { isAdviceQuestion, loadProfile, profileLine, profileMessage, saveProfile } from '../profile';
import { analyticsOn, track } from '../analytics';
import { RATE_REASONS, REPORT_REASONS } from '../betaTexts';
import { tierOf } from '../tiers';
import { VERSION } from '../version';
import { AI_TOOLS, lenBucket } from '../telemetry';
import { locale, t, t as tx } from '../i18n'; // tx: dentro de algunos manejadores la letra t es otra cosa (el elemento tocado o un paso de herramienta)

export interface ChatView extends View { ask(prompt: string, label?: string, src?: 'asset' | 'market'): void }

const SUGGESTIONS: Array<{ ic: IconName; title: string; sub: string; prompt: string }> = [
  { ic: 'activity', title: 'Resumen del mercado', sub: 'Índices, movimientos y titulares', prompt: 'Hacé un resumen de cómo está el mercado hoy en el mundo: los principales índices de EE.UU., Europa y Asia, qué se mueve más y qué narrativa hay en los medios.' },
  { ic: 'globe', title: 'Comparar mercados del mundo', sub: 'S&P 500, DAX, Nikkei y Bovespa', prompt: 'Compará el rendimiento de los últimos 6 meses del S&P 500, el DAX, el Nikkei 225 y el Bovespa. ¿Cuál rindió más y cuál fue más volátil?' },
  { ic: 'lineChart', title: 'Técnico de AAPL', sub: 'RSI, medias y soportes', prompt: '¿Cuál es el estado técnico de AAPL? Mostrame RSI, medias móviles y qué señales hay.' },
  { ic: 'bitcoin', title: 'Bitcoin y cripto', sub: 'Tendencia, RSI y sentimiento', prompt: '¿Cómo está Bitcoin? Mostrame su estado técnico, su rendimiento reciente y el sentimiento del mercado cripto.' },
  { ic: 'layers', title: 'Comparar KO vs PEP', sub: 'Valuación, deuda y rendimiento', prompt: 'Compará KO y PEP: valuación, dividendos, deuda y rendimiento del último año. ¿Cuál tiene mejor perfil y qué riesgos tiene cada una?' },
  { ic: 'landmark', title: 'Dólar y riesgo país', sub: 'Argentina: brecha, MEP, CCL e inflación', prompt: '¿Cómo están el dólar, la brecha y el riesgo país hoy? ¿Qué te dice eso del momento de Argentina?' },
];

const who = (bad = false) => `<div class="ai-who"><span class="ai-av ${bad ? 'bad' : ''}">${bad ? icon('warn', 14) : markSvg(10, 'currentColor')}</span><b>FinAgent</b></div>`;

const LABELS: Record<string, (a: any) => string> = {
  search_ticker: (a) => t('Buscando "{q}"', { q: a.query ?? '' }), get_quote: (a) => t('Cotización de {s}', { s: a.ticker }), get_fundamentals: (a) => t('Fundamentales de {s}', { s: a.ticker }),
  get_financials: (a) => t('Estados contables de {s}', { s: a.ticker }), get_technicals: (a) => t('Análisis técnico de {s}', { s: a.ticker }), get_news: (a) => t('Noticias de {s}', { s: a.ticker }),
  compare_assets: (a) => t('Comparando {s}', { s: (a.tickers ?? []).join(', ') }), screen_assets: () => t('Filtrando activos'), calculate: () => t('Calculando'),
  get_market_overview: () => t('Panorama de mercado'), get_movers: () => t('Rankings del día'), get_argentina_macro: () => t('Dólar, brecha y riesgo país'),
  get_performance: (a) => t('Rendimiento y riesgo de {s}', { s: a.ticker }),
  get_headlines: (a) => `${t('Titulares de medios')}${a.topic ? `: ${a.topic}` : ''}`,
};
const labelFor = (name: string, args: any) => (LABELS[name] ?? (() => name))(args ?? {});

function traceHtml(items: TraceItem[]): string {
  if (!items.length) return '';
  const rows = items.map((t) => {
    const body = t.ok
      ? `<div>${esc(tx('Fuente: {s}', { s: tx(t.source ?? 'n/d') }))}</div><div>${esc(tx('Dato al: {a} · consultado: {c}', { a: t.asOf ?? 'n/d', c: t.fetchedAt ?? '' }))}</div>${(t.notes ?? []).map((n) => `<div>ℹ️ ${esc(tx(n))}</div>`).join('')}`
      : `<div class="down">${esc(t.error)}</div>`;
    return `<div class="trace-item"><b>${esc(labelFor(t.name, t.args))}</b>${body}</div>`;
  });
  return `<details class="trace"><summary>${icon('shield', 14)} ${tx('Fuentes y cálculos')} (${items.length})</summary>${rows.join('')}</details>`;
}

async function copyText(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* sin portapapeles */ }
    ta.remove();
  }
  toast('Copiado');
}

interface Session { id: string | null; meta: ChatMeta | null; data: ChatData }
interface Step { key: string; label: string; state: 'run' | 'ok' | 'bad' }
interface Run { chatId: string; agent: FinancialAgent; steps: Step[]; status: string; el: HTMLElement | null }

export function createChatView(ctx: Ctx): ChatView {
  const el = h('div', { class: 'view chat-view' });
  el.innerHTML = `
    <div class="chat-head">
      <button class="icon-btn" id="c-hist" aria-label="Historial de chats">${icon('menu', 20)}</button>
      <button class="chat-title" id="c-title" aria-label="Renombrar chat"><span class="t" id="c-title-t" data-notrans>Nuevo chat</span>
        <span class="model-chip" id="c-model"><span class="t">Gemini · automático</span></span></button>
      <button class="icon-btn" id="c-new" aria-label="Nuevo chat">${icon('squarePen', 20)}</button>
    </div>
    <div class="chat-scroll" id="c-scroll"></div>
    <div class="attach-chip hide" id="c-chip"></div>
    <div class="dict hide" id="c-dict" role="status" aria-live="polite"></div>
    <form class="composer" id="c-form" autocomplete="off">
      <button class="tool" id="c-clip" type="button" aria-label="Adjuntar un archivo o una captura">${icon('paperclip', 20)}</button>
      <textarea id="c-in" rows="1" placeholder="Preguntale algo a FinAgent AI…" enterkeyhint="send"></textarea>
      <button class="tool" id="c-mic" type="button" aria-label="Dictar con la voz">${icon('mic', 20)}</button>
      <button class="send" id="c-send" type="submit" aria-label="Enviar" disabled>${icon('arrowUp', 20)}</button>
    </form>`;
  const scroll = $('#c-scroll', el), input = $<HTMLTextAreaElement>('#c-in', el), send = $<HTMLButtonElement>('#c-send', el), form = $<HTMLFormElement>('#c-form', el);
  const titleBtn = $('#c-title', el), titleText = $('#c-title-t', el);
  const clip = $<HTMLButtonElement>('#c-clip', el), mic = $<HTMLButtonElement>('#c-mic', el), chip = $('#c-chip', el);
  let attach: Attachment | null = null;
  let profileAsked = false, dock: HTMLElement | null = null;   // cuestionario de perfil (ver askProfile)
  let dict: Dictation | null = null, finishing = false, dictCancelled = false, dictTimer = 0;
  const dictEl = $('#c-dict', el);
  let draftAgent: FinancialAgent | null = null;       // agente de un chat que todavía no existe (para dictar antes de enviar la primera pregunta)
  if (!canDictate()) mic.classList.add('hide');
  function paintChip() {
    chip.classList.toggle('hide', !attach);
    chip.innerHTML = attach ? `${icon('paperclip', 14)}<span class="n" data-notrans>${esc(attach.name)}</span><button type="button" aria-label="${esc(t('Quitar adjunto'))}" id="c-chip-x">${icon('x', 14)}</button>` : '';
    chip.querySelector('#c-chip-x')?.addEventListener('click', () => { attach = null; paintChip(); updateSend(); });
    updateSend();
  }

  const fresh = (): Session => ({ id: null, meta: null, data: emptyData() });
  let cur: Session = fresh();
  const agents = new Map<string, FinancialAgent>();   // un agente (con su contexto) por chat
  const runs = new Map<string, Run>();                // respuestas en curso, por chat
  let riches: Rich[] = [];
  let lastKey = getSettings().apiKey;

  const isCurrent = (id: string) => cur.id === id;
  const running = () => !!cur.id && runs.has(cur.id);
  const toBottom = () => requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
  const dataOf = (id: string): ChatData => (isCurrent(id) ? cur.data : loadChat(id) ?? emptyData());

  function updateSend() {
    const r = running();
    send.classList.toggle('stop', r);
    send.setAttribute('aria-label', r ? 'Detener' : 'Enviar');
    send.innerHTML = icon(r ? 'square' : 'arrowUp', r ? 16 : 20, r);
    send.disabled = !r && !input.value.trim() && !attach;
  }
  const setModelChip = () => {
    if (isServerMode()) { const q = quotaInfo(), r = q.remaining, label = q.plan?.label ? t('Plan {name}', { name: t(q.plan.label) }) : 'FinAgent'; $('#c-model .t', el).textContent = r ? `${label} · ${r.day === 1 ? t('te queda 1 conversación hoy') : t('te quedan {n} conversaciones hoy', { n: r.day })}` : label; refreshPlanBanner(); return; }
    const id = ctx.models.active ?? ctx.models.pick();
    $('#c-model .t', el).textContent = id ? t('{m} · automático', { m: modelLabel(id) }) : t('Gemini · automático');
  };
  function refreshHeader() {
    cur.meta = cur.id ? getMeta(cur.id) : null;
    const t = cur.meta?.title ?? 'Nuevo chat';
    if (titleText.textContent !== t) { titleText.textContent = t; titleBtn.classList.remove('flash'); void titleBtn.offsetWidth; titleBtn.classList.add('flash'); }
    titleBtn.toggleAttribute('disabled', !cur.id);
  }

  function agentFor(chatId: string): FinancialAgent {
    let a = agents.get(chatId);
    if (!a) {
      a = new FinancialAgent({ apiKey: getSettings().apiKey, models: ctx.models, transport: isServerMode() ? transport : undefined }); // con servidor no hay clave
      const d = dataOf(chatId);
      a.restore(d.history, d.numbers);
      agents.set(chatId, a);
    }
    return a;
  }

  // ------------------------------------------------------------ dibujo de mensajes
  const destroyRiches = () => { riches.forEach((r) => r.destroy?.()); riches = []; };

  /** Aviso en el chat vacío (modo servidor): qué plan tenés, qué modelo usa y cuántas conversaciones por día, con acceso a los planes. */
  function planBannerHtml(): string {
    const q = quotaInfo(), p = q.plan;
    if (!p) return '';
    return `<div class="plan-banner" id="c-plan"><div><b>${esc(t('Plan {name}', { name: t(p.label) }))}</b> · ${esc(t('{n} conversaciones por día', { n: p.dailyLimit }))}</div>` +
      (p.id === 'free' ? `<div class="plan-sub">Los planes de pago (próximamente) tendrán más conversaciones por día. <button class="link-btn" data-plans="1">Ver planes</button></div>` : '') +
      (q.tier === 'free' ? `<div class="plan-sub">${esc(ABOUT.freeTier)}</div>` : '') + `</div>`;
  }
  function refreshPlanBanner() {
    const old = scroll.querySelector<HTMLElement>('#c-plan');
    if (!old) return;
    const t = document.createElement('div'); t.innerHTML = planBannerHtml();
    if (t.firstElementChild) old.replaceWith(t.firstElementChild); else old.remove();
  }

  function showEmpty() {
    destroyRiches();
    scroll.innerHTML = '';
    const e = h('div', { class: 'chat-empty' });
    e.innerHTML = `<div class="ce-eyebrow" data-notrans>${firstName() ? esc(t('Hola, {name}', { name: firstName() })) : 'FinAgent'}</div>
      <h2>¿Qué querés saber<br>del mercado?</h2>
      <p class="ce-sub">Pregunto a los datos reales, verifico cada cifra y te muestro de dónde salió.</p>
      ${isServerMode() ? planBannerHtml() : ''}
      <div class="sugg">${SUGGESTIONS.map((s, i) => `<button class="sug" data-i="${i}"><span style="flex:1;text-align:left"><b>${esc(s.title)}</b><span class="muted">${esc(s.sub)}</span></span>${icon('arrowUpRight', 15)}</button>`).join('')}</div>`;
    scroll.append(e);
    mountParticles(e, { link: true, count: 38 });
  }

  const userEl = (m: StoredMsg) => h('div', { class: 'm-user', attrs: { 'data-mid': m.id } }, h('div', { class: 'bubble', text: m.text }));

  function aiEl(m: StoredMsg, fresh = false): HTMLElement {
    const box = h('div', { class: 'm-ai', attrs: { 'data-mid': m.id } });
    box.innerHTML = `${who()}<div class="ai-body"></div>`;
    const body = $('.ai-body', box);
    for (const ui of m.ui ?? []) { const r = renderRich(ui, ctx); if (r) { body.append(r.el); riches.push(r); } }
    const md = h('div', { class: 'md', html: renderMarkdown(m.text) });
    decorateFigures(md);
    body.append(md);
    const v = m.verification;
    let pills = '';
    // Nunca se muestran cifras sin respaldo: el agente las quita antes de responder y acá solo se avisa cuántas fueron.
    if (v && v.ok && v.checked > 0) pills += `<span class="vpill ok">${icon('shield', 13)} ${tx(v.checked === 1 ? '1 cifra verificada con datos' : '{n} cifras verificadas con datos', { n: v.checked })}</span>`;
    if (v && !v.ok) pills += `<span class="vpill warn">${icon('warn', 13)} Algunas cifras no se pudieron verificar</span>`; // chats guardados con versiones anteriores
    const nr = m.flags?.redacted ?? 0;
    if (nr) pills += `<span class="vpill">${icon('info', 13)} ${tx(nr === 1 ? 'Quité 1 cifra que no pude respaldar con datos' : 'Quité {n} cifras que no pude respaldar con datos', { n: nr })}</span>`;
    if (m.flags?.corrected) pills += `<span class="vpill">${icon('check', 13)} corregida tras verificar</span>`;
    if (m.flags?.truncated) pills += `<span class="vpill warn">${icon('clock', 13)} respuesta parcial</span>`;
    body.append(h('div', { class: 'ai-foot', html: `<div class="vrow">${pills}</div>
      <div class="msg-actions"><button class="act-btn" data-act="copy" aria-label="Copiar respuesta">${icon('copy', 15)}<span>Copiar</span></button>
        ${canSpeak() ? `<button class="act-btn" data-act="speak" aria-label="${esc(t('Escuchar la respuesta'))}">${icon('volume2', 15)}<span>${esc(t('Escuchar'))}</span></button>` : ''}
        <button class="act-btn regen hide" data-act="regen" aria-label="Regenerar respuesta">${icon('rotateCcw', 15)}<span>Regenerar</span></button>
        ${isServerMode() ? (m.reported ? `<span class="muted rep-done">${esc(t('Reportada'))}</span>` : `<button class="act-btn" data-act="report" aria-label="${esc(t('Reportar respuesta'))}">${icon('flag', 15)}<span>${esc(t('Reportar'))}</span></button>`) : ''}
        ${analyticsOn() ? `<span class="rate-box">${m.rated ? `<span class="muted">${esc(t('Gracias por avisar'))}</span>` : `<button class="act-btn" data-act="up" aria-label="${esc(t('Útil'))}">${icon('thumbsUp', 15)}</button><button class="act-btn" data-act="down" aria-label="${esc(t('No útil'))}">${icon('thumbsDown', 15)}</button>`}</span>` : ''}</div>
      ${traceHtml(m.trace ?? [])}<div class="disc">Contenido informativo. No es asesoramiento financiero.</div>` }));
    if (fresh) revealText(md, [...body.querySelectorAll<HTMLElement>('.ai-foot')]);
    return box;
  }

  function errEl(m: StoredMsg): HTMLElement {
    const box = h('div', { class: 'm-ai', attrs: { 'data-mid': m.id } });
    const action = m.errKind === 'invalid_key' ? `<button class="btn btn-ghost btn-sm" data-go="settings">Cambiar clave</button>`
      : m.errKind === 'limit' ? `<button class="btn btn-ghost btn-sm" data-go="market">Ver mercados</button> <button class="btn btn-ghost btn-sm" data-plans="1">Ver planes</button>`
      : m.errKind === 'session' ? `<button class="btn btn-ghost btn-sm" data-signout="1">Reiniciar sesión</button>`
      : m.retry && m.errKind !== 'unavailable' ? `<button class="btn btn-ghost btn-sm" data-retry="1">Reintentar</button>` : '';
    box.innerHTML = `${who(m.errKind !== 'stopped')}<div class="ai-body"><div class="err-bubble${m.errKind === 'stopped' ? ' soft' : ''}">${esc(m.text)}${action ? `<div style="margin-top:10px">${action}</div>` : ''}</div></div>`;
    return box;
  }

  function appendMsg(m: StoredMsg, fresh = false) {
    scroll.querySelector('.chat-empty')?.remove();
    const before = riches.length;
    const node = m.role === 'user' ? userEl(m) : m.role === 'ai' ? aiEl(m, fresh) : errEl(m);
    scroll.append(node);
    // Solo se "montan" los gráficos de ESTE mensaje: antes cada mensaje volvía a montar los de todos los anteriores (gráficos duplicados al reabrir un chat largo)
    const mine = riches.slice(before);
    if (m.role === 'ai' && mine.length) requestAnimationFrame(() => mine.forEach((r) => r.mount?.()));
  }

  /** "Regenerar" solo en la última respuesta, y solo si no hay otra en curso. */
  function refreshActions() {
    scroll.querySelectorAll('.regen').forEach((b) => b.classList.add('hide'));
    const last = cur.data.messages[cur.data.messages.length - 1];
    if (last?.role === 'ai' && !running()) scroll.querySelector(`[data-mid="${last.id}"] .regen`)?.classList.remove('hide');
  }

  function paintWorking(run: Run) {
    if (!run.el) return;
    run.el.innerHTML = `${who()}<div class="ai-body"><div class="think"><span class="dots"><i></i><i></i><i></i></span><span>${esc(run.status)}</span></div>
      <div class="steps">${run.steps.map((s) => `<div class="step ${s.state === 'run' ? '' : s.state}">${s.state === 'run' ? '<span class="sp"></span>' : `<span class="sd">${icon(s.state === 'ok' ? 'check' : 'warn', 13)}</span>`}<span>${esc(s.label)}</span></div>`).join('')}</div></div>`;
    if (isCurrent(run.chatId)) toBottom();
  }
  function mountWorking(run: Run) {
    run.el = h('div', { class: 'm-ai working' });
    scroll.append(run.el);
    paintWorking(run);
  }

  function renderChat() {
    closeDock();
    destroyRiches();
    scroll.innerHTML = '';
    if (!cur.data.messages.length && !running()) { showEmpty(); }
    else {
      cur.data.messages.forEach((m) => appendMsg(m));
      const run = cur.id ? runs.get(cur.id) : undefined;
      if (run) mountWorking(run);
    }
    refreshActions();
    toBottom();
  }

  // ------------------------------------------------------------ chats: nuevo / abrir / eliminar
  function newChat() {
    cur = fresh();
    renderChat(); refreshHeader(); updateSend();
  }
  function openChat(id: string) {
    const meta = getMeta(id);
    if (!meta) { newChat(); return; }
    cur = { id, meta, data: loadChat(id) ?? emptyData() };
    setUnread(id, false);
    renderChat(); refreshHeader(); updateSend();
  }
  function onDeleted(id: string) {
    agents.get(id)?.abort();
    agents.delete(id); runs.delete(id);
    if (isCurrent(id)) newChat();
  }
  function ensureChat(prompt: string): string {
    if (cur.id) return cur.id;
    const meta = createChat(fallbackTitle(prompt)); // título provisorio; la IA lo reemplaza tras la primera respuesta
    cur = { id: meta.id, meta, data: emptyData() };
    refreshHeader();
    return meta.id;
  }

  // ------------------------------------------------------------ enviar
  async function send_(text: string, label?: string, opts: { echo?: boolean; src?: 'typed' | 'suggestion' | 'asset' | 'market' | 'regenerate'; attach?: Attachment | null } = {}): Promise<void> {
    const att = opts.attach ?? null;
    const prompt = text.trim() || (att ? t('Mirá este adjunto y contame qué ves: datos, cifras y qué te llama la atención. No des recomendaciones de compra ni de venta.') : '');
    if (!prompt) return;
    if (!isServerMode() && !getSettings().apiKey) { toast('Primero cargá tu clave de Gemini en Ajustes'); ctx.go('settings'); return; }
    if (running()) return;

    const chatId = ensureChat(prompt);
    if (draftAgent && !agents.has(chatId)) { const d = dataOf(chatId); draftAgent.restore(d.history, d.numbers); agents.set(chatId, draftAgent); }  // lo dictado antes de que existiera el chat
    draftAgent = null;
    const agent = agentFor(chatId);
    // Estadísticas (si la persona las aceptó): solo de dónde vino la consulta y cuánto escribió en tres escalones. El texto NUNCA se envía.
    if (att) track('media_use', { kind: att.kind === 'image' ? 'image' : att.kind === 'pdf' ? 'pdf' : 'file' });
    track('ai_send', { src: opts.src ?? 'typed', chat: cur.data.messages.some((m) => m.role === 'ai') ? 'follow' : 'new', len: lenBucket(prompt.length) });
    const t0 = Date.now();
    if (opts.echo !== false) {
      const um: StoredMsg = { id: newId(), role: 'user', at: Date.now(), text: (label ?? prompt) + (att ? `\n📎 ${att.name}` : ''), ...(att || (label && label !== prompt) ? { prompt } : {}) };
      cur.data.messages.push(um);
      if (!saveChat(chatId, cur.data)) toast('No hay espacio para guardar este chat');
      appendMsg(um);
    }
    const run: Run = { chatId, agent, steps: [], status: 'Analizando…', el: null };
    runs.set(chatId, run);
    mountWorking(run); updateSend(); refreshActions(); toBottom();

    try {
      const advice = opts.src !== 'regenerate' && !att && isAdviceQuestion(prompt);
      const known = advice ? loadProfile() : null;
      const res = await agent.ask(known ? `${prompt}\n\n(${profileLine(known)})` : prompt, {
        onToolStart: (n, a) => { run.steps.push({ key: n + JSON.stringify(a), label: labelFor(n, a), state: 'run' }); paintWorking(run); },
        onTool: (n, a, r) => { const s = run.steps.find((x) => x.key === n + JSON.stringify(a) && x.state === 'run'); if (s) s.state = r.ok ? 'ok' : 'bad'; paintWorking(run); },
        onStatus: (m) => { run.status = m; paintWorking(run); },
      }, att ?? undefined);
      if (res.attachment) {                                                      // para poder regenerar: el chat guarda lo que se leyó, no el archivo
        const um2 = dataOf(chatId).messages.find((m) => m.role === 'user' && m.prompt === prompt && m.at >= t0 - 5000);
        if (um2) um2.prompt = wrapAttachment(res.attachment.name, res.attachment.text) + prompt;
      }
      track('ai_done', { tools: [...new Set(res.toolCalls.map((c) => c.name))].filter((n) => (AI_TOOLS as readonly string[]).includes(n)).join(','), ms: Math.min(Date.now() - t0, 600000), steps: Math.min(res.toolCalls.length, 40), checked: Math.min(res.verification.checked, 99), unverified: Math.min(res.redacted ?? 0, 99), fixed: !!res.corrected, ...(tierOf(res.model) ? { tier: tierOf(res.model)! } : {}) });
      finishOk(run, prompt, res);
      if (advice && !known && !profileAsked && isCurrent(chatId)) askProfile(chatId);
    } catch (e) {
      trackAiError(e);
      finishError(run, prompt, e);
    } finally {
      run.el?.remove(); run.el = null;
      if (runs.get(chatId) === run) runs.delete(chatId);
      updateSend(); refreshActions();
    }
  }

  /** Tras responder una pregunta de decisión: cuestionario de perfil acoplado encima del cuadro de texto (una vez por sesión; si ya hay perfil, no se pregunta).
   *  En el chat queda un botón para volver a abrirlo si se cerró. */
  function closeDock() { const d = dock; dock = null; if (!d) return; d.classList.add('leaving'); setTimeout(() => d.remove(), 250); }
  function openDock(chatId: string) {
    if (dock || !isCurrent(chatId)) return;
    dock = profileDock(
      (p) => { saveProfile(p); closeDock(); scroll.querySelectorAll('.pq-reopen').forEach((x) => x.remove()); toast(t('Perfil guardado')); if (isCurrent(chatId)) void send_(profileMessage(p), undefined, { src: 'suggestion' }); },
      () => closeDock(),
    );
    form.before(dock); toBottom();
  }
  function askProfile(chatId: string) {
    profileAsked = true;
    const re = h('button', { class: 'pq-reopen', attrs: { type: 'button' }, html: `${icon('listChecks', 16)}<span>${esc(t('Completar mi perfil'))}</span>` });
    re.onclick = () => openDock(chatId);
    scroll.append(re);
    openDock(chatId);
  }

  function trackAiError(e: unknown) {
    if (e instanceof AbortedError) return;                                         // la persona detuvo la respuesta: no es un error
    if (e instanceof LimitError) { track('quota_block', { reason: e.reason === 'monthly' ? 'monthly' : 'daily' }); track('ai_error', { kind: 'limit' }); return; }
    track('ai_error', { kind: e instanceof SessionError ? 'session' : e instanceof ServerBusyError ? (e.kind === 'network' ? 'network' : e.kind === 'capacity' ? 'capacity' : 'other') : 'other' });
  }

  function finishOk(run: Run, prompt: string, res: AgentResult) {
    const chatId = run.chatId;
    if (!chatExists(chatId)) return; // el chat se eliminó mientras se respondía
    const data = dataOf(chatId);
    const am: StoredMsg = {
      id: newId(), role: 'ai', at: Date.now(), text: res.answer, model: res.model,
      verification: { checked: res.verification.checked, ok: res.verification.ok, unverified: res.verification.unverified.map((u) => u.text) },
      flags: { ...(res.corrected ? { corrected: true } : {}), ...(res.truncated ? { truncated: true } : {}), ...(res.redacted ? { redacted: res.redacted } : {}) },
      trace: traceOf(res.toolCalls), ui: uiOf(res.toolCalls),
    };
    data.messages.push(am);
    data.history = run.agent.history; data.numbers = run.agent.priorNumbers;
    if (!saveChat(chatId, data)) toast('No hay espacio para guardar este chat');
    if (isServerMode()) noteAnswer();
    if (isCurrent(chatId)) { run.el?.remove(); run.el = null; appendMsg(am, true); setModelChip(); toBottom(); if (isServerMode()) void showUpsell('low-quota'); }
    else { setUnread(chatId, true); toast(t('Respuesta lista: {t}', { t: getMeta(chatId)?.title ?? 'chat' })); }
    const meta = getMeta(chatId);
    if (meta?.titleAuto && data.history.length === 1) void autoTitle(chatId, prompt, res.answer);
  }

  /** Sugerencia de planes al final de la conversación (solo si las reglas de src/upsell.ts lo permiten). */
  async function showUpsell(trigger: 'low-quota' | 'weekly') {
    const card = await maybeUpsellCard(trigger, () => void openPlans());
    if (card) { scroll.append(card); toBottom(); }
  }

  function finishError(run: Run, prompt: string, e: unknown) {
    const chatId = run.chatId;
    if (!chatExists(chatId)) return;
    let kind: NonNullable<StoredMsg['errKind']> = 'other';
    let msg = (e as Error)?.message ?? String(e);
    if (e instanceof AbortedError) { kind = 'stopped'; msg = 'Detuviste la respuesta.'; }
    else if (e instanceof LimitError) { kind = 'limit'; msg = limitMessage(e); }
    else if (e instanceof AccessDeniedError) { kind = 'other'; msg = 'Tu acceso a FinAgent fue desactivado. Si creés que es un error, escribinos.'; }
    else if (e instanceof SessionError) { kind = 'session'; msg = 'No pude renovar tu sesión. Cerrá y volvé a abrir FinAgent.'; }
    else if (e instanceof ServerBusyError) { kind = 'busy'; msg = busyMessage(e); }
    else if (e instanceof GeminiError) {
      kind = e.kind;
      msg = e.kind === 'invalid_key' ? 'Tu clave de Gemini no es válida o fue revocada.'
        : e.kind === 'busy' ? 'Gemini está saturado o llegaste al límite del nivel gratuito. Esperá un momento y reintentá.'
        : e.kind === 'unavailable' ? 'No hay ningún modelo disponible para tu clave en este momento.'
        : t('Gemini respondió con un error: {m}', { m: e.message });
    }
    const data = dataOf(chatId);
    const em: StoredMsg = { id: newId(), role: 'error', at: Date.now(), text: msg, errKind: kind, retry: prompt };
    data.messages.push(em);
    saveChat(chatId, data);
    run.el?.remove(); run.el = null;
    if (isCurrent(chatId)) { appendMsg(em); toBottom(); }
    else setUnread(chatId, true);
  }

  async function autoTitle(chatId: string, q: string, a: string) {
    if (isServerMode()) return; // cada título con IA sería una consulta más: con servidor se usa el título provisorio de la pregunta
    const t = await aiTitle(ctx.models, getSettings().apiKey, q, a);
    if (t && chatExists(chatId)) setAutoTitle(chatId, t);
  }

  // ------------------------------------------------------------ acciones sobre mensajes
  function retry(msgId: string) {
    if (!cur.id || running()) return;
    const i = cur.data.messages.findIndex((m) => m.id === msgId);
    const m = cur.data.messages[i];
    if (!m?.retry) return;
    cur.data.messages.splice(i, 1);
    scroll.querySelector(`[data-mid="${msgId}"]`)?.remove();
    saveChat(cur.id, cur.data);
    void send_(m.retry, undefined, { echo: false, src: 'regenerate' });
  }

  function regenerate() {
    if (!cur.id || running()) return;
    const msgs = cur.data.messages;
    const last = msgs[msgs.length - 1];
    const asked = [...msgs].reverse().find((m) => m.role === 'user');
    if (last?.role !== 'ai' || !asked) return;
    const agent = agentFor(cur.id);
    agent.popTurn();
    msgs.pop();
    cur.data.history = agent.history;
    scroll.querySelector(`[data-mid="${last.id}"]`)?.remove();
    saveChat(cur.id, cur.data);
    void send_(asked.prompt ?? asked.text, undefined, { echo: false, src: 'regenerate' });
  }

  /** Reportar una respuesta de la IA (siempre disponible con servidor, haya o no aceptado las estadísticas: Google Play lo exige para apps con IA generativa). Se avisa qué se envía: el texto de ESA respuesta y el motivo, no la pregunta. */
  function report(mid: string) {
    const m = cur.data.messages.find((x) => x.id === mid);
    if (!m || m.reported || !cur.id) return;
    const chatId = cur.id;
    const box = h('div');
    box.innerHTML = `<h3 class="sheet-title">${esc(t('Reportar respuesta'))}</h3><p class="muted sheet-text">${esc(t('Se nos envía el texto de esta respuesta y el motivo, para revisarla. No enviamos tu pregunta.'))}</p>
      <div class="act-list">${REPORT_REASONS.map(([k, label]) => `<button class="act-row" data-k="${k}"><span>${esc(t(label))}</span></button>`).join('')}</div>`;
    const close = openSheet(box);
    box.addEventListener('click', async (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (!row) return;
      const label = REPORT_REASONS.find(([k]) => k === row.dataset.k)![1]; close();
      try {
        await sendFeedback('reporte', { text: `${label}\n---\n${m.text.slice(0, 700)}`, version: VERSION });
        m.reported = true; saveChat(chatId, cur.data); track('feedback_sent', { kind: 'reporte' });
        scroll.querySelector(`[data-mid="${mid}"] [data-act="report"]`)?.replaceWith(h('span', { class: 'muted rep-done', text: t('Reportada') }));
        toast(t('Gracias, lo vamos a revisar'));
      } catch { toast(t('No pude enviarlo ahora. Probá de nuevo.')); }
    });
  }

  /** 👍/👎 en una respuesta (solo con estadísticas aceptadas). Con 👎 se pregunta qué falló, con opciones cerradas: no hay texto libre. */
  function rate(mid: string, rating: 'up' | 'down') {
    const m = cur.data.messages.find((x) => x.id === mid);
    if (!m || m.rated || !cur.id) return;
    const chatId = cur.id, done = (reason?: 'wrong' | 'incomplete' | 'confusing' | 'slow' | 'other') => {
      m.rated = rating; saveChat(chatId, cur.data);
      track('ai_rate', { rating, ...(reason ? { reason } : {}) });
      scroll.querySelector(`[data-mid="${mid}"] .rate-box`)?.replaceChildren(h('span', { class: 'muted', text: t('Gracias por avisar') }));
    };
    if (rating === 'up') { done(); return; }
    actionSheet(t('¿Qué falló?'), RATE_REASONS.map(([r, l]) => ({ label: t(l), run: () => done(r) })));
  }

  // ------------------------------------------------------------ eventos
  scroll.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const sug = t.closest<HTMLElement>('.sug');
    if (sug) { const s = SUGGESTIONS[Number(sug.dataset.i)]; void send_(tx(s.prompt), tx(s.title), { src: 'suggestion' }); return; }
    const link = t.closest<HTMLAnchorElement>('a.mdlink');
    if (link) { ev.preventDefault(); openUrl(link.href); return; }
    if (t.closest('[data-plans]')) { void openPlans(); return; }
    const goBtn = t.closest<HTMLElement>('[data-go]');
    if (goBtn) { ctx.go((goBtn.dataset.go as TabId) || 'settings'); return; } // cada botón lleva a SU pestaña (antes todos iban a Ajustes)
    const msgEl = t.closest<HTMLElement>('[data-mid]');
    if (t.closest('[data-retry]') && msgEl) { retry(msgEl.dataset.mid!); return; }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'copy' && msgEl) { const m = cur.data.messages.find((x) => x.id === msgEl.dataset.mid); if (m) void copyText(m.text); }
    if (act === 'speak' && msgEl) {
      const m = cur.data.messages.find((x) => x.id === msgEl.dataset.mid);
      if (m) { if (isSpeaking()) stopSpeaking(); else { speak(m.text, locale()); track('media_use', { kind: 'tts' }); } }
    }
    if (act === 'regen') regenerate();
    if ((act === 'up' || act === 'down') && msgEl) rate(msgEl.dataset.mid!, act);
    if (act === 'report' && msgEl) report(msgEl.dataset.mid!);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (running()) return;
    const t = input.value;
    const a = attach;
    input.value = ''; input.style.height = 'auto'; attach = null; paintChip();
    void send_(t, undefined, { src: 'typed', attach: a });
  });
  send.addEventListener('click', (e) => { // con una respuesta en curso, el botón detiene
    const run = cur.id ? runs.get(cur.id) : undefined;
    if (!run) return;
    e.preventDefault();
    run.agent.abort(); run.status = 'Deteniendo…'; paintWorking(run);
  });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 130) + 'px'; updateSend(); });
  input.addEventListener('input', () => { if (!input.value.trim()) (cur.id ? agents.get(cur.id) : draftAgent)?.releasePending(); }); // borró lo dictado: se devuelve la consulta
  clip.addEventListener('click', async () => {
    if (running()) return;
    const f = await pickFile('image/*,application/pdf,.csv,.txt,text/csv,text/plain');
    if (!f) return;
    try {
      const a = await prepareFile(f);
      if (a.kind !== 'text' && !(await mediaConsent())) return;
      attach = a; paintChip(); input.focus();
    } catch (e) { toast(e instanceof AttachError ? e.message : t('No se pudo leer el archivo')); }
  });
  // ------------------------------------------------------------ dictado: barra con onda, tiempo y texto en vivo
  const setLevel = (v: number) => dictEl.style.setProperty('--l', v.toFixed(2));
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  function paintDict(state: 'listen' | 'busy', engine: string) {
    dictEl.classList.toggle('busy', state === 'busy');
    dictEl.innerHTML = `<button type="button" class="d-x" aria-label="${esc(t('Cancelar dictado'))}">${icon('x', 20)}</button>
      <div class="d-mid"><div class="d-top"><div class="d-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <b class="d-state">${esc(state === 'busy' ? t('Pasando tu voz a texto…') : t('Escuchando…'))}</b><span class="d-time" data-notrans>0:00</span></div>
        <div class="d-live" data-notrans>${state === 'busy' ? '' : `<span class="hint">${esc(engine === 'record' ? t('Hablá con calma, podés hacer pausas. Al terminar, tu voz se pasa a texto.') : t('Hablá con calma, podés hacer pausas. Tocá ✓ cuando termines.'))}</span>`}</div></div>
      <button type="button" class="d-ok" aria-label="${esc(t('Terminar'))}" ${state === 'busy' ? 'disabled' : ''}>${icon('check', 22)}</button>`;
    dictEl.querySelector('.d-x')!.addEventListener('click', () => cancelDictation());
    dictEl.querySelector('.d-ok')!.addEventListener('click', () => void finishDictation());
  }
  function showLive(text: string) {
    const live = dictEl.querySelector<HTMLElement>('.d-live'); if (!live) return;
    live.textContent = text; live.classList.add('has'); live.scrollTop = live.scrollHeight;
  }
  function closeDict() {
    clearInterval(dictTimer); dict = null;
    el.classList.remove('dictating'); dictEl.classList.add('hide'); dictEl.innerHTML = ''; mic.disabled = false;
  }
  function cancelDictation() {
    if (!dict) return;
    dictCancelled = true;
    if (!finishing) { dict.cancel(); closeDict(); }
    else { closeDict(); }                                   // transcribiendo: se ignora el resultado cuando llegue
  }
  const agentForVoice = () => (cur.id ? agentFor(cur.id) : (draftAgent ??= new FinancialAgent({ apiKey: getSettings().apiKey, models: ctx.models, transport: isServerMode() ? transport : undefined })));

  mic.addEventListener('click', async () => {
    if (running() || dict) return;
    const needsGemini = !nativeVoice() && !((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition);
    if (needsGemini) {
      if (!isServerMode() && !getSettings().apiKey) { toast('Primero cargá tu clave de Gemini en Ajustes'); ctx.go('settings'); return; }
      if (!(await mediaConsent())) return;
    }
    mic.disabled = true; dictCancelled = false;
    try {
      dict = await startDictation(locale(), {
        onText: (txt) => { showLive(txt); setLevel(0.75); setTimeout(() => setLevel(0.25), 160); },
        onLevel: setLevel,
        onAutoEnd: (r) => void finishDictation(r),
      });
    } catch (e) { dict = null; mic.disabled = false; toast(e instanceof AttachError ? e.message : t('No se pudo grabar')); return; }
    if (dict.engine === 'record' && !needsGemini && !(await mediaConsent())) { dict.cancel(); dict = null; mic.disabled = false; return; }
    const t0 = Date.now();
    el.classList.add('dictating'); dictEl.classList.remove('hide'); paintDict('listen', dict.engine);
    dictTimer = window.setInterval(() => { const tm = dictEl.querySelector('.d-time'); if (tm) tm.textContent = clock(Math.round((Date.now() - t0) / 1000)); }, 250);
  });
  async function finishDictation(auto?: DictationResult) {
    const d = dict;
    if (!d || finishing) return;
    finishing = true;
    try {
      const needsAi = d.engine === 'record';
      if (needsAi) { paintDict('busy', d.engine); clearInterval(dictTimer); }
      const res = auto ?? await d.finish();
      let text = res.text ?? '';
      if (res.rec) {
        if (!res.rec.data) throw new AttachError(t('No se escuchó nada'));
        const agent = agentForVoice();
        text = await agent.transcribe(res.rec, {});
        if (dictCancelled) { agent.releasePending(); return; }
      }
      if (dictCancelled) return;
      track('media_use', { kind: 'voice' });
      closeDict();
      text = text.trim();
      if (!text) { toast(t('No se entendió nada. Probá de nuevo.')); return; }
      input.value = (input.value ? input.value.trimEnd() + ' ' : '') + text;
      input.dispatchEvent(new Event('input')); input.focus();
      toast(t('Listo: revisá el texto y tocá enviar'));
    } catch (e) {
      if (!dictCancelled) {
        trackAiError(e);
        toast(e instanceof LimitError ? limitMessage(e) : e instanceof AttachError ? e.message : e instanceof ServerBusyError ? busyMessage(e) : t('No se pudo pasar la voz a texto'));
      }
      if (dict) { d.cancel(); closeDict(); }
    } finally { finishing = false; if (!dict) mic.disabled = false; }
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  const app = () => document.querySelector('.app');
  input.addEventListener('focus', () => { app()?.classList.add('kb-open'); setTimeout(toBottom, 250); });
  input.addEventListener('blur', () => app()?.classList.remove('kb-open'));

  $('#c-new', el).onclick = () => newChat();
  $('#c-hist', el).onclick = () => ctx.layer((done) => openHistory({ currentId: cur.id, busy: () => new Set(runs.keys()), onSelect: openChat, onNew: newChat, onDeleted: onDeleted, onClosed: done }));
  titleBtn.onclick = async () => {
    if (!cur.id) return;
    const id = cur.id;
    const t = await promptSheet({ title: 'Renombrar chat', value: cur.meta?.title ?? '', placeholder: 'Título del chat' });
    if (t && chatExists(id)) renameChat(id, t);
  };
  // Si el chat abierto desaparece (borrado desde el historial o desde Ajustes), se pasa a un chat nuevo.
  subscribeChats(() => { if (cur.id && !chatExists(cur.id)) { agents.delete(cur.id); newChat(); return; } refreshHeader(); });
  subscribeQuota(() => setModelChip());
  el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-signout]')) { signOut(); location.reload(); } });
  subscribe(() => { const k = getSettings().apiKey; if (k !== lastKey) { lastKey = k; agents.clear(); } }); // clave nueva: los chats se conservan

  showEmpty(); refreshHeader(); updateSend();
  return {
    el,
    ask: (prompt, label, src) => { newChat(); void send_(prompt, label, { src: src ?? 'typed' }); }, // "Analizar con IA" desde otra pantalla abre un chat nuevo
    onShow: () => { setModelChip(); refreshHeader(); if (isServerMode()) void fetchMe().then(() => setModelChip()).catch(() => {}); },
  };
}
