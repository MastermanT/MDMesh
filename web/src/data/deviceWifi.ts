// A device's saved Wi-Fi networks, from its wifi.list results in command history (protocol 1.13, agent 0.7.0), and the
// wifi.save / wifi.remove commands that change them. Device-supplied JSON, so every field is checked before the page
// reads it.
import type { CommandHistoryItem, QueueCommandRequest } from '../api/commands';

export const WIFI_LIST = 'wifi.list';
/** The capability token an agent that answers wifi.list advertises; the server holds the command from others. */
export const WIFI_NETWORKS_CAPABILITY = 'device.wifiNetworks';
/** The agent release that answers wifi.list, wifi.save and wifi.remove. */
export const WIFI_NETWORKS_AGENT = '0.7.0';
export const WIFI_SAVE = 'wifi.save';
export const WIFI_REMOVE = 'wifi.remove';
/** The capability token an agent that saves and removes networks advertises. */
export const WIFI_NETWORKS_EDIT_CAPABILITY = 'device.wifiNetworksEdit';
/** Commands whose result is the list of saved networks: a save or removal answers with the list after it. */
const LIST_RESULTS: readonly string[] = [WIFI_LIST, WIFI_SAVE, WIFI_REMOVE];

export type NetworkSecurity = 'open' | 'wep' | 'wpa' | 'wpa3' | 'owe' | 'eap' | 'other';
export type MacRandomization = 'none' | 'persistent' | 'nonPersistent' | 'auto';

export interface NetworkProxy {
  host?: string;
  port?: number;
  exclusions: string[];
  pacUrl?: string;
}

export interface SavedNetwork {
  networkId: number;
  ssid: string;
  security: NetworkSecurity;
  hidden: boolean;
  /** Absent below Android 13, where an app can't read it. */
  macRandomization?: MacRandomization;
  proxy?: NetworkProxy;
  connected: boolean;
}

export interface WifiList {
  /** The networks of the newest list Android gave, an earlier read's when the newest found Location off. */
  networks: SavedNetwork[];
  /** Location was off on the device at the newest read, so Android listed no networks then. */
  locationOff: boolean;
  /** The server's completion time of the newest read. */
  readAt?: number;
  /** When `networks` were listed: the newest read's time, or the earlier read's. Absent when no read listed any. */
  listedAt?: number;
}

const SECURITIES: readonly string[] = ['open', 'wep', 'wpa', 'wpa3', 'owe', 'eap', 'other'];
const MAC_SETTINGS: readonly string[] = ['none', 'persistent', 'nonPersistent', 'auto'];

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

function normaliseProxy(v: unknown): NetworkProxy | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { host, port, exclusions, pacUrl } = v as Record<string, unknown>;
  const proxy: NetworkProxy = {
    host: text(host),
    port: typeof port === 'number' && Number.isInteger(port) && port > 0 ? port : undefined,
    exclusions: Array.isArray(exclusions) ? exclusions.filter((e): e is string => typeof e === 'string' && !!e) : [],
    pacUrl: text(pacUrl),
  };
  return proxy.host || proxy.pacUrl ? proxy : undefined;
}

/**
 * A list's networks: entries without a numeric id or a name are dropped, as is a second entry for the same id. An
 * unknown security type reads as `other`, an unknown MAC setting as not reported.
 */
export function normaliseNetworks(v: unknown): SavedNetwork[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<number>();
  const out: SavedNetwork[] = [];
  for (const n of v as unknown[]) {
    if (!n || typeof n !== 'object') continue;
    const { networkId, ssid, security, hidden, macRandomization, proxy, connected } = n as Record<string, unknown>;
    if (typeof networkId !== 'number' || !Number.isInteger(networkId) || seen.has(networkId)) continue;
    if (typeof ssid !== 'string' || !ssid) continue;
    seen.add(networkId);
    out.push({
      networkId,
      ssid,
      security: typeof security === 'string' && SECURITIES.includes(security) ? (security as NetworkSecurity) : 'other',
      hidden: hidden === true,
      macRandomization:
        typeof macRandomization === 'string' && MAC_SETTINGS.includes(macRandomization)
          ? (macRandomization as MacRandomization)
          : undefined,
      proxy: normaliseProxy(proxy),
      connected: connected === true,
    });
  }
  return out;
}

