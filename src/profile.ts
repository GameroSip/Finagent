// Perfil de inversión que la persona cuenta en un cuestionario rápido (estrategia, riesgo, plazo, objetivo). Vive solo en el teléfono.
// Sirve para que FinAgent ordene los escenarios a favor y en contra según ese perfil; nunca para decir "comprá" o "vendé".
import { t } from './i18n';

export type ProfileKey = 'strategy' | 'risk' | 'horizon' | 'goal';
export interface InvestorProfile { strategy: string; risk: string; horizon: string; goal: string; at: number }
export interface ProfileQuestion { key: ProfileKey; title: string; options: string[]; multi: boolean; icon: string }

export const PROFILE_QUESTIONS: ProfileQuestion[] = [
  { key: 'strategy', multi: true, icon: 'layers', title: '¿Qué estrategia seguís?', options: ['Largo plazo (comprar y mantener)', 'Aportes periódicos', 'Dividendos e ingresos', 'Trading de corto plazo', 'Todavía estoy explorando'] },
  { key: 'risk', multi: false, icon: 'gauge', title: '¿Cuánto riesgo tolerás?', options: ['Bajo: prefiero estabilidad', 'Medio: acepto altibajos', 'Alto: tolero caídas fuertes'] },
  { key: 'horizon', multi: true, icon: 'clock', title: '¿En qué plazo mirás la inversión?', options: ['Menos de 1 año', 'De 1 a 5 años', 'Más de 5 años'] },
  { key: 'goal', multi: true, icon: 'sparkles', title: '¿Cuál es tu objetivo?', options: ['Cuidar mis ahorros', 'Hacer crecer mi capital', 'Generar ingresos', 'Aprender y probar'] },
];
export const OTHER_LABEL = 'Otra respuesta…';
export const PROFILE_UI2 = ['Tu perfil', 'Podés elegir varias', 'Elegí una', 'O escribí la tuya', 'Siguiente', 'Atrás', 'Pregunta {i} de {n}', 'Completar mi perfil', 'Cerrar cuestionario', 'Perfil guardado en este teléfono', 'Sin perfil guardado', 'Se completa cuando preguntás si te conviene algo', '¿Borrar tu perfil de inversión?', 'La próxima vez que preguntes si te conviene algo, FinAgent te va a volver a preguntar.', 'Perfil borrado'];
export const PROFILE_UI = ['Para ayudarte mejor, contame un poco sobre vos', 'Tocá una opción o escribí la tuya. Es solo para ordenar los escenarios; lo guardo en tu teléfono.', 'Escribí tu respuesta', 'Listo', 'Ahora no', 'Mi perfil: estrategia {s}; riesgo {r}; plazo {h}; objetivo {g}.', 'Con este perfil, explicame los escenarios a favor y en contra para mi caso, sin decirme que compre o venda.', 'Perfil guardado'];
/** Todos los textos del cuestionario (para la prueba de traducciones). */
export const PROFILE_TEXTS: string[] = [...PROFILE_QUESTIONS.flatMap((q) => [q.title, ...q.options]), OTHER_LABEL, ...PROFILE_UI, ...PROFILE_UI2];
/** Junta las respuestas elegidas (y la escrita) en una sola frase: "Largo plazo, Dividendos e ingresos". */
export const joinAnswers = (picked: string[], other = ''): string => [...picked, other.trim()].filter(Boolean).join(', ');

const KEY = 'finagent.profile.v1';
export function loadProfile(): InvestorProfile | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return p && ['strategy', 'risk', 'horizon', 'goal'].every((k) => typeof p[k] === 'string' && p[k].length > 0) ? p : null;
  } catch { return null; }
}
export function saveProfile(p: Omit<InvestorProfile, 'at'>): void {
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160);
  try { localStorage.setItem(KEY, JSON.stringify({ strategy: clean(p.strategy), risk: clean(p.risk), horizon: clean(p.horizon), goal: clean(p.goal), at: Date.now() })); } catch { /* sin espacio */ }
}
export function clearProfile(): void { try { localStorage.removeItem(KEY); } catch { /* nada */ } }

/** Frase de perfil en el idioma de la persona (las opciones guardadas ya están en el idioma en que las eligió). */
export function profileLine(p: Pick<InvestorProfile, 'strategy' | 'risk' | 'horizon' | 'goal'>): string {
  return t('Mi perfil: estrategia {s}; riesgo {r}; plazo {h}; objetivo {g}.', { s: p.strategy, r: p.risk, h: p.horizon, g: p.goal });
}
/** Una línea corta para Ajustes. */
export function profileSummary(p: Pick<InvestorProfile, 'strategy' | 'risk' | 'horizon' | 'goal'>): string { return [p.strategy, p.risk, p.horizon, p.goal].join(' · '); }
/** Mensaje que se envía al terminar el cuestionario. */
export function profileMessage(p: Pick<InvestorProfile, 'strategy' | 'risk' | 'horizon' | 'goal'>): string {
  return `${profileLine(p)} ${t('Con este perfil, explicame los escenarios a favor y en contra para mi caso, sin decirme que compre o venda.')}`;
}

/** ¿La pregunta pide una recomendación o una decisión ("¿me recomendás comprar bitcoin?")? Español, portugués e inglés. */
export function isAdviceQuestion(text: string): boolean {
  const s = text.toLowerCase();
  if (s.length < 8 || s.length > 400) return false;
  return /(recomend|conviene|conv[eé]m|me aconsej|aconselh|deber[ií]a (comprar|vender|invertir|mantener)|debo (comprar|vender|invertir)|vale la pena (comprar|invertir)|vale a pena (comprar|investir)|es (buen|buena) momento|[eé] (um )?bom momento|(compro|vendo|compr[oa]r|invierto en|invierto|compre|venda) .*(\?|¿)|should i (buy|sell|invest|hold)|worth (buying|investing)|good time to (buy|sell|invest)|is it a good (buy|investment)|recommend)/.test(s) && !/^(qu[eé] es|what is|o que [eé])/.test(s);
}
