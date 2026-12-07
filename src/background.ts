// Mantiene viva la respuesta del asistente cuando la persona sale de la app (Android congela la red de las apps en segundo plano).
// Un servicio en primer plano existe SOLO mientras el asistente está respondiendo: arranca con la consulta (la app está a la vista; Android 12+ no deja
// arrancarlo desde el fondo) y se apaga al terminar, fallar o cancelar. Mientras no hay consulta en curso no corre nada y no gasta batería.
import { Capacitor } from '@capacitor/core';
import { ForegroundService, ServiceType } from '@capawesome-team/capacitor-android-foreground-service';
import { onAgentActivity } from './agentActivity';
import { getLang } from './i18n';
import { aiMessage } from './notifyTexts';

const FGS_ID = 7010;
const MAX_MS = 6 * 60_000;   // tope de seguridad: si algo quedara colgado, el servicio se apaga solo
let active = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export const keepAliveActive = () => active;

export async function startKeepAlive(): Promise<boolean> {
  if (active || !Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return active;
  try {
    const m = aiMessage(getLang(), 'progress');
    await ForegroundService.startForegroundService({ id: FGS_ID, title: m.title, body: m.body, smallIcon: 'ic_stat_finagent', silent: true, notificationChannelId: 'ai_status', serviceType: 1 as ServiceType });
    active = true;
    clearTimeout(timer);
    timer = setTimeout(() => { void stopKeepAlive(); }, MAX_MS);
  } catch { /* sin servicio la respuesta funciona igual con la app a la vista */ }
  return active;
}

export async function stopKeepAlive(): Promise<void> {
  clearTimeout(timer);
  if (!active) return;
  active = false;
  try { await ForegroundService.stopForegroundService(); } catch { /* ya estaba apagado */ }
}

export function installKeepAlive(): void {
  onAgentActivity((a) => {
    if (a.phase === 'start') void startKeepAlive();
    else if (a.phase === 'done' || a.phase === 'fail' || a.phase === 'aborted') void stopKeepAlive();
  });
}
