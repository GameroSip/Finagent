import { beforeEach, describe, expect, it } from 'vitest';
import { clearMemory, loadMemory, memoryNote, recordAnswer, setMemoryOn } from '../src/memory';
import { SYSTEM_PROMPT } from '../src/prompt';

beforeEach(() => { const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; });
const call = (name: string, args: any) => ({ name, args, result: { ok: true } as any });
const ANSWER = 'Solana rindió 53.93% en 3 años, con más volatilidad que Ethereum. El caso a favor de SOL es su crecimiento de uso. En contra, Ethereum tiene más historia y menos caídas. La tesis de SOL se invalidaría si pierde los 120 USD. **En limpio:** más potencial a cambio de más riesgo.';

describe('memoria entre chats', () => {
  it('guarda por activo las frases de tesis, invalidación y riesgo', () => {
    recordAnswer('¿SOL o ETH a largo plazo?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' }), call('get_performance', { ticker: 'ETH-USD' }), call('calculate', { expression: '1+1' })]);
    const m = loadMemory();
    expect(m.map((e) => e.t).sort()).toEqual(['ETH-USD', 'SOL-USD']);
    const sol = m.find((e) => e.t === 'SOL-USD')!;
    expect(sol.points.some((p) => /invalidar/.test(p))).toBe(true);
    expect(sol.topics).toEqual(expect.arrayContaining(['a favor', 'invalidación']));
  });
  it('en otro chat avisa qué ya se explicó cuando la pregunta nombra el activo (por ticker o por nombre)', () => {
    recordAnswer('¿SOL o ETH a largo plazo?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' })]);
    const n = memoryNote('¿Y qué pasa con solana si baja la Fed las tasas?');
    expect(n).toMatch(/Memoria de otros chats/); expect(n).toMatch(/SOL-USD/); expect(n).toMatch(/no lo vuelvas a desarrollar/);
    expect(memoryNote('¿Cómo está Apple?')).toBe('');
  });
  it('no repite la nota dentro del mismo chat (el modelo ya ve esa respuesta)', () => {
    recordAnswer('¿SOL o ETH a largo plazo?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' })]);
    expect(memoryNote('¿y SOL a corto?', ['¿SOL o ETH a largo plazo?'])).toBe('');
  });
  it('no guarda si no hubo activos consultados ni frases de tesis, y se apaga o se borra', () => {
    recordAnswer('hola', 'Hola, ¿en qué te ayudo?', []); expect(loadMemory()).toEqual([]);
    recordAnswer('precio de NVDA', 'NVIDIA cotiza a 187.69 USD hoy según los datos.', [call('get_quote', { ticker: 'NVDA' })]); expect(loadMemory()).toEqual([]);
    recordAnswer('¿SOL?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' })]); expect(loadMemory().length).toBe(1);
    clearMemory(); expect(loadMemory()).toEqual([]);
    setMemoryOn(false); recordAnswer('¿SOL?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' })]);
    expect(loadMemory()).toEqual([]); expect(memoryNote('solana')).toBe('');
  });
  it('olvida lo que tiene más de 60 días', () => {
    const old = Date.now() - 61 * 86_400_000;
    recordAnswer('¿SOL?', ANSWER, [call('get_performance', { ticker: 'SOL-USD' })], old);
    expect(loadMemory()).toEqual([]);
  });
  it('el prompt pide no repetir lo ya explicado', () => {
    expect(SYSTEM_PROMPT).toMatch(/CONTINUIDAD/); expect(SYSTEM_PROMPT).toMatch(/NO lo vuelvas a desarrollar/);
  });
});
