// Iconos Lucide (licencia ISC), importados como texto y empaquetados solo los usados.
import circleUser from 'lucide-static/icons/circle-user-round.svg?raw';
import palette from 'lucide-static/icons/palette.svg?raw';
import flask from 'lucide-static/icons/flask-conical.svg?raw';
import lifeBuoy from 'lucide-static/icons/life-buoy.svg?raw';
import gift from 'lucide-static/icons/gift.svg?raw';
import partyPopper from 'lucide-static/icons/party-popper.svg?raw';
import ticket from 'lucide-static/icons/ticket.svg?raw';
import brain from 'lucide-static/icons/brain.svg?raw';
import serverCog from 'lucide-static/icons/server-cog.svg?raw';
import logOut from 'lucide-static/icons/log-out.svg?raw';
import listChecks from 'lucide-static/icons/list-checks.svg?raw';
import eye from 'lucide-static/icons/eye.svg?raw';
import eyeOff from 'lucide-static/icons/eye-off.svg?raw';
import atSign from 'lucide-static/icons/at-sign.svg?raw';
import userPen from 'lucide-static/icons/user-pen.svg?raw';
import mail from 'lucide-static/icons/mail.svg?raw';
import activity from 'lucide-static/icons/activity.svg?raw';
import arrowDown from 'lucide-static/icons/arrow-down.svg?raw';
import arrowUp from 'lucide-static/icons/arrow-up.svg?raw';
import arrowUpRight from 'lucide-static/icons/arrow-up-right.svg?raw';
import bitcoin from 'lucide-static/icons/bitcoin.svg?raw';
import candles from 'lucide-static/icons/chart-candlestick.svg?raw';
import lineChart from 'lucide-static/icons/chart-line.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';
import checkCircle from 'lucide-static/icons/circle-check.svg?raw';
import chevronLeft from 'lucide-static/icons/chevron-left.svg?raw';
import clock from 'lucide-static/icons/clock.svg?raw';
import dollar from 'lucide-static/icons/dollar-sign.svg?raw';
import externalLink from 'lucide-static/icons/external-link.svg?raw';
import flame from 'lucide-static/icons/flame.svg?raw';
import gauge from 'lucide-static/icons/gauge.svg?raw';
import globe from 'lucide-static/icons/globe.svg?raw';
import house from 'lucide-static/icons/house.svg?raw';
import info from 'lucide-static/icons/info.svg?raw';
import keyRound from 'lucide-static/icons/key-round.svg?raw';
import landmark from 'lucide-static/icons/landmark.svg?raw';
import layers from 'lucide-static/icons/layers.svg?raw';
import lock from 'lucide-static/icons/lock.svg?raw';
import monitor from 'lucide-static/icons/monitor.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';
import newspaper from 'lucide-static/icons/newspaper.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import refresh from 'lucide-static/icons/refresh-cw.svg?raw';
import scale from 'lucide-static/icons/scale.svg?raw';
import search from 'lucide-static/icons/search.svg?raw';
import send from 'lucide-static/icons/send.svg?raw';
import settings from 'lucide-static/icons/settings.svg?raw';
import shield from 'lucide-static/icons/shield-check.svg?raw';
import sparkles from 'lucide-static/icons/sparkles.svg?raw';
import star from 'lucide-static/icons/star.svg?raw';
import sun from 'lucide-static/icons/sun.svg?raw';
import trash from 'lucide-static/icons/trash-2.svg?raw';
import trendDown from 'lucide-static/icons/trending-down.svg?raw';
import trendUp from 'lucide-static/icons/trending-up.svg?raw';
import warn from 'lucide-static/icons/triangle-alert.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';
import zap from 'lucide-static/icons/zap.svg?raw';
import copy from 'lucide-static/icons/copy.svg?raw';
import ellipsis from 'lucide-static/icons/ellipsis.svg?raw';
import menu from 'lucide-static/icons/menu.svg?raw';
import messageSquare from 'lucide-static/icons/message-square.svg?raw';
import pencil from 'lucide-static/icons/pencil.svg?raw';
import rotateCcw from 'lucide-static/icons/rotate-ccw.svg?raw';
import square from 'lucide-static/icons/square.svg?raw';
import squarePen from 'lucide-static/icons/square-pen.svg?raw';
import sliders from 'lucide-static/icons/sliders-horizontal.svg?raw';
import crown from 'lucide-static/icons/crown.svg?raw';
import gem from 'lucide-static/icons/gem.svg?raw';
import badgeCheck from 'lucide-static/icons/badge-check.svg?raw';
import paperclip from 'lucide-static/icons/paperclip.svg?raw';
import mic from 'lucide-static/icons/mic.svg?raw';
import volume2 from 'lucide-static/icons/volume-2.svg?raw';
import thumbsUp from 'lucide-static/icons/thumbs-up.svg?raw';
import flag from 'lucide-static/icons/flag.svg?raw';
import thumbsDown from 'lucide-static/icons/thumbs-down.svg?raw';
import calculator from 'lucide-static/icons/calculator.svg?raw';
import radar from 'lucide-static/icons/radar.svg?raw';
import fileText from 'lucide-static/icons/file-text.svg?raw';
import camera from 'lucide-static/icons/camera.svg?raw';
import chevronRight from 'lucide-static/icons/chevron-right.svg?raw';
import bell from 'lucide-static/icons/bell.svg?raw';
import bellRing from 'lucide-static/icons/bell-ring.svg?raw';
import moonStar from 'lucide-static/icons/moon-star.svg?raw';

const ICONS = { eye, eyeOff, atSign, userPen, mail, circleUser, palette, flask, lifeBuoy, gift, partyPopper, ticket, brain, serverCog, logOut, listChecks, bell, bellRing, moonStar, activity, arrowDown, arrowUp, arrowUpRight, bitcoin, candles, lineChart, check, checkCircle, chevronLeft, clock, dollar,
  externalLink, flame, gauge, globe, house, info, keyRound, landmark, layers, lock, monitor, moon, newspaper, plus, refresh, scale,
  search, send, settings, shield, sparkles, star, sun, trash, trendDown, trendUp, warn, x, zap,
  copy, ellipsis, menu, messageSquare, pencil, rotateCcw, square, squarePen, sliders, crown, gem, badgeCheck, volume2, paperclip, mic, thumbsUp, thumbsDown, flag, calculator, radar, fileText, camera, chevronRight } as const;
export type IconName = keyof typeof ICONS;

/** Devuelve el HTML de un icono (hereda el color del texto). `fill` rellena la forma (ej. estrella activa). */
export function icon(name: IconName, size = 20, fill = false): string {
  const svg = ICONS[name].replace(/<!--[\s\S]*?-->/g, '').replace(/\s(width|height)="24"/g, '').replace('class="lucide', 'class="x lucide');
  return `<span class="ic" style="--s:${size}px">${fill ? svg.replace('fill="none"', 'fill="currentColor"') : svg}</span>`;
}
