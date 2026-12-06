// Memoria entre chats de lo que FinAgent ya le explicó a esta persona sobre cada activo (tesis a favor/en contra, qué la invalidaría, riesgos).
// Vive solo en el teléfono. Se usa para que, en otro chat, el asistente no vuelva a contar lo mismo: si sigue vigente lo menciona en una frase
// y dedica la respuesta a lo nuevo. Se apaga o se borra desde Ajustes → Seguridad y privacidad.
import type { ToolCallRecord } from './agent';

export interface MemoryEntry { t: string; at: number; q: string; points: string[]; topics: string[]; aliases: string[] }
const KEY = 'finagent.memory.v1', ON_KEY = 'finagent.memory.on';
const MAX_ENTRIES = 40, MAX_AGE = 60 * 86_400_000, MAX_POINTS = 3, MAX_POINT = 220;

/** Nombres comunes → ticker (para reconocer "solana" o "nvidia" en una pregunta nueva). */
const NAMES: Record<string, string[]> = {
  'BTC-USD': ['bitcoin', 'btc'], 'ETH-USD': ['ethereum', 'ether', 'eth'], 'SOL-USD': ['solana', 'sol'], 'XRP-USD': ['ripple', 'xrp'], 'ADA-USD': ['cardano', 'ada'], 'DOGE-USD': ['dogecoin', 'doge'],
  AAPL: ['apple'], MSFT: ['microsoft'], NVDA: ['nvidia'], GOOGL: ['google', 'alphabet'], GOOG: ['google', 'alphabet'], AMZN: ['amazon'], META: ['meta', 'facebook'], TSLA: ['tesla'],
  KO: ['coca-cola', 'coca cola', 'coca'], PEP: ['pepsi', 'pepsico'], MELI: ['mercadolibre', 'mercado libre'], GGAL: ['galicia'], YPF: ['ypf'], 'GC=F': ['oro', 'gold'], SPY: ['s&p', 'sp500', 's&p 500'], '^GSPC': ['s&p', 'sp500', 's&p 500'],
};
const TOPICS: Array<[string, RegExp]> = [
  ['a favor', /alcista|a\s+favor|potencial|ventaja|impulso|catalizador/i], ['en contra', /bajista|en\s+contra|desventaja|amenaza|presi[oó]n\s+vendedora/i],
  ['invalidación', /invalid|dejar[ií]a\s+de\s+(valer|ser)|romper[ií]a|si\s+(perfora|pierde|cae\s+(debajo|bajo))/i], ['riesgo', /riesgo|volatilidad|ca[ií]da\s+m[aá]xima|drawdown/i],
  ['valuación', /valuaci[oó]n|p\/e|per\b|m[uú]ltiplo|caro|barat/i], ['técnico', /rsi|media\s+de\s+200|ema\s?200|soporte|resistencia|tendencia/i],
];

export const memoryOn = (): boolean => { try { return localStorage.getItem(ON_KEY) !== '0'; } catch { return false; } };
export function setMemoryOn(on: boolean): void { try { localStorage.setItem(ON_KEY, on ? '1' : '0'); if (!on) localStorage.removeItem(KEY); } catch { /* sin espacio */ } }
export function loadMemory(now = Date.now()): MemoryEntry[] {
  try { const a = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(a) ? a.filter((e) => e && typeof e.t === 'string' && now - e.at < MAX_AGE) : []; } catch { return []; }
}
const save = (a: MemoryEntry[]) => { try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, MAX_ENTRIES))); } catch { /* sin espacio */ } };
export function clearMemory(): void { try { localStorage.removeItem(KEY); } catch { /* nada */ } }

const tickersOf = (calls: ToolCallRecord[]): string[] => {
  const out: string[] = [];
  for (const c of calls) {
    if (c.name === 'search_ticker' || c.name === 'calculate' || c.result?.ok === false) continue;
    const a = c.args ?? {}, list = [a.ticker, ...(Array.isArray(a.tickers) ? a.tickers : [])];
    for (const x of list) if (typeof x === 'string' && x.trim()) { const t = x.trim().toUpperCase(); if (!out.includes(t)) out.push(t); }
  }
  return out;
};
const base = (t: string) => t.replace(/-USD$|\.BA$|=F$|^\^/, '');
const aliasesOf = (t: string) => [...new Set([base(t).toLowerCase(), t.toLowerCase(), ...(NAMES[t] ?? [])])];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text: string, words: string[]) => words.some((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}($|[^\\p{L}\\p{N}])`, 'iu').test(text));
const clean = (s: string) => s.replace(/[*_#>`|]/g, '').replace(/\s+/g, ' ').trim();

/** Después de cada respuesta: guarda, por activo consultado, las frases donde se explicó la tesis (a favor, en contra, invalidación, riesgos). */
export function recordAnswer(question: string, answer: string, calls: ToolCallRecord[], now = Date.now()): void {
  if (!memoryOn()) return;
  const tickers = tickersOf(calls).slice(0, 4);
  if (!tickers.length) return;
  const sentences = clean(answer).split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡*])/).filter((s) => s.length > 25);
  const mem = loadMemory(now);
  for (const t of tickers) {
    const al = aliasesOf(t);
    const own = tickers.length === 1 ? sentences : sentences.filter((s) => mentions(s, al));
    const points = own.filter((s) => TOPICS.some(([, re]) => re.test(s))).slice(0, MAX_POINTS).map((s) => (s.length > MAX_POINT ? s.slice(0, MAX_POINT - 1) + '…' : s));
    if (!points.length) continue;
    const topics = TOPICS.filter(([, re]) => points.some((p) => re.test(p))).map(([n]) => n);
    const i = mem.findIndex((e) => e.t === t);
    if (i >= 0) mem.splice(i, 1);
    mem.unshift({ t, at: now, q: clean(question).slice(0, 140), points, topics, aliases: al });
  }
  save(mem);
}

/** Nota de contexto para el modelo (no se muestra ni se guarda): qué ya se le explicó sobre los activos que menciona la pregunta, en OTROS chats. */
export function memoryNote(question: string, seenQuestions: string[] = [], now = Date.now(), lang: 'es' | 'en' = 'es'): string {
  if (!memoryOn()) return '';
  const q = question.toLowerCase(), seen = new Set(seenQuestions.map((s) => clean(s).slice(0, 140)));
  const hits = loadMemory(now).filter((e) => mentions(q, e.aliases) && !seen.has(e.q)).slice(0, 3);
  if (!hits.length) return '';
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const items = hits.map((e) => `${e.t} (${day(e.at)}; ya cubriste: ${e.topics.join(', ')}): ${e.points.map((p) => `«${p}»`).join(' ')}`).join(' | ');
  return lang === 'en'
    ? `\n\n(Memory from other chats with this person — context only, do not repeat it: ${items}. If it still holds, do not develop it again: say in one sentence that it is unchanged or what changed, and spend the answer on what is new. Re-check any old figure with tools before citing it.)`
    : `\n\n(Memoria de otros chats con esta persona — es contexto, no lo repitas: ${items}. Si sigue vigente, no lo vuelvas a desarrollar: decí en una frase que sigue igual o qué cambió, y dedicá la respuesta a lo nuevo. Si citás una cifra de entonces, volvé a consultarla con las herramientas.)`;
}
