// Lost mode (#268): a red Lost badge on Devices, and on the device page Mark as lost (one dialog: the lock-screen
// message and Ring), a banner saying since when and by whom, Mark as found, and Wipe through the existing confirmed
// factory reset. Rendered through the real routes, against a stubbed API.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { renderInConsole, settled, stubApi } from '../test/console';

const LOAD = { timeout: 10_000 };
const SLOW = 20_000;
const NOW = Date.now();
const DEVICES = [
  { id: 1, number: 'WH-1', description: 'Front desk', configurationId: 3, lastUpdate: NOW },
  { id: 2, number: 'WH-2', description: 'Lost scanner', configurationId: 3, lastUpdate: NOW, lostAt: NOW - 3600_000, lostBy: 'alice' },
];

function open(path: string) {
  const fetch = stubApi((path, init) => {
    const p = new URL(path, 'http://console').pathname.replace('/rest/private', '');
    const post = init?.method === 'POST';
    if (p === '/devices/search') {
      const value = (JSON.parse(String(init?.body ?? '{}')) as { value?: string }).value ?? '';
      const items = DEVICES.filter((d) => d.number.includes(value));
      return { devices: { items, totalItemsCount: items.length }, configurations: { 3: { id: 3, name: 'Warehouse' } } };
    }
    const byNumber = /^\/devices\/number\/([^/]+)$/.exec(p);
    if (byNumber) return DEVICES.find((d) => d.number === decodeURIComponent(byNumber[1])) ?? null;
    if (p === '/configurations/3') return { id: 3, name: 'Warehouse', kioskMode: false };
    if (p.endsWith('/lost') && post) return { lostAt: NOW, lostBy: 'role-2', queued: ['device.lock', 'device.lockscreenMessage'] };
    if (p.endsWith('/found') && post) return { queued: ['device.lockscreenMessage', 'device.powerMode'] };
    if (p.endsWith('/sync') && post) return { connected: true };
    if (p.endsWith('/commands') || p.endsWith('/events') || p.endsWith('/locations')) return post ? { id: 42 } : [];
    return null;
  });
  renderInConsole(<AppRoutes />, { path });
  return fetch;
}

const main = () => within(screen.getByRole('main'));
const posts = (fetch: ReturnType<typeof stubApi>, suffix: string) =>
  fetch.mock.calls.filter(([input, init]) => String(input).endsWith(suffix) && init?.method === 'POST');
const banner = () => document.querySelector<HTMLElement>('.v2-device-lost');

describe('lost devices on Devices', () => {
  it('shows a red Lost badge on a lost device only', async () => {
    open('/devices');
    const table = within(await main().findByRole('table', { name: 'Devices' }, LOAD));
    await table.findByRole('link', { name: /Lost scanner/ }, LOAD);
    const badges = table.getAllByText('Lost');
    expect(badges).toHaveLength(1);
    expect(badges[0].classList.contains('v2-badge--alert')).toBe(true);
    expect(badges[0].closest('tr')?.textContent).toContain('Lost scanner');
    await settled();
  }, SLOW);
});

describe('a lost device’s page', () => {
  it('says since when and by whom, and Mark as found ends it', async () => {
    const fetch = open('/devices/WH-2');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    expect(banner()?.textContent).toMatch(/^Lost since .+, marked by alice\. Its location is kept while it is lost/);
    expect(within(document.querySelector('.v2-device-id') as HTMLElement).getByText('Lost')).toBeTruthy();

    fireEvent.click(within(banner() as HTMLElement).getByRole('button', { name: 'Mark as found' }));
    expect(await screen.findByText('Marked as found', undefined, LOAD)).toBeTruthy();
    expect(screen.getByText('2 commands sent.')).toBeTruthy();
    expect(posts(fetch, '/agent/v1/devices/WH-2/found')).toHaveLength(1);
    await waitFor(() => expect(banner()).toBeNull(), LOAD);
    await settled();
  }, SLOW);

  it('offers Wipe through the confirmed factory reset', async () => {
    const fetch = open('/devices/WH-2');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    await settled();
    fireEvent.click(within(banner() as HTMLElement).getByRole('button', { name: 'Wipe' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText(/to confirm/)).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Factory reset' }).hasAttribute('disabled')).toBe(true);
    expect(posts(fetch, '/commands')).toHaveLength(0);
  }, SLOW);
});

describe('Mark as lost', () => {
  it('asks for the message and Ring in one dialog, and shows the device as lost', async () => {
    const fetch = open('/devices/WH-1?tab=control');
    const card = within(await screen.findByRole('group', { name: 'Device' }, LOAD));
    await settled();
    expect(banner()).toBeNull();
    fireEvent.click(card.getByRole('button', { name: 'Mark as lost' }));

    const dialog = within(await screen.findByRole('alertdialog'));
    const message = dialog.getByRole('textbox', { name: 'Lock-screen message' }) as HTMLTextAreaElement;
    expect(message.value).toBe('This device is lost. Please call …');
    fireEvent.change(message, { target: { value: '   ' } });
    expect(dialog.getByRole('button', { name: 'Mark as lost' }).hasAttribute('disabled')).toBe(true);

    fireEvent.change(message, { target: { value: 'Lost. Call IT on 555-0100' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Ring the device' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Mark as lost' }));

    expect(await screen.findByText('Marked as lost', undefined, LOAD)).toBeTruthy();
    const sent = posts(fetch, '/agent/v1/devices/WH-1/lost');
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ message: 'Lost. Call IT on 555-0100', ring: true });
    await waitFor(() => expect(banner()?.textContent).toMatch(/marked by role-2\./), LOAD);
    expect(card.queryByRole('button', { name: 'Mark as lost' })).toBeNull();
    await settled();
  }, SLOW);
});
