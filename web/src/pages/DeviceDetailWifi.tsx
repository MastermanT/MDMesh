import { useId, useMemo, useState } from 'react';
import { defineMessage, defineMessages, FormattedMessage, useIntl, type IntlShape } from 'react-intl';
import type { CommandHistoryItem, QueueCommandRequest } from '../api/commands';
import {
  connectedThenName,
  latestWifiList,
  removeRequest,
  saveRequest,
  WIFI_LIST,
  WIFI_NETWORKS_AGENT,
  WIFI_NETWORKS_CAPABILITY,
  type MacRandomization,
  type NetworkProxy,
  type NetworkSecurity,
  type SavedNetwork,
} from '../data/deviceWifi';
import { versionAtLeast } from '../data/kiosk';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  IconNetwork,
  IconPlus,
  IconSync,
  IconWarning,
  RelativeTime,
  SkeletonRows,
  Table,
  type Column,
} from '../ui';
import { DASH } from './deviceDetailFormat';
import { AddNetworkDialog, RemoveNetworkDialog } from './DeviceDetailWifiEdit';
import { useCommandRead, type CommandReadState, type Queue } from './useCommandRead';

const messages = defineMessages({
  title: { id: 'device.wifi.title', defaultMessage: 'Saved Wi-Fi networks' },
  subtitle: {
    id: 'device.wifi.subtitle',
    defaultMessage: 'The networks saved on the device, from its latest list. Android never shows saved passwords to apps.',
  },
  listed: { id: 'device.wifi.listed', defaultMessage: 'listed' },
  readNow: { id: 'device.wifi.readNow', defaultMessage: 'Read networks', description: 'Asks the device for its saved Wi-Fi networks' },
  reading: { id: 'device.wifi.reading', defaultMessage: 'Reading…' },
  asking: { id: 'device.wifi.asking', defaultMessage: 'Asking the device for its saved networks…' },
  loading: { id: 'device.wifi.loading', defaultMessage: 'Loading the last list' },
  queueLabel: { id: 'device.wifi.queueLabel', defaultMessage: 'Wi-Fi list', description: 'Name of the command in toasts' },
  noList: { id: 'device.wifi.noList', defaultMessage: 'No recent list' },
  noListText: { id: 'device.wifi.noListText', defaultMessage: 'The device’s recent commands hold no finished Wi-Fi list.' },
  noListAsk: { id: 'device.wifi.noListAsk', defaultMessage: 'Read networks asks it for its saved networks.' },
  locationOff: { id: 'device.wifi.locationOff', defaultMessage: 'Location is off on the device' },
  locationOffText: {
    id: 'device.wifi.locationOffText',
    defaultMessage:
      'Android lists saved networks only while Location is on. Turn it on (the configuration’s Location services), then read the networks again.',
  },
  locationOffEarlier: {
    id: 'device.wifi.locationOffEarlier',
    defaultMessage:
      'Location is off on the device, so the last read listed no networks. The list below is from an earlier read. Turn Location on (the configuration’s Location services), then read the networks again.',
  },
  none: { id: 'device.wifi.none', defaultMessage: 'The device has no saved networks' },
  table: { id: 'device.wifi.table', defaultMessage: 'Saved Wi-Fi networks' },
  colNetwork: { id: 'device.wifi.col.network', defaultMessage: 'Network' },
  colSecurity: { id: 'device.wifi.col.security', defaultMessage: 'Security' },
  colMac: { id: 'device.wifi.col.mac', defaultMessage: 'MAC address' },
  colProxy: { id: 'device.wifi.col.proxy', defaultMessage: 'Proxy' },
  colActions: { id: 'device.wifi.col.actions', defaultMessage: 'Actions' },
  add: { id: 'device.wifi.add', defaultMessage: 'Add network', description: 'Opens the form to save a Wi-Fi network on the device' },
  remove: { id: 'device.wifi.remove', defaultMessage: 'Remove', description: 'Opens the confirmation to remove a saved network' },
  saveLabel: { id: 'device.wifi.saveLabel', defaultMessage: 'Save Wi-Fi network', description: 'Name of the command in toasts' },
  removeLabel: { id: 'device.wifi.removeLabel', defaultMessage: 'Remove Wi-Fi network', description: 'Name of the command in toasts' },
  connected: { id: 'device.wifi.connected', defaultMessage: 'Connected' },
  hidden: { id: 'device.wifi.hidden', defaultMessage: 'Hidden' },
  macUnknown: {
    id: 'device.wifi.mac.unknown',
    defaultMessage: 'Not reported',
    description: 'MAC setting of a network on Android 12 or older, which apps cannot read',
  },
  proxyNone: { id: 'device.wifi.proxy.none', defaultMessage: 'None' },
});

