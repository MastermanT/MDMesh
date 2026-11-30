// The device page's Wi-Fi tab: the latest wifi.list from the polled command history, Read networks, Add network and
// Remove (edit_devices only, agent 0.7.0 or later) followed through that same history, and their states. Rendered through the real routes, against
// a stubbed API.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CommandHistoryItem } from '../api/commands';
import { AppRoutes } from '../App';
import { ROLES, renderInConsole, settled, stubApi } from '../test/console';

const DEVICE = { id: 7, number: 'WH-1', description: 'Front desk', configurationId: 3, lastUpdate: Date.now() };

const list = (id: number, status: string, result?: unknown, detail?: string, type = 'wifi.list'): CommandHistoryItem => ({
  id,
  type,
  status,
  detail: detail ?? (result ? JSON.stringify(result) : null),
  createdAt: Date.now() - 60_000,
  completedAt: status === 'done' ? Date.now() - 60_000 : undefined,
});

const NETWORKS = {
  networks: [
    { networkId: 2, ssid: 'Warehouse', security: 'wpa3', macRandomization: 'none', proxy: { pacUrl: 'http://p.lan/w.pac' } },
    { networkId: 1, ssid: 'Office', security: 'wpa', hidden: true, connected: true, proxy: { host: 'proxy.lan', port: 3128 } },
    { networkId: 3, ssid: 'Guest', security: 'open' },
  ],
};

/**
 * DEVICE's API with `history` as its command history and `agentVersion` in its state. A queued wifi.list (id 42) is
 * answered with `answer` in the next history read, if given.
 */
function openWifi({
  history = [] as CommandHistoryItem[],
  answer = undefined as CommandHistoryItem | undefined,
  user = ROLES.superAdmin,
  agentVersion = '0.7.0',
} = {}) {
  let rows = history;
  const fetch = stubApi((path, init) => {
    const p = new URL(path, 'http://console').pathname.replace('/rest/private', '');
    const post = init?.method === 'POST';
    if (p === '/devices/search') return { devices: { items: [DEVICE], totalItemsCount: 1 }, configurations: {} };
    if (p === `/devices/number/${DEVICE.number}`) return DEVICE;
    if (p === `/agent/v1/devices/${DEVICE.number}/state`) return { agentVersion, updatedAt: Date.now() };
    if (p === `/agent/v1/devices/${DEVICE.number}/commands`) {
      if (!post) return rows;
      if (answer) rows = [answer, ...rows];
      return { id: 42 };
    }
    return null;
  });
  renderInConsole(<AppRoutes />, { user, path: `/devices/${DEVICE.number}?tab=wifi` });
  return fetch;
}

const panel = () => screen.getByRole('tabpanel');
const rows = () =>
  within(panel())
    .getAllByRole('row')
    .slice(1)
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));

