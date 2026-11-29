// A device's saved Wi-Fi networks, from its wifi.list results in command history (protocol 1.13, agent 0.7.0).
// Device-supplied JSON, so every field is checked before the page reads it.
import type { CommandHistoryItem } from '../api/commands';

export const WIFI_LIST = 'wifi.list';
/** The capability token an agent that answers wifi.list advertises; the server holds the command from others. */
export const WIFI_NETWORKS_CAPABILITY = 'device.wifiNetworks';
/** The agent release that answers wifi.list. */
export const WIFI_NETWORKS_AGENT = '0.7.0';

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
  networks: SavedNetwork[];
  /** Location was off on the device, so Android listed no networks. */
  locationOff: boolean;
  /** The server's completion time of the command. */
  readAt?: number;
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

/**
 * The newest finished wifi.list in the history (newest first, as the server sends it) whose result parses. Null when
 * there is none in the recent commands the server sends.
 */
export function latestWifiList(history: readonly CommandHistoryItem[]): WifiList | null {
  for (const c of history) {
    if (c.type !== WIFI_LIST || c.status !== 'done' || !c.detail) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(c.detail);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const { networks, locationOff } = parsed as Record<string, unknown>;
    return { networks: normaliseNetworks(networks), locationOff: locationOff === true, readAt: c.completedAt };
  }
  return null;
}

/** The connected network first, then by name, ignoring case and accents. */
export function connectedThenName(a: SavedNetwork, b: SavedNetwork): number {
  return (
    Number(b.connected) - Number(a.connected) ||
    a.ssid.localeCompare(b.ssid, undefined, { sensitivity: 'base' }) ||
    a.networkId - b.networkId
  );
}
