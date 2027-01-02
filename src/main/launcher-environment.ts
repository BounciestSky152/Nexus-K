import { readFileSync } from 'node:fs';
import { externalFontEnvironment } from './launcher-fonts.js';

/** The marker is set only by the pre-GTK wrapper, not by desktop launch paths. */
export function launcherSteamImeActive(environment: NodeJS.ProcessEnv = process.env, platform = process.platform): boolean {
  return platform === 'linux' && environment.XODUS_NEXUS_STEAM_IME === '1'
    && environment.GTK_IM_MODULE === 'simple'
    && Boolean(environment.XDG_CURRENT_DESKTOP?.split(':').some(value => value.toLowerCase() === 'gamescope'));
}

/** Keep launcher-only native UI workarounds out of games and external tools. */
/** Native file dialogs are separate top-level windows that gamescope neither
 * raises nor routes input to, so Gaming Mode must not open them. */
export function nativeDialogsAvailable(environment: NodeJS.ProcessEnv = process.env): boolean {
  return !environment.XDG_CURRENT_DESKTOP?.split(':').some(value => value.toLowerCase() === 'gamescope');
}

// Firmware (DMI) names: Steam Deck LCD and OLED, ROG Ally and Xbox Ally, Legion Go, MSI Claw,
// AYANEO, OneXPlayer, GPD, ZOTAC Zone and AYN Loki.
const handheldModels = [/\bValve\b.*\b(Jupiter|Galileo)\b/i, /\bROG (Xbox )?Ally\b|\bRC7[123][A-Z]*\b/i, /\bLegion Go\b/i, /\bMicro-Star\b.*\bClaw\b/i,
  /\bAYANEO\b|\bAYADEVICE\b/i, /\bONE-?NETBOOK\b|\bONEXPLAYER\b/i, /^GPD\b/i, /\bZOTAC GAMING ZONE\b/i, /\bAYN\b.*\bLoki\b/i];
const dmiFields = ['sys_vendor', 'product_name', 'product_family', 'product_version'];

/** A handheld PC, or Steam's Gaming Mode: the launcher's Auto layout is Handheld there. */
export function handheldDevice(environment: NodeJS.ProcessEnv = process.env, platform = process.platform,
  read: (file: string) => string = file => readFileSync(file, 'utf8')): boolean {
  if (platform !== 'linux') return false;
  if (environment.SteamDeck === '1' || !nativeDialogsAvailable(environment)) return true;
  return handheldModels.some(model => model.test(firmwareIdentity(read)));
}

/** A Steam Deck (LCD or OLED): its button hints show the Deck's own buttons. */
export function steamDeck(environment: NodeJS.ProcessEnv = process.env, platform = process.platform,
  read: (file: string) => string = file => readFileSync(file, 'utf8')): boolean {
  if (platform !== 'linux') return false;
  return environment.SteamDeck === '1' || handheldModels[0].test(firmwareIdentity(read));
}

const firmwareIdentity = (read: (file: string) => string) =>
  dmiFields.map(field => { try { return read(`/sys/devices/virtual/dmi/id/${field}`).trim(); } catch { return ''; } }).join(' ');

export function externalLauncherEnvironment(source: NodeJS.ProcessEnv = process.env, platform = process.platform): NodeJS.ProcessEnv {
  const environment = externalFontEnvironment(source);
  if (launcherSteamImeActive(environment, platform)) environment.GTK_IM_MODULE = 'Steam';
  delete environment.XODUS_NEXUS_STEAM_IME;
  return environment;
}