// Messages with values, each typed with them.
const countMessage = defineMessage<{ count: number }>({
  id: 'device.wifi.count',
  defaultMessage: '{count, plural, one {# network} other {# networks}}',
});
const tooOldMessage = defineMessage<{ version: string }>({
  id: 'device.wifi.tooOld',
  defaultMessage: 'Listing saved networks needs agent {version} or later on the device.',
});
const removeNamed = defineMessage<{ ssid: string }>({ id: 'device.wifi.removeNamed', defaultMessage: 'Remove {ssid}' });
const proxyPacMessage = defineMessage<{ url: string }>({ id: 'device.wifi.proxy.pac', defaultMessage: 'PAC: {url}' });

const securityMessages = defineMessages<NetworkSecurity>({
  open: { id: 'device.wifi.security.open', defaultMessage: 'Open' },
  wep: { id: 'device.wifi.security.wep', defaultMessage: 'WEP' },
  wpa: { id: 'device.wifi.security.wpa', defaultMessage: 'WPA/WPA2 Personal' },
  wpa3: { id: 'device.wifi.security.wpa3', defaultMessage: 'WPA3 Personal' },
  owe: { id: 'device.wifi.security.owe', defaultMessage: 'Enhanced Open' },
  eap: { id: 'device.wifi.security.eap', defaultMessage: 'Enterprise (802.1X)' },
  other: { id: 'device.wifi.security.other', defaultMessage: 'Other' },
});

const macMessages = defineMessages<MacRandomization>({
  none: { id: 'device.wifi.mac.none', defaultMessage: 'Device MAC' },
  persistent: { id: 'device.wifi.mac.persistent', defaultMessage: 'Randomized (per network)' },
  nonPersistent: { id: 'device.wifi.mac.nonPersistent', defaultMessage: 'Randomized (changes)' },
  auto: { id: 'device.wifi.mac.auto', defaultMessage: 'Randomized (Android decides)' },
});

function proxyText(intl: IntlShape, p: NetworkProxy | undefined): string {
  if (!p) return intl.formatMessage(messages.proxyNone);
  if (p.pacUrl) return intl.formatMessage(proxyPacMessage, { url: p.pacUrl });
  return `${p.host ?? DASH}${p.port ? `:${p.port}` : ''}`;
}

function columns(intl: IntlShape, onRemove?: (n: SavedNetwork) => void): ReadonlyArray<Column<SavedNetwork>> {
  const remove: Column<SavedNetwork> = {
    key: 'actions',
    header: intl.formatMessage(messages.colActions),
    cell: (n) => (
      <Button size="sm" variant="ghost" aria-label={intl.formatMessage(removeNamed, { ssid: n.ssid })} onClick={() => onRemove?.(n)}>
        {intl.formatMessage(messages.remove)}
      </Button>
    ),
  };
  return [
    {
      key: 'network',
      header: intl.formatMessage(messages.colNetwork),
      cell: (n) => (
        <span className="v2-device-wifi__name">
          {n.ssid}
          {n.connected ? <Badge tone="ok">{intl.formatMessage(messages.connected)}</Badge> : null}
          {n.hidden ? <Badge tone="neutral">{intl.formatMessage(messages.hidden)}</Badge> : null}
        </span>
      ),
    },
    { key: 'security', header: intl.formatMessage(messages.colSecurity), cell: (n) => intl.formatMessage(securityMessages[n.security]) },
    {
      key: 'mac',
      header: intl.formatMessage(messages.colMac),
      cell: (n) => intl.formatMessage(n.macRandomization ? macMessages[n.macRandomization] : messages.macUnknown),
    },
    { key: 'proxy', header: intl.formatMessage(messages.colProxy), cell: (n) => proxyText(intl, n.proxy), mono: true },
    ...(onRemove ? [remove] : []),
  ];
}

const LIST_REQUEST: QueueCommandRequest = { type: WIFI_LIST, requiresCapability: WIFI_NETWORKS_CAPABILITY };

/** Read networks: wifi.list, followed in the page's polled history (useCommandRead). */
export function useWifiList(number: string | undefined, history: readonly CommandHistoryItem[], queue: Queue): CommandReadState {
  const intl = useIntl();
  return useCommandRead(number, history, queue, intl.formatMessage(messages.queueLabel), LIST_REQUEST);
}

/**
 * The device's saved Wi-Fi networks from its latest wifi.list in the polled history. Read networks (`read`, only for a
 * role with edit_devices) asks the device again; it needs agent WIFI_NETWORKS_AGENT, the server holds the command from
 * older agents, so the button is left out for a device that reports an older one.
 */