/** A finished list's result (a wifi.list, or a save or removal's list after it), or null when it doesn't parse. */
function parseList(c: CommandHistoryItem): { networks: unknown; locationOff: boolean } | null {
  if (!LIST_RESULTS.includes(c.type) || c.status !== 'done' || !c.detail) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(c.detail);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const { networks, locationOff } = parsed as Record<string, unknown>;
  return { networks, locationOff: locationOff === true };
}

/**
 * The newest finished list in the history (newest first, as the server sends it) whose result parses. When it
 * found Location off, the networks are the newest earlier list's, so the tab keeps showing what it last knew. Null when
 * there is none in the recent commands the server sends.
 */
export function latestWifiList(history: readonly CommandHistoryItem[]): WifiList | null {
  let newest: WifiList | null = null;
  for (const c of history) {
    const read = parseList(c);
    if (!read) continue;
    if (!newest) newest = { networks: [], locationOff: read.locationOff, readAt: c.completedAt };
    if (read.locationOff) continue;
    return { ...newest, networks: normaliseNetworks(read.networks), listedAt: c.completedAt };
  }
  return newest;
}

/** The connected network first, then by name, ignoring case and accents. */
export function connectedThenName(a: SavedNetwork, b: SavedNetwork): number {
  return (
    Number(b.connected) - Number(a.connected) ||
    a.ssid.localeCompare(b.ssid, undefined, { sensitivity: 'base' }) ||
    a.networkId - b.networkId
  );
}

/** The security types a network can be saved with (WPA3 needs Android 11 on the device). */
export type NewNetworkSecurity = 'open' | 'wep' | 'wpa' | 'wpa3';

/** A network to save, as the Add network form holds it. */
export interface NewNetwork {
  ssid: string;
  security: NewNetworkSecurity;
  password: string;
  hidden: boolean;
}

/** What is wrong with a field of a network to save, as the agent checks it too (WifiNetworkWriter.problem). */
export type NetworkProblem = 'ssid' | 'openPassword' | 'wepKey' | 'wpaPassword' | 'wpa3Password';

const MAX_SSID_BYTES = 32;
const PASSPHRASE = /^[\x20-\x7e]{8,63}$/;
const HEX_KEY = /^[0-9a-fA-F]{64}$/;
/** A 64- or 128-bit WEP key: 5 or 13 characters, or 10 or 26 hex digits. */
const WEP_KEY = /^(?:[\x20-\x7e]{5}|[\x20-\x7e]{13}|[0-9a-fA-F]{10}|[0-9a-fA-F]{26})$/;

/** The first problem of `n`, or null when the agent would take it. */
export function networkProblem(n: NewNetwork): NetworkProblem | null {
  const bytes = new TextEncoder().encode(n.ssid).length;
  if (bytes === 0 || bytes > MAX_SSID_BYTES) return 'ssid';
  if (n.security === 'open') return n.password ? 'openPassword' : null;
  if (n.security === 'wep') return WEP_KEY.test(n.password) ? null : 'wepKey';
  if (n.security === 'wpa3') return PASSPHRASE.test(n.password) ? null : 'wpa3Password';
  return PASSPHRASE.test(n.password) || HEX_KEY.test(n.password) ? null : 'wpaPassword';
}

/** wifi.save for `n`, gated on the agent's capability. The name is sent as typed: spaces are part of a name. */
export function saveRequest(n: NewNetwork): QueueCommandRequest {
  const payload = { ssid: n.ssid, security: n.security, password: n.security === 'open' ? undefined : n.password, hidden: n.hidden };
  return { type: WIFI_SAVE, requiresCapability: WIFI_NETWORKS_EDIT_CAPABILITY, payload: JSON.stringify(payload) };
}

/** wifi.remove for `n`; its name lets the agent find the network it's on when Android hides the connection's id. */
export function removeRequest(n: SavedNetwork): QueueCommandRequest {
  return {
    type: WIFI_REMOVE,
    requiresCapability: WIFI_NETWORKS_EDIT_CAPABILITY,
    payload: JSON.stringify({ networkId: n.networkId, ssid: n.ssid }),
  };
}
