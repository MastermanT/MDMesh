import { describe, expect, it } from 'vitest';
import type { CommandHistoryItem } from '../api/commands';
import { connectedThenName, latestWifiList, networkProblem, normaliseNetworks, removeRequest, saveRequest, type NewNetwork } from './deviceWifi';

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

  it('reads the list a save or removal answered with', () => {
    const after = JSON.stringify({ networks: [{ networkId: 3, ssid: 'Saved', security: 'wpa' }] });
    expect(latestWifiList([cmd(8, 'done', after, 'wifi.save'), cmd(2, 'done', '{"networks":[]}')])?.networks[0].ssid).toBe('Saved');
    expect(latestWifiList([cmd(8, 'done', null, 'wifi.remove'), cmd(2, 'done', after)])?.readAt).toBe(1002);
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

describe('connectedThenName', () => {
  it('puts the connected network first, then sorts by name ignoring case', () => {
    const n = (networkId: number, ssid: string, connected = false) =>
      ({ networkId, ssid, security: 'open', hidden: false, connected }) as const;
    const sorted = [n(1, 'beta'), n(2, 'Alpha'), n(3, 'Zulu', true)].sort(connectedThenName);
    expect(sorted.map((x) => x.ssid)).toEqual(['Zulu', 'Alpha', 'beta']);
  });
});

describe('networkProblem', () => {
  const n = (over: Partial<NewNetwork>): NewNetwork => ({ ssid: 'Office', security: 'wpa', password: '12345678', hidden: false, ...over });

  it('takes what the agent takes', () => {
    expect(networkProblem(n({}))).toBeNull();
    expect(networkProblem(n({ password: 'x'.repeat(63) }))).toBeNull();
    expect(networkProblem(n({ password: 'aB'.repeat(32) }))).toBeNull(); // 64 hex digits
    expect(networkProblem(n({ security: 'open', password: '' }))).toBeNull();
    expect(networkProblem(n({ ssid: 'é'.repeat(16) }))).toBeNull(); // 32 bytes
    expect(networkProblem(n({ security: 'wep', password: 'abcde' }))).toBeNull();
    expect(networkProblem(n({ security: 'wep', password: '0123456789abcdef0123456789' }))).toBeNull(); // 26 hex digits
  });

  it('names the field that is wrong', () => {
    expect(networkProblem(n({ ssid: '' }))).toBe('ssid');
    expect(networkProblem(n({ ssid: 'é'.repeat(17) }))).toBe('ssid');
    expect(networkProblem(n({ security: 'open', password: 'secret12' }))).toBe('openPassword');
    expect(networkProblem(n({ password: 'short' }))).toBe('wpaPassword');
    expect(networkProblem(n({ password: 'pässword' }))).toBe('wpaPassword');
    expect(networkProblem(n({ security: 'wpa3', password: 'aB'.repeat(32) }))).toBe('wpa3Password');
    expect(networkProblem(n({ security: 'wep', password: '12345678' }))).toBe('wepKey');
    expect(networkProblem(n({ security: 'wep', password: '' }))).toBe('wepKey');
  });
});

describe('the requests', () => {
  it('saves with the capability, an open network without a password', () => {
    expect(saveRequest({ ssid: 'Guest', security: 'open', password: 'left over', hidden: false })).toEqual({
      type: 'wifi.save',
      requiresCapability: 'device.wifiNetworksEdit',
      payload: '{"ssid":"Guest","security":"open","hidden":false}',
    });
  });

  it('removes by id, with the name', () => {
    const r = removeRequest({ networkId: 4, ssid: 'Old', security: 'wpa', hidden: false, connected: false });
    expect(r).toEqual({ type: 'wifi.remove', requiresCapability: 'device.wifiNetworksEdit', payload: '{"networkId":4,"ssid":"Old"}' });
  });
});
