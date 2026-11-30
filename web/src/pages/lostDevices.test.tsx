// Lost mode (#268): a red Lost badge on Devices, and on the device page Mark as lost (one dialog: the lock-screen
// message and Ring), a banner saying since when and by whom, Mark as found, and Wipe through the existing confirmed
// factory reset; the screen-lock PIN Lost mode set, hidden until Reveal PIN, and Mark as found's choice for it.
// Rendered through the real routes, against a stubbed API.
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
  { id: 3, number: 'WH-3', description: 'Lost tablet', configurationId: 3, lastUpdate: NOW, lostAt: NOW - 600_000, lostBy: 'bob', lostPinSet: true },
  { id: 4, number: 'WH-4', description: 'Found tablet', configurationId: 3, lastUpdate: NOW, lostPinSet: true },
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
    if (p.endsWith('/lostPin') && post) return { pin: '482913', status: 'done', detail: null };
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
    expect(badges).toHaveLength(2);
    expect(badges[0].classList.contains('v2-badge--alert')).toBe(true);
    expect(badges.map((b) => b.closest('tr')?.textContent).join()).toMatch(/Lost scanner.*Lost tablet|Lost tablet.*Lost scanner/);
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
    const sent = posts(fetch, '/agent/v1/devices/WH-2/found');
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ pinChoice: 'keep' });
    expect(within(banner() ?? document.body).queryByRole('button', { name: 'Reveal PIN' })).toBeNull();
    await waitFor(() => expect(banner()).toBeNull(), LOAD);
    await settled();
  }, SLOW);

  it('is tracked although its configuration says Do not track', async () => {
    // Configuration 3 sets no Location reporting, which is Do not track.
    open('/devices/WH-2');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    await settled();
    expect(screen.queryByText('Not tracked')).toBeNull();
    expect(screen.getByText('No fix reported yet')).toBeTruthy();
    expect(screen.queryByText(/Location reporting: Do not track/)).toBeNull();
    // Location shows Accurate (GPS), which Lost mode keeps until the device is found.
    const location = screen.getByRole('radiogroup', { name: 'Location' });
    expect(within(location).getByRole('radio', { name: 'Accurate' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Lost mode reports an accurate \(GPS\) location/)).toBeTruthy();
  }, SLOW);

  it('is not tracked once found, on a Do not track configuration', async () => {
    open('/devices/WH-1');
    expect(await screen.findByText('Not tracked', undefined, LOAD)).toBeTruthy();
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

describe('the Lost mode PIN', () => {
  it('stays hidden until Reveal PIN, which says whether the device took it', async () => {
    const fetch = open('/devices/WH-3');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    await settled();
    expect(banner()?.textContent).not.toContain('482913');
    // One row: Mark as found, Wipe, then Reveal PIN last.
    const row = (banner() as HTMLElement).querySelector<HTMLElement>('.v2-device-lost__actions') as HTMLElement;
    const names = () => within(row).getAllByRole('button').map((b) => b.textContent);
    expect(names()).toEqual(['Mark as found', 'Wipe', 'Reveal PIN']);
    fireEvent.click(within(row).getByRole('button', { name: 'Reveal PIN' }));
    expect(await within(row).findByText('482913', undefined, LOAD)).toBeTruthy();
    expect(row.textContent).toMatch(/Hide PIN.*482913.*The device has this PIN\.$/);
    expect(posts(fetch, '/agent/v1/devices/WH-3/lostPin')).toHaveLength(1);

    fireEvent.click(within(banner() as HTMLElement).getByRole('button', { name: 'Hide PIN' }));
    expect(banner()?.textContent).not.toContain('482913');
  }, SLOW);

  it('asks Mark as found what happens to the PIN', async () => {
    const fetch = open('/devices/WH-3');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    await settled();
    fireEvent.click(within(banner() as HTMLElement).getByRole('button', { name: 'Mark as found' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Mark as found?' }));
    const choices = within(dialog.getByRole('radiogroup', { name: 'Screen-lock PIN' }));
    expect(choices.getByRole('radio', { name: 'Keep' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(choices.getByRole('radio', { name: 'Remove' }));
    expect(dialog.getByText(/no screen lock afterwards/)).toBeTruthy();
    expect(posts(fetch, '/found')).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Mark as found' }));

    expect(await screen.findByText('Marked as found', undefined, LOAD)).toBeTruthy();
    const sent = posts(fetch, '/agent/v1/devices/WH-3/found');
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ pinChoice: 'remove' });
    await settled();
  }, SLOW);

  it('sends a typed New PIN only once it is 4 to 16 digits', async () => {
    const fetch = open('/devices/WH-3');
    await waitFor(() => expect(banner()).not.toBeNull(), LOAD);
    await settled();
    fireEvent.click(within(banner() as HTMLElement).getByRole('button', { name: 'Mark as found' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Mark as found?' }));
    fireEvent.click(within(dialog.getByRole('radiogroup', { name: 'Screen-lock PIN' })).getByRole('radio', { name: 'New PIN' }));
    expect(dialog.getByText(/doesn’t keep it/)).toBeTruthy();
    const send = dialog.getByRole('button', { name: 'Mark as found' });
    const field = dialog.getByLabelText('New PIN (4 to 16 digits)') as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.change(field, { target: { value: '12a' } });
    expect(field.value).toBe('12');
    expect(send.hasAttribute('disabled')).toBe(true);
    fireEvent.change(field, { target: { value: '9753' } });
    expect(send.hasAttribute('disabled')).toBe(false);
    fireEvent.click(send);

    expect(await screen.findByText('Marked as found', undefined, LOAD)).toBeTruthy();
    const sent = posts(fetch, '/agent/v1/devices/WH-3/found');
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ pinChoice: 'new', newPin: '9753' });
    await settled();
  }, SLOW);

  it('can still be revealed on a found device that kept it', async () => {
    const fetch = open('/devices/WH-4');
    const note = await screen.findByText('Lost mode set this device’s screen-lock PIN.', undefined, LOAD);
    await settled();
    expect(banner()?.textContent).not.toMatch(/Lost since/);
    fireEvent.click(within(note.closest('.v2-device-lost') as HTMLElement).getByRole('button', { name: 'Reveal PIN' }));
    expect(await screen.findByText('482913', undefined, LOAD)).toBeTruthy();
    expect(posts(fetch, '/agent/v1/devices/WH-4/lostPin')).toHaveLength(1);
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
