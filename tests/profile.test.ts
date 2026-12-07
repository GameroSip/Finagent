import { beforeEach, describe, expect, it } from 'vitest';
import { PROFILE_QUESTIONS, PROFILE_TEXTS, isAdviceQuestion, loadProfile, profileLine, profileMessage, saveProfile } from '../src/profile';
import { SYSTEM_PROMPT } from '../src/prompt';
import { setLang } from '../src/i18n';

beforeEach(() => { const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; setLang('es'); });

describe('detección de preguntas de decisión', () => {
  it('reconoce "¿me recomendás…?" y variantes en tres idiomas', () => {
    for (const q of ['¿Me recomendás comprar bitcoin?', 'conviene comprar dólares ahora?', '¿Vale la pena invertir en Apple?', 'Should I buy Tesla?', 'Is it a good time to invest in gold?', 'Você recomenda comprar ações da Petrobras?']) expect(isAdviceQuestion(q), q).toBe(true);
  });
  it('no se activa con consultas de datos ni con preguntas conceptuales', () => {
    for (const q of ['¿Cuánto cotiza Apple?', 'Resumen del mercado de hoy', '¿Qué es un ETF?', 'what is a dividend', 'hola']) expect(isAdviceQuestion(q), q).toBe(false);
  });
});
describe('perfil', () => {
  it('se guarda limpio, se vuelve a leer y rechaza datos incompletos', () => {
    expect(loadProfile()).toBeNull();
    saveProfile({ strategy: '  Largo   plazo ', risk: 'Medio', horizon: 'Más de 5 años', goal: 'x'.repeat(500) });
    const p = loadProfile()!;
    expect(p.strategy).toBe('Largo plazo'); expect(p.goal.length).toBe(160);
    (globalThis as any).localStorage.setItem('finagent.profile.v1', JSON.stringify({ strategy: 'a' }));
    expect(loadProfile()).toBeNull();
  });
  it('el mensaje de perfil sale en el idioma de la persona y no pide comprar ni vender', () => {
    const p = { strategy: 'Largo plazo', risk: 'Medio', horizon: '1–5', goal: 'Crecer' };
    expect(profileLine(p)).toBe('Mi perfil: estrategia Largo plazo; riesgo Medio; plazo 1–5; objetivo Crecer.');
    setLang('en'); expect(profileMessage(p)).toMatch(/^My profile: strategy Largo plazo;.*without telling me to buy or sell\.$/);
  });
  it('cada pregunta tiene opciones y ningún texto del cuestionario da órdenes de compra o venta', () => {
    for (const q of PROFILE_QUESTIONS) expect(q.options.length).toBeGreaterThanOrEqual(3);
    for (const x of PROFILE_TEXTS.filter((s) => !/sin decirme/.test(s))) expect(/\b(comprá|vendé|comprar ya|vender ya)\b/i.test(x), x).toBe(false);
  });
});
describe('instrucciones del asistente', () => {
  it('piden tono humano y variado, escenarios por perfil, y siguen prohibiendo veredictos de compra/venta', () => {
    expect(SYSTEM_PROMPT).toMatch(/TONO/); expect(SYSTEM_PROMPT).toMatch(/Variá la forma de abrir y cerrar/);
    expect(SYSTEM_PROMPT).toMatch(/no digas "comprá" ni "vendé"/); expect(SYSTEM_PROMPT).toMatch(/cuestionario rápido/);
    expect(SYSTEM_PROMPT).toMatch(/La decisión es de la persona/);
  });
});
