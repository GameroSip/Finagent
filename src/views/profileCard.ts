// Cuestionario rápido que aparece debajo de una respuesta a "¿me recomendás…?": se toca una opción por pregunta (o se escribe la propia).
import { OTHER_LABEL, PROFILE_QUESTIONS, type InvestorProfile, type ProfileKey } from '../profile';
import { esc, h } from '../ui/dom';
import { t } from '../i18n';

export function profileCard(onDone: (p: Pick<InvestorProfile, ProfileKey>) => void, onSkip: () => void): HTMLElement {
  const answers: Partial<Record<ProfileKey, string>> = {};
  const el = h('div', { class: 'm-ai profile-card', attrs: { 'data-profile-card': '1' } });
  const rows = PROFILE_QUESTIONS.map((q) => `<div class="pq" data-k="${q.key}"><div class="pq-t">${esc(t(q.title))}</div><div class="pq-opts">${q.options.map((o, i) => `<button type="button" class="pq-chip" data-k="${q.key}" data-i="${i}">${esc(t(o))}</button>`).join('')}<button type="button" class="pq-chip other" data-k="${q.key}" data-i="other">${esc(t(OTHER_LABEL))}</button></div><input class="pq-in hide" data-k="${q.key}" maxlength="120" placeholder="${esc(t('Escribí tu respuesta'))}" aria-label="${esc(t(q.title))}"></div>`).join('');
  el.innerHTML = `<div class="ai-body"><div class="pc-box"><div class="pc-h">${esc(t('Para ayudarte mejor, contame un poco sobre vos'))}</div><p class="pc-s muted">${esc(t('Tocá una opción o escribí la tuya. Es solo para ordenar los escenarios; lo guardo en tu teléfono.'))}</p>${rows}<div class="pc-act"><button type="button" class="btn btn-ghost btn-sm" data-pc="skip">${esc(t('Ahora no'))}</button><button type="button" class="btn btn-primary btn-sm" data-pc="ok" disabled>${esc(t('Listo'))}</button></div></div></div>`;
  const ok = el.querySelector<HTMLButtonElement>('[data-pc="ok"]')!;
  const refresh = () => { ok.disabled = !PROFILE_QUESTIONS.every((q) => (answers[q.key] ?? '').trim().length > 0); };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.pc === 'skip') { onSkip(); return; }
    if (b.dataset.pc === 'ok') { if (!ok.disabled) onDone(answers as Pick<InvestorProfile, ProfileKey>); return; }
    const k = b.dataset.k as ProfileKey | undefined;
    if (!k || !b.classList.contains('pq-chip')) return;
    const row = el.querySelector(`.pq[data-k="${k}"]`)!;
    row.querySelectorAll('.pq-chip').forEach((c) => c.classList.toggle('on', c === b));
    const input = row.querySelector<HTMLInputElement>('.pq-in')!;
    if (b.dataset.i === 'other') { input.classList.remove('hide'); input.focus(); answers[k] = input.value; }
    else { input.classList.add('hide'); answers[k] = b.textContent ?? ''; }
    refresh();
  });
  el.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement;
    if (!i.classList?.contains('pq-in')) return;
    answers[i.dataset.k as ProfileKey] = i.value; refresh();
  });
  return el;
}
