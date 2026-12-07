// Ajustes por secciones, código con guiones automáticos + celebración, respuesta que aparece suave y cuestionario de perfil acoplado.
//   cd e2e && node run-ui2.mjs ../dist-server ../e2e-shots
import * as M from './mocks.mjs';
import { browser, check, checks, log, newPage, say, server, shot, sleep, tab, waitAnswer } from './run.mjs';
M.resetApi();
const text = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');

let p = await newPage({ key: '' });
await p.waitForSelector('.tabbar', { timeout: 12000 }); await sleep(1200);
await tab(p, 'settings'); await sleep(900); await shot(p, 'U1-ajustes');
const secs = await p.$$eval('[data-sec]', (b) => b.map((x) => x.dataset.sec).join());
check('Ajustes es una lista corta de secciones (cuenta, notificaciones, apariencia, privacidad, beta, fuentes, ayuda)', secs === 'account,notify,look,privacy,beta,diag,help', secs);
check('la portada ya no muestra botones sueltos (borrar, canjear, verificar)', !(await p.$('#s-wipe')) && !(await p.$('#s-redeem')) && !(await p.$('#s-probe')));
const over = await p.evaluate(() => [...document.querySelectorAll('.view.active *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 0.5; }).length);
check('nada se sale de la pantalla en Ajustes', over === 0, String(over));
for (const s of ['notify', 'look', 'privacy', 'beta', 'diag', 'help']) {
  await p.evaluate((x) => document.querySelector(`[data-sec="${x}"]`).click(), s); await sleep(500);
  const ok = await p.evaluate(() => !!document.querySelector('#s-back') && !!document.querySelector('.set-bar-t')?.textContent);
  check(`la sección "${s}" abre con título y botón para volver`, ok);
  await shot(p, `U2-sec-${s}`);
  await p.click('#s-back'); await sleep(450);
}
check('volver deja la lista de secciones', (await p.$$('[data-sec]')).length === 7);

// ---- código con guiones automáticos y celebración
await p.evaluate(() => document.querySelector('[data-sec="account"]').click()); await sleep(600);
await p.type('#s-code', 'fatest2222', { delay: 30 });
const v = await p.$eval('#s-code', (e) => e.value);
check('el código se acomoda solo con guiones mientras se escribe', v === 'FA-TEST-2222', v);
await shot(p, 'U3-codigo');
await p.click('#s-redeem');
await p.waitForSelector('.celebrate.on', { timeout: 6000 }); await sleep(900); await shot(p, 'U4-celebracion');
const cel = await text(p, '.celebrate');
check('al canjear aparece la celebración a pantalla completa con el plan', /Felicitaciones/.test(cel) && /tester/.test(cel) && /Plus/.test(cel), cel);
const full = await p.$eval('.celebrate', (e) => { const r = e.getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; });
check('la celebración ocupa toda la pantalla y tiene confeti', full && !!(await p.$('.celebrate canvas')));
await p.click('.cel-ok'); await sleep(500);
check('se cierra con el botón', !(await p.$('.celebrate')));
// con movimiento reducido: la respuesta aparece con un fundido corto, sin cascada


// ---- respuesta que aparece suave + cuestionario acoplado
await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await tab(p, 'chat'); await sleep(600);
await say(p, '¿Me recomendás comprar bitcoin?');
await p.waitForFunction(() => document.querySelectorAll('.m-ai .md').length >= 1, { timeout: 20000 }); await sleep(120);
const rw = await p.$$eval('.m-ai .md .rw', (s) => ({ n: s.length, delays: s.slice(0, 5).map((x) => x.style.animationDelay) }));
check('la respuesta nueva aparece palabra por palabra con un fundido (no de golpe)', rw.n > 3 && rw.delays[0] === '0ms' && rw.delays[1] !== '0ms', JSON.stringify(rw));
await shot(p, 'U5-revelado');
await p.waitForSelector('.pq-dock', { timeout: 6000 }); await sleep(800);
const dockPos = await p.evaluate(() => { const d = document.querySelector('.pq-dock').getBoundingClientRect(), f = document.querySelector('#c-form').getBoundingClientRect(); return { above: d.bottom <= f.top + 1, visible: d.top >= 0 && d.bottom <= innerHeight }; });
check('el cuestionario aparece acoplado justo encima del cuadro de texto y a la vista', dockPos.above && dockPos.visible, JSON.stringify(dockPos));
await shot(p, 'U6-cuestionario');
await p.click('.pq-opt[data-o="0"]'); await sleep(150); await p.click('.pq-opt[data-o="2"]'); await sleep(200);
check('la primera pregunta deja elegir varias opciones', (await p.$$('.pq-opt.on')).length === 2);
await shot(p, 'U7-varias');
await p.click('[data-a="next"]'); await sleep(450);
await p.click('.pq-opt[data-o="1"]'); await sleep(700);   // riesgo: única, avanza sola
check('el riesgo es de una sola opción y avanza solo', /Pregunta 3 de 4/.test(await text(p, '.pq-count')), await text(p, '.pq-count'));
await p.click('.pq-opt[data-o="2"]'); await p.type('.pq-other', 'y algo de corto'); await sleep(150); await p.click('[data-a="next"]'); await sleep(450);
await p.click('.pq-opt[data-o="1"]'); await sleep(150); await p.click('[data-a="next"]'); await sleep(600);
const prof = await p.evaluate(() => JSON.parse(localStorage.getItem('finagent.profile.v1') ?? 'null'));
check('al terminar se guarda el perfil con todas las respuestas (incluida la escrita)', prof?.strategy === 'Largo plazo (comprar y mantener), Dividendos e ingresos' && prof?.horizon === 'Más de 5 años, y algo de corto', JSON.stringify(prof));
check('el cuestionario se cierra y se envía el perfil al chat', !(await p.$('.pq-dock')) && /Mi perfil: estrategia/.test(await text(p, '#c-scroll')));
await waitAnswer(p, 2).catch(() => {}); await sleep(800); await shot(p, 'U8-tras-perfil');

const bad = checks.filter((c) => !c.ok);
console.log(`\nRESULTADO (ajustes, código, chat): ${checks.length - bad.length}/${checks.length} verificaciones OK`);
console.log('ERRORES DE PÁGINA:', JSON.stringify(log.errors, null, 1));
await browser.close(); server.close();
process.exit(bad.length || log.errors.length ? 1 : 0);
