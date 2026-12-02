import { describe, expect, it } from 'vitest';
import type { CommandHistoryItem } from '../api/commands';
import { connectedThenName, currentWifiList, latestWifiList, normaliseNetworks, reportedWifiList } from './deviceWifi';

const cmd = (id: number, status: string, detail: string | null, type = 'wifi.list'): CommandHistoryItem => ({
  id,
  type,
  status,
  detail,
  completedAt: 1000 + id,
});

describe('normaliseNetworks', () => {
  it('keeps what it can read of device-supplied entries', () => {
    expect(
      normaliseNetworks([
        { networkId: 1, ssid: 'Office', security: 'wpa', hidden: true, macRandomization: 'persistent', connected: true },
        { networkId: 2, ssid: 'Odd', security: 'wpa9', macRandomization: 'sometimes', proxy: { port: 80 } },
        { networkId: 3, ssid: 'Proxy', security: 'open', proxy: { host: 'p.lan', port: -1, exclusions: ['*.lan', 7] } },
      ]),
    ).toEqual([
      { networkId: 1, ssid: 'Office', security: 'wpa', hidden: true, macRandomization: 'persistent', proxy: undefined, connected: true },
      // An unknown security reads as other, an unknown MAC setting as not reported, a proxy without a host or PAC as none.
      { networkId: 2, ssid: 'Odd', security: 'other', hidden: false, macRandomization: undefined, proxy: undefined, connected: false },
      {
        networkId: 3,
        ssid: 'Proxy',
        security: 'open',
        hidden: false,
        macRandomization: undefined,
        proxy: { host: 'p.lan', port: undefined, exclusions: ['*.lan'], pacUrl: undefined },
        connected: false,
      },
    ]);
  });

  it('drops entries without an id or a name, and a second entry for an id', () => {
    const out = normaliseNetworks([
      { ssid: 'No id', security: 'open' },
      { networkId: 1.5, ssid: 'Fraction', security: 'open' },
      { networkId: 4, ssid: '', security: 'open' },
      { networkId: 5, ssid: 'First', security: 'open' },
      { networkId: 5, ssid: 'Second', security: 'open' },
      null,
      'text',
    ]);
    expect(out.map((n) => n.ssid)).toEqual(['First']);
    expect(normaliseNetworks({ networks: [] })).toEqual([]);
  });
});

describe('latestWifiList', () => {
  it('takes the newest finished list that parses, skipping other commands, failures and broken JSON', () => {
    const history = [
      cmd(9, 'pending', null),
      cmd(8, 'done', '{"apps":[]}', 'apps.scan'),
      cmd(7, 'failed', 'no location permission'),
      cmd(6, 'done', '{not json'),
      cmd(5, 'done', JSON.stringify({ networks: [{ networkId: 1, ssid: 'Office', security: 'wpa' }] })),
      cmd(4, 'done', JSON.stringify({ networks: [{ networkId: 2, ssid: 'Old', security: 'open' }] })),
    ];
    const latest = latestWifiList(history);
    expect(latest?.networks.map((n) => n.ssid)).toEqual(['Office']);
    expect(latest?.locationOff).toBe(false);
    expect(latest?.readAt).toBe(1005);
    expect(latest?.listedAt).toBe(1005);
  });

  it('reports Location off, and null without any list', () => {
    expect(latestWifiList([cmd(1, 'done', '{"locationOff":true}')])).toEqual({ networks: [], locationOff: true, readAt: 1001 });
    expect(latestWifiList([cmd(1, 'failed', 'x')])).toBeNull();
  });

  it('keeps the earlier list when the newest read found Location off', () => {
    const history = [
      cmd(7, 'done', '{"locationOff":true}'),
      cmd(6, 'done', '{"locationOff":true}'),
      cmd(5, 'done', JSON.stringify({ networks: [{ networkId: 1, ssid: 'Office', security: 'wpa' }] })),
    ];
    const latest = latestWifiList(history);
    expect(latest?.locationOff).toBe(true);
    expect(latest?.networks.map((n) => n.ssid)).toEqual(['Office']);
    expect(latest?.readAt).toBe(1007);
    expect(latest?.listedAt).toBe(1005);
  });
});

describe('reportedWifiList', () => {
  const networks = JSON.stringify([{ networkId: 1, ssid: 'Office', security: 'wpa' }, { networkId: 2, ssid: 'Guest', security: 'open' }]);

  it('reads the reported list as of the last check-in, the connected network from the telemetry', () => {
    const list = reportedWifiList({ wifiNetworks: networks, wifiNetworksAt: 500, updatedAt: 900 } as never, 'Guest');
    expect(list?.networks.map((n) => [n.ssid, n.connected])).toEqual([['Office', false], ['Guest', true]]);
    expect(list).toMatchObject({ locationOff: false, readAt: 900, listedAt: 900 });
  });

  it('keeps the list with when it arrived under Location off, and is null without a report', () => {
    expect(reportedWifiList({ wifiNetworks: networks, wifiNetworksAt: 500, wifiLocationOff: true, updatedAt: 900 } as never)).toMatchObject({
      locationOff: true,
      readAt: 900,
      listedAt: 500,
    });
    expect(reportedWifiList({ wifiLocationOff: true, updatedAt: 900 } as never)).toEqual({ networks: [], locationOff: true, readAt: 900, listedAt: undefined });
    expect(reportedWifiList({ updatedAt: 900 } as never)).toBeNull();
    expect(reportedWifiList(null)).toBeNull();
  });
});

describe('currentWifiList', () => {
  const state = { wifiNetworks: JSON.stringify([{ networkId: 1, ssid: 'Reported', security: 'wpa' }]), wifiNetworksAt: 1000, updatedAt: 1003 } as never;

  it('takes the newer of the report and the latest read', () => {
    expect(currentWifiList([cmd(1, 'done', JSON.stringify({ networks: [{ networkId: 2, ssid: 'Read', security: 'open' }] }))], state)?.networks[0].ssid).toBe('Reported');
    expect(currentWifiList([cmd(5, 'done', JSON.stringify({ networks: [{ networkId: 2, ssid: 'Read', security: 'open' }] }))], state)?.networks[0].ssid).toBe('Read');
    expect(currentWifiList([], state)?.networks[0].ssid).toBe('Reported');
    expect(currentWifiList([cmd(1, 'done', '{"networks":[]}')], null)?.networks).toEqual([]);
  });

  it('keeps the other list when the newer one found Location off with none of its own', () => {
    const latest = currentWifiList([cmd(5, 'done', '{"locationOff":true}')], state);
    expect(latest).toMatchObject({ locationOff: true, readAt: 1005, listedAt: 1003 });
    expect(latest?.networks[0].ssid).toBe('Reported');
  });
});

describe('connectedThenName', () => {
  it('puts the connected network first, then sorts by name ignoring case', () => {
    const n = (networkId: number, ssid: string, connected = false) =>
      ({ networkId, ssid, security: 'open', hidden: false, connected }) as const;
    const sorted = [n(1, 'beta'), n(2, 'Alpha'), n(3, 'Zulu', true)].sort(connectedThenName);
    expect(sorted.map((x) => x.ssid)).toEqual(['Zulu', 'Alpha', 'beta']);
  });
});
