import { describe, expect, it, vi } from 'vitest';
import { FinancialAgent } from '../src/agent';
import { ModelManager } from '../src/models';
const Agent = class { constructor(o: any) { return new FinancialAgent({ apiKey: '', models: new ModelManager(), ...o }); } } as any;
import { ServerBusyError } from '../src/server';

const okText = (text: string) => ({ data: { candidates: [{ content: { role: 'model', parts: [{ text }] } }] }, turn: 't1' });

describe('modo servidor: si Gemini falla un momento, la app espera y reintenta sola', () => {
  it('con una espera corta ("ocupado" o cupo por minuto) reintenta una vez y responde, mostrando la cuenta regresiva', async () => {
    vi.useFakeTimers();
    let n = 0; const status: string[] = [];
    const transport = { generate: vi.fn(async () => { n++; if (n === 1) throw new ServerBusyError('busy', 3); return okText('Listo, acá tenés la respuesta.'); }) };
    const agent = new Agent({ transport } as any);
    const p = agent.ask('hola', { onStatus: (m: string) => status.push(m) } as any);
    await vi.runAllTimersAsync();
    const r: any = await p;
    expect(n).toBe(2); expect(JSON.stringify(r)).toContain('Listo');
    expect(status.some((s) => /reintento en 3 s/.test(s))).toBe(true);
    vi.useRealTimers();
  });
  it('con una espera larga o si vuelve a fallar, muestra el error (no insiste para siempre)', async () => {
    vi.useFakeTimers();
    const transport = { generate: vi.fn(async () => { throw new ServerBusyError('busy', 3); }) };
    const p = new Agent({ transport } as any).ask('hola', {} as any).catch((e: any) => e);
    await vi.runAllTimersAsync();
    expect((await p).name).toBe('ServerBusyError'); expect(transport.generate).toHaveBeenCalledTimes(2);
    const long = { generate: vi.fn(async () => { throw new ServerBusyError('capacity', 600, 'minute'); }) };
    const q = new Agent({ transport: long } as any).ask('hola', {} as any).catch((e: any) => e);
    await vi.runAllTimersAsync();
    expect((await q).kind).toBe('capacity'); expect(long.generate).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
