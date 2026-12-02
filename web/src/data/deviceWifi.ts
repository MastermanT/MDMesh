// A device's saved Wi-Fi networks, from its wifi.list results in command history (protocol 1.13, agent 0.7.0).
// Device-supplied JSON, so every field is checked before the page reads it.
import type { CommandHistoryItem, DeviceState } from '../api/commands';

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

/** A finished wifi.list's result, or null when it doesn't parse. */
function parseList(c: CommandHistoryItem): { networks: unknown; locationOff: boolean } | null {
  if (c.type !== WIFI_LIST || c.status !== 'done' || !c.detail) return null;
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
 * The newest finished wifi.list in the history (newest first, as the server sends it) whose result parses. When it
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

/**
 * The list the device reports on check-in (protocol 1.13), as of its last check-in. The report leaves out which
 * network is connected (it changes with every switch), so `connectedSsid` (the telemetry's) marks it. Null when the
 * device has reported none (an older agent).
 */
export function reportedWifiList(state: DeviceState | null | undefined, connectedSsid?: string | null): WifiList | null {
  if (!state?.wifiNetworks && !state?.wifiLocationOff) return null;
  let parsed: unknown;
  try {
    parsed = state.wifiNetworks ? JSON.parse(state.wifiNetworks) : undefined;
  } catch {
    parsed = undefined;
  }
  const networks = normaliseNetworks(parsed).map((n) => ({ ...n, connected: !!connectedSsid && n.ssid === connectedSsid }));
  const locationOff = state.wifiLocationOff === true;
  const readAt = state.updatedAt ?? undefined;
  const listedAt = parsed === undefined ? undefined : locationOff ? (state.wifiNetworksAt ?? undefined) : readAt;
  return { networks, locationOff, readAt, listedAt };
}

/**
 * The newer of the device's reported list and the latest wifi.list in the history. When that one found Location off
 * with no earlier list of its own, the other's list stays shown under the note.
 */
export function currentWifiList(
  history: readonly CommandHistoryItem[],
  state: DeviceState | null | undefined,
  connectedSsid?: string | null,
): WifiList | null {
  const read = latestWifiList(history);
  const reported = reportedWifiList(state, connectedSsid);
  if (!read || !reported) return read ?? reported;
  const [newer, older] = (read.readAt ?? 0) > (reported.readAt ?? 0) ? [read, reported] : [reported, read];
  if (newer.listedAt === undefined && older.listedAt !== undefined) {
    return { ...newer, networks: older.networks, listedAt: older.listedAt };
  }
  return newer;
}

/** The connected network first, then by name, ignoring case and accents. */
export function connectedThenName(a: SavedNetwork, b: SavedNetwork): number {
  return (
    Number(b.connected) - Number(a.connected) ||
    a.ssid.localeCompare(b.ssid, undefined, { sensitivity: 'base' }) ||
    a.networkId - b.networkId
  );
}
