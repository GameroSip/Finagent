// Celebración a pantalla completa (al canjear un código): confeti dorado, una insignia que aparece con brillo y un sonido corto de "pop".
// Respeta "Ahorro" / movimiento reducido (sin confeti, solo la tarjeta) y el interruptor de sonidos.
import { soundOn } from './sfx';
import { esc, h } from './dom';
import { icon, type IconName } from './icons';
import { t } from '../i18n';

export interface CelebrateOpts { title: string; text: string; badge: string; icon?: IconName; cta?: string }

const lowFx = () => document.documentElement.classList.contains('lowfx') || matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Sonido de confeti: dos "pops" de ruido muy cortos y un brillo de campanita ascendente (~0,9 s, sintetizado). */
export function playConfetti(volume = 0.14): boolean {
  if (!soundOn()) return false;
  try {
    const AC = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!AC) return false;
    const ctx: AudioContext = new AC(); void ctx.resume?.();
    const t0 = ctx.currentTime + 0.02;
    const master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
    const pop = (at: number, f: number) => {
      const n = Math.floor(ctx.sampleRate * 0.09), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      const s = ctx.createBufferSource(); s.buffer = b;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = 1.6; s.connect(bp); bp.connect(g); g.connect(master); s.start(at);
    };
    pop(t0, 1800); pop(t0 + 0.07, 2600);
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {                 // do-mi-sol-do: brillo corto
      const o = ctx.createOscillator(), g = ctx.createGain(), at = t0 + 0.12 + i * 0.07;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.35, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      o.connect(g); g.connect(master); o.start(at); o.stop(at + 0.5);
    });
    setTimeout(() => void ctx.close?.().catch(() => {}), 1400);
    return true;
  } catch { return false; }
}

function confetti(canvas: HTMLCanvasElement): () => void {
  const c = canvas.getContext('2d'); if (!c) return () => {};
  const dpr = Math.min(devicePixelRatio || 1, 2), W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr; c.scale(dpr, dpr);
  const colors = ['#D6B26A', '#F2D99B', '#B8902F', '#FFF4D6', '#7FD1AE', '#E9A0B8'];
  const parts = Array.from({ length: 140 }, (_, i) => {
    const fromLeft = i % 2 === 0, a = (fromLeft ? -60 : -120) * Math.PI / 180 + (Math.random() - 0.5) * 0.7, v = 9 + Math.random() * 9;
    return { x: fromLeft ? -10 : W + 10, y: H * 0.72, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35, w: 6 + Math.random() * 6, h: 3 + Math.random() * 5, col: colors[i % colors.length], round: Math.random() < 0.25 };
  });
  let raf = 0, t = 0;
  const step = () => {
    t++; c.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of parts) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.y > H + 20) continue; alive++;
      c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.col; c.globalAlpha = Math.max(0, Math.min(1, 1.6 - t / 160));
      if (p.round) { c.beginPath(); c.arc(0, 0, p.h * 0.7, 0, Math.PI * 2); c.fill(); } else c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
      c.restore();
    }
    if (alive && t < 260) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

/** Muestra la celebración; se cierra con el botón o tocando fuera de la tarjeta. Devuelve una promesa que se cumple al cerrar. */
export function celebrate(o: CelebrateOpts): Promise<void> {
  return new Promise((done) => {
    const el = h('div', { class: 'celebrate', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title } });
    el.innerHTML = `<canvas class="cel-confetti"></canvas>
      <div class="cel-card">
        <div class="cel-badge"><span class="cel-ring"></span><span class="cel-ring r2"></span>${icon(o.icon ?? 'partyPopper', 40)}</div>
        <div class="cel-eyebrow">${esc(o.badge)}</div>
        <h2 class="cel-title">${esc(o.title)}</h2>
        <p class="cel-text">${esc(o.text)}</p>
        <button class="btn btn-primary btn-block cel-ok">${esc(o.cta ?? t('Empezar'))}</button>
      </div>`;
    document.body.append(el);
    let stop = () => {};
    requestAnimationFrame(() => {
      el.classList.add('on');
      if (!lowFx()) stop = confetti(el.querySelector('canvas')!);
      playConfetti();
      try { (navigator as any).vibrate?.([18, 40, 18]); } catch { /* sin vibración */ }
    });
    const close = () => { stop(); el.classList.remove('on'); el.classList.add('off'); setTimeout(() => { el.remove(); done(); }, 260); };
    el.querySelector<HTMLElement>('.cel-ok')!.onclick = close;
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    (el.querySelector('.cel-ok') as HTMLElement).focus?.();
  });
}