describe('the Wi-Fi tab', () => {
  // The device page is a lazy route: load it before the first test's waits (see DeviceDetailApps.test.tsx).
  beforeAll(() => import('./DeviceDetailPage'), 30_000);

  it('lists the latest networks, the connected one first, with security, MAC setting and proxy', async () => {
    openWifi({ history: [list(9, 'done', NETWORKS), list(3, 'done', { networks: [{ networkId: 8, ssid: 'Old', security: 'open' }] })] });
    await within(await screen.findByRole('tabpanel')).findByRole('table');
    expect(rows()).toEqual([
      ['OfficeConnectedHidden', 'WPA/WPA2 Personal', 'Not reported', 'proxy.lan:3128', 'Remove'],
      ['Guest', 'Open', 'Not reported', 'None', 'Remove'],
      ['Warehouse', 'WPA3 Personal', 'Device MAC', 'PAC: http://p.lan/w.pac', 'Remove'],
    ]);
    expect(within(panel()).getByText('3 networks', { exact: false })).toBeTruthy();
    await settled();
  });

  it('says Location is off rather than listing no networks', async () => {
    openWifi({ history: [list(9, 'done', { locationOff: true })] });
    expect(await screen.findByText('Location is off on the device')).toBeTruthy();
    expect(within(panel()).queryByRole('table')).toBeNull();
    await settled();
  });

  it('keeps the earlier list below the note when the last read found Location off', async () => {
    openWifi({ history: [list(9, 'done', { locationOff: true }), list(5, 'done', NETWORKS)] });
    await within(await screen.findByRole('tabpanel')).findByRole('table');
    expect(within(panel()).getByText(/^Location is off on the device, so the last read listed no networks\./)).toBeTruthy();
    expect(rows().map((r) => r[0])).toEqual(['OfficeConnectedHidden', 'Guest', 'Warehouse']);
    expect(within(panel()).getByText('3 networks', { exact: false })).toBeTruthy();
    await settled();
  });

  it('offers Read networks, Add network and Remove to a role with edit_devices, not to one without', async () => {
    openWifi({ user: ROLES.observer, history: [list(9, 'done', NETWORKS)] });
    await within(await screen.findByRole('tabpanel')).findByRole('table');
    expect(within(panel()).queryByRole('button', { name: 'Read networks' })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Add network' })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Remove Office' })).toBeNull();
    expect(rows()[0]).toHaveLength(4);
    await settled();
  });

  it('leaves Read networks out and says why for an agent before 0.7.0', async () => {
    openWifi({ agentVersion: '0.6.0' });
    expect(await screen.findByText('Listing saved networks needs agent 0.7.0 or later on the device.')).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: 'Read networks' })).toBeNull();
    await settled();
  });

  it('Read networks queues wifi.list gated on its capability and shows the result from the history', async () => {
    const fetch = openWifi({ answer: list(42, 'done', { networks: [{ networkId: 5, ssid: 'Fresh', security: 'eap' }] }) });
    expect(await screen.findByText('No recent list')).toBeTruthy();
    fireEvent.click(await within(panel()).findByRole('button', { name: 'Read networks' }));
    await waitFor(() => expect(rows()).toEqual([['Fresh', 'Enterprise (802.1X)', 'Not reported', 'None', 'Remove']]));
    const posts = fetch.mock.calls.filter(([input, init]) => String(input).endsWith(`/devices/${DEVICE.number}/commands`) && init?.method === 'POST');
    expect(posts.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { type: 'wifi.list', requiresCapability: 'device.wifiNetworks' },
    ]);
    await settled();
  });

  it('Read networks shows why the device gave no list', async () => {
    openWifi({ answer: list(42, 'failed', undefined, 'MDMesh has no location permission') });
    fireEvent.click(await screen.findByRole('button', { name: 'Read networks' }));
    expect((await within(panel()).findByRole('alert')).textContent).toBe('MDMesh has no location permission');
    await settled();
  });

  const posted = (fetch: ReturnType<typeof openWifi>) =>
    fetch.mock.calls
      .filter(([input, init]) => String(input).endsWith(`/devices/${DEVICE.number}/commands`) && init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)) as { type: string; payload?: string });

  it('Add network checks the form, then queues wifi.save and shows the list the device answers with', async () => {
    const after = { networks: [{ networkId: 9, ssid: 'Depot', security: 'wpa', hidden: true }] };
    const fetch = openWifi({ answer: list(42, 'done', after, undefined, 'wifi.save') });
    fireEvent.click(await screen.findByRole('button', { name: 'Add network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a Wi-Fi network' });
    fireEvent.change(within(dialog).getByLabelText('Network name (SSID)'), { target: { value: 'Depot' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save network' }));
    expect(await within(dialog).findByText(/Enter 8 to 63 characters/)).toBeTruthy();
    expect(posted(fetch)).toEqual([]);

    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'depot-passphrase' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Hidden network/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save network' }));
    await waitFor(() => expect(rows()).toEqual([['DepotHidden', 'WPA/WPA2 Personal', 'Not reported', 'None', 'Remove']]));
    const [save] = posted(fetch);
    expect(save.type).toBe('wifi.save');
    expect(JSON.parse(String(save.payload))).toEqual({ ssid: 'Depot', security: 'wpa', password: 'depot-passphrase', hidden: true });
    await settled();
  });

  it('Remove confirms, warns for the connected network, and queues wifi.remove with its id and name', async () => {
    const after = { networks: [{ networkId: 3, ssid: 'Guest', security: 'open' }] };
    const fetch = openWifi({ history: [list(9, 'done', NETWORKS)], answer: list(42, 'done', after, undefined, 'wifi.remove') });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Office' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the network?' });
    expect(within(dialog).getByText(/connected to this network now/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove network' }));
    await waitFor(() => expect(rows()).toEqual([['Guest', 'Open', 'Not reported', 'None', 'Remove']]));
    expect(posted(fetch).map((p) => ({ ...p, payload: JSON.parse(String(p.payload)) }))).toEqual([
      { type: 'wifi.remove', requiresCapability: 'device.wifiNetworksEdit', payload: { networkId: 1, ssid: 'Office' } },
    ]);
    await settled();
  });

  it('Remove shows why the device refused', async () => {
    const reason = 'the device is connected to this network and has no other connection';
    openWifi({ history: [list(9, 'done', NETWORKS)], answer: list(42, 'failed', undefined, reason, 'wifi.remove') });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Office' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove network' }));
    expect((await within(panel()).findByRole('alert')).textContent).toBe(reason);
    expect(rows()).toHaveLength(3);
    await settled();
  });
});
