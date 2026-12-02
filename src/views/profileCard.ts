// Cuestionario rápido de perfil (estrategia, riesgo, plazo, objetivo). Se muestra acoplado encima del cuadro de texto del chat
// —no se pierde entre los mensajes— y va de a una pregunta, con barra de progreso. Varias preguntas aceptan más de una opción.
import { joinAnswers, PROFILE_QUESTIONS, type InvestorProfile, type ProfileKey } from '../profile';
import { esc, h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { t } from '../i18n';

type Answers = Record<ProfileKey, { picked: string[]; other: string }>;

export function profileDock(onDone: (p: Pick<InvestorProfile, ProfileKey>) => void, onClose: () => void): HTMLElement {
  const n = PROFILE_QUESTIONS.length;
  const ans = Object.fromEntries(PROFILE_QUESTIONS.map((q) => [q.key, { picked: [], other: '' }])) as unknown as Answers;
  let i = 0;
  const el = h('div', { class: 'pq-dock', attrs: { role: 'dialog', 'aria-label': t('Tu perfil'), 'data-profile-card': '1' } });
  const valid = (k: ProfileKey) => joinAnswers(ans[k].picked, ans[k].other).length > 0;

  function paint(dir: 1 | -1 | 0 = 0) {
    const q = PROFILE_QUESTIONS[i], a = ans[q.key], last = i === n - 1;
    el.innerHTML = `<div class="pq-head">
        <div class="pq-steps">${PROFILE_QUESTIONS.map((x, j) => `<span class="${j < i || (j !== i && valid(x.key)) ? 'done' : j === i ? 'cur' : ''}"></span>`).join('')}</div>
        <span class="pq-count">${esc(t('Pregunta {i} de {n}', { i: i + 1, n }))}</span>
        <button type="button" class="pq-x" data-a="close" aria-label="${esc(t('Cerrar cuestionario'))}">${icon('x', 18)}</button></div>
      <div class="pq-body ${dir > 0 ? 'fwd' : dir < 0 ? 'bwd' : ''}">
        <div class="pq-q"><span class="pq-qi">${icon(q.icon as IconName, 18)}</span><div><div class="pq-title">${esc(t(q.title))}</div><div class="pq-hint">${esc(t(q.multi ? 'Podés elegir varias' : 'Elegí una'))}</div></div></div>
        <div class="pq-opts" role="${q.multi ? 'group' : 'radiogroup'}">${q.options.map((o, j) => { const on = a.picked.includes(t(o)); return `<button type="button" class="pq-opt${on ? ' on' : ''}" data-o="${j}" role="${q.multi ? 'checkbox' : 'radio'}" aria-checked="${on}"><span class="pq-tick">${icon('check', 14)}</span><span>${esc(t(o))}</span></button>`; }).join('')}</div>
        <input class="pq-other" maxlength="80" placeholder="${esc(t('O escribí la tuya'))}" value="${esc(a.other)}" aria-label="${esc(t('O escribí la tuya'))}">
      </div>
      <div class="pq-foot">
        <button type="button" class="btn btn-ghost btn-sm" data-a="${i ? 'back' : 'close'}">${esc(t(i ? 'Atrás' : 'Ahora no'))}</button>
        <button type="button" class="btn btn-primary btn-sm" data-a="next" ${valid(q.key) ? '' : 'disabled'}>${esc(t(last ? 'Listo' : 'Siguiente'))}${last ? '' : ` ${icon('chevronRight', 16)}`}</button>
      </div>`;
  }
  const nextBtn = () => el.querySelector<HTMLButtonElement>('[data-a="next"]')!;
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return;
    const q = PROFILE_QUESTIONS[i], a = ans[q.key];
    if (b.dataset.o !== undefined) {
      const v = t(q.options[Number(b.dataset.o)]);
      if (q.multi) a.picked = a.picked.includes(v) ? a.picked.filter((x) => x !== v) : [...a.picked, v];
      else a.picked = a.picked[0] === v ? [] : [v];
      el.querySelectorAll<HTMLElement>('.pq-opt').forEach((x) => { const on = a.picked.includes(t(q.options[Number(x.dataset.o)])); x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
      nextBtn().disabled = !valid(q.key);
      if (!q.multi && a.picked.length && !a.other.trim() && i < n - 1) setTimeout(() => { if (PROFILE_QUESTIONS[i] === q) { i++; paint(1); } }, 280);   // elección única: avanza sola
      return;
    }
    const act = b.dataset.a;
    if (act === 'close') onClose();
    else if (act === 'back') { i--; paint(-1); }
    else if (act === 'next' && valid(q.key)) {
      if (i < n - 1) { i++; paint(1); }
      else onDone(Object.fromEntries(PROFILE_QUESTIONS.map((x) => [x.key, joinAnswers(ans[x.key].picked, ans[x.key].other)])) as Pick<InvestorProfile, ProfileKey>);
    }
  });
  el.addEventListener('input', (e) => {
    const inp = e.target as HTMLInputElement; if (!inp.classList.contains('pq-other')) return;
    ans[PROFILE_QUESTIONS[i].key].other = inp.value; nextBtn().disabled = !valid(PROFILE_QUESTIONS[i].key);
  });
  el.addEventListener('keydown', (e) => { if ((e.target as HTMLElement).classList.contains('pq-other') && e.key === 'Enter') { e.preventDefault(); nextBtn().click(); } });
  paint();
  return el;
}
