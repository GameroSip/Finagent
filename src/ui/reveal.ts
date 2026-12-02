// Aparición suave de una respuesta nueva: las palabras se van revelando de a poco con un fundido y un leve desenfoque que se aclara,
// como un degradado que avanza por el texto. Solo para respuestas recién llegadas (al reabrir un chat el texto aparece de una).
// Con movimiento reducido, todo el bloque aparece con un fundido corto; en "Ahorro" la cascada es solo de opacidad (barata).
const lowFx = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;   // en modo "Ahorro" igual hay cascada, pero sin desenfoque (ver CSS)

/** Envuelve las palabras de `root` y las anima en cascada. Devuelve cuánto dura (ms). Los elementos `extras` aparecen al final. */
export function revealText(root: HTMLElement, extras: HTMLElement[] = []): number {
  if (lowFx()) { root.classList.add('rv-soft'); extras.forEach((e) => e.classList.add('rv-soft')); return 250; }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue?.trim() && !(n.parentElement?.closest('pre, code, svg, table'))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const texts: Text[] = []; for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  const words = texts.reduce((a, n) => a + (n.nodeValue!.match(/\S+/g)?.length ?? 0), 0);
  const step = Math.max(6, Math.min(28, 2600 / Math.max(words, 1)));   // respuestas largas: más rápido, nunca más de ~2,6 s en total
  let i = 0;
  for (const n of texts) {
    const frag = document.createDocumentFragment();
    for (const part of n.nodeValue!.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.append(part); continue; }
      const s = document.createElement('span'); s.className = 'rw'; s.style.animationDelay = `${Math.round(i++ * step)}ms`; s.textContent = part; frag.append(s);
    }
    n.replaceWith(frag);
  }
  // tablas, código y gráficos internos: aparecen como bloque cuando la cascada pasa por ahí
  root.querySelectorAll<HTMLElement>('pre, table, svg').forEach((b) => { if (!b.closest('.rw')) { b.classList.add('rv-block'); b.style.animationDelay = `${Math.round(i * step * 0.6)}ms`; } });
  const total = Math.round(i * step) + 450;
  extras.forEach((e) => { e.classList.add('rv-block'); e.style.animationDelay = `${total - 200}ms`; });
  return total;
}
