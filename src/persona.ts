// Perfil de la cuenta guardado en el teléfono (usuario, nombre, país): lo usan el saludo, el recorrido y el asistente para llamarte por tu nombre.
// Sin dependencias para que lo puedan importar el agente, las vistas y el cliente del servidor.
export interface AccountProfile { username: string | null; name: string | null; country: string | null; email: string | null; emailVerified: boolean; hasPassword: boolean; hasRecovery?: boolean; google: boolean; complete: boolean }
const KEY = 'finagent.account.v1';
const listeners = new Set<() => void>();
export function getAccountProfile(): AccountProfile | null {
  try { const p = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null'); return p && typeof p === 'object' ? p : null; } catch { return null; }
}
export function setAccountProfile(p: AccountProfile | null): void {
  try { if (p) globalThis.localStorage?.setItem(KEY, JSON.stringify(p)); else globalThis.localStorage?.removeItem(KEY); } catch { /* sin almacenamiento */ }
  listeners.forEach((f) => f());
}
export const subscribeAccount = (f: () => void): (() => void) => { listeners.add(f); return () => listeners.delete(f); };
/** Nombre de pila para tratar a la persona (el primero del nombre; si no hay, nada). */
export function firstName(): string {
  const n = getAccountProfile()?.name?.trim();
  return n ? n.split(/\s+/)[0].slice(0, 30) : '';
}
/** Nota para el asistente (no se guarda en el historial): cómo se llama la persona. */
export function personaNote(lang: 'es' | 'en' = 'es'): string {
  const n = firstName();
  if (!n) return '';
  return lang === 'en' ? `\n\n(The person's name is ${n}; use it now and then, naturally.)` : `\n\n(La persona se llama ${n}; usá su nombre de vez en cuando, con naturalidad.)`;
}