export function WifiTab({
  history,
  loaded,
  read,
  agentVersion,
}: {
  history: readonly CommandHistoryItem[];
  loaded: boolean;
  read?: CommandReadState;
  agentVersion?: string | null;
}) {
  const intl = useIntl();
  const titleId = useId();
  const latest = useMemo(() => latestWifiList(history), [history]);
  const networks = useMemo(() => [...(latest?.networks ?? [])].sort(connectedThenName), [latest]);
  const tooOld = versionAtLeast(agentVersion, WIFI_NETWORKS_AGENT) === false;
  const canRead = !!read && !tooOld;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<SavedNetwork | null>(null);
  const cols = useMemo(() => columns(intl, canRead ? setRemoving : undefined), [intl, canRead]);
  // Location off at the last read, with an earlier list to show below the note.
  const offEarlier = !!latest?.locationOff && latest.listedAt !== undefined;

  let empty: { title: string; text?: string } | null = null;
  if (!latest) {
    const text = intl.formatMessage(messages.noListText);
    empty = { title: intl.formatMessage(messages.noList), text: canRead ? `${text} ${intl.formatMessage(messages.noListAsk)}` : text };
  } else if (latest.locationOff && !offEarlier) {
    empty = { title: intl.formatMessage(messages.locationOff), text: intl.formatMessage(messages.locationOffText) };
  } else if (networks.length === 0) {
    empty = { title: intl.formatMessage(messages.none) };
  }

  return (
    <Card padding="list" clip aria-labelledby={titleId}>
      <CardHeader
        inset
        spacing={8}
        title={intl.formatMessage(messages.title)}
        titleId={titleId}
        subtitle={intl.formatMessage(messages.subtitle)}
        actions={
          <>
            {latest && (!latest.locationOff || offEarlier) ? (
              <span className="v2-device-meta">
                {intl.formatMessage(countMessage, { count: networks.length })}
                {latest.listedAt ? (
                  <>
                    {' · '}
                    <FormattedMessage {...messages.listed} /> <RelativeTime value={latest.listedAt} />
                  </>
                ) : null}
              </span>
            ) : null}
            {canRead ? (
              <>
                <Button size="sm" icon={<IconPlus />} disabled={read.running} onClick={() => setAdding(true)}>
                  {intl.formatMessage(messages.add)}
                </Button>
                <Button
                  size="sm"
                  icon={<IconSync />}
                  pending={read.running}
                  pendingLabel={intl.formatMessage(messages.reading)}
                  onClick={read.start}
                >
                  {intl.formatMessage(messages.readNow)}
                </Button>
              </>
            ) : null}
          </>
        }
      />
      {read?.error || read?.running || (read && tooOld) || offEarlier ? (
        <div className="v2-device-apps__body">
          {offEarlier ? (
            <Callout tone="warn" icon={<IconWarning size={16} />}>
              <FormattedMessage {...messages.locationOffEarlier} />
            </Callout>
          ) : null}
          {read && tooOld ? (
            <Callout tone="warn" icon={<IconWarning size={16} />}>
              <FormattedMessage {...tooOldMessage} values={{ version: WIFI_NETWORKS_AGENT }} />
            </Callout>
          ) : null}
          {read?.error ? (
            <Callout tone="alert" role="alert" icon={<IconWarning size={16} />}>
              {read.error}
            </Callout>
          ) : null}
          {read?.running ? (
            <p className="v2-device-meta" role="status">
              <FormattedMessage {...messages.asking} />
            </p>
          ) : null}
        </div>
      ) : null}
      {!loaded && !networks.length ? (
        <SkeletonRows compact count={4} label={intl.formatMessage(messages.loading)} />
      ) : empty ? (
        <div className="v2-device-cmds__empty">
          <EmptyState bare icon={<IconNetwork />} title={empty.title}>
            {empty.text ?? null}
          </EmptyState>
        </div>
      ) : (
        <Table aria-label={intl.formatMessage(messages.table)} columns={cols} rows={networks} rowKey={(n) => String(n.networkId)} minWidth={560} />
      )}
      {canRead ? (
        <>
          <AddNetworkDialog
            open={adding}
            onCancel={() => setAdding(false)}
            onSave={(n) => {
              setAdding(false);
              read.run(intl.formatMessage(messages.saveLabel), saveRequest(n));
            }}
          />
          <RemoveNetworkDialog
            network={removing}
            onCancel={() => setRemoving(null)}
            onRemove={(n) => {
              setRemoving(null);
              read.run(intl.formatMessage(messages.removeLabel), removeRequest(n));
            }}
          />
        </>
      ) : null}
    </Card>
  );
}
