import { useId, useState } from 'react';
import { defineMessage, defineMessages, FormattedMessage, useIntl } from 'react-intl';
import { networkProblem, type NetworkProblem, type NewNetwork, type NewNetworkSecurity, type SavedNetwork } from '../data/deviceWifi';
import { Button, Callout, Checkbox, Field, IconWarning, Input, Modal, PasswordInput, Select } from '../ui';

const messages = defineMessages({
  addTitle: { id: 'device.wifi.add.title', defaultMessage: 'Add a Wi-Fi network' },
  addDescription: {
    id: 'device.wifi.add.description',
    defaultMessage: 'The device saves the network and joins it when it’s in range. A saved network with the same name and security is replaced.',
  },
  ssid: { id: 'device.wifi.add.ssid', defaultMessage: 'Network name (SSID)' },
  security: { id: 'device.wifi.add.security', defaultMessage: 'Security' },
  password: { id: 'device.wifi.add.password', defaultMessage: 'Password' },
  passwordHelp: {
    id: 'device.wifi.add.passwordHelp',
    defaultMessage: 'Sent to the device once. MDMesh doesn’t show it again, and Android never shows saved passwords.',
  },
  hidden: { id: 'device.wifi.add.hidden', defaultMessage: 'Hidden network (doesn’t broadcast its name)' },
  open: { id: 'device.wifi.add.security.open', defaultMessage: 'Open (no password)' },
  wpa: { id: 'device.wifi.add.security.wpa', defaultMessage: 'WPA/WPA2 Personal' },
  wpa3: { id: 'device.wifi.add.security.wpa3', defaultMessage: 'WPA3 Personal (Android 11 or later)' },
  wep: { id: 'device.wifi.add.security.wep', defaultMessage: 'WEP (outdated, not secure)' },
  cancel: { id: 'device.wifi.add.cancel', defaultMessage: 'Cancel' },
  save: { id: 'device.wifi.add.save', defaultMessage: 'Save network' },
  removeTitle: { id: 'device.wifi.remove.title', defaultMessage: 'Remove the network?' },
  remove: {
    id: 'device.wifi.remove.confirm',
    defaultMessage: 'Remove network',
    description: 'DESTRUCTIVE: the device forgets a saved Wi-Fi network and its password',
  },
  removeConnected: {
    id: 'device.wifi.remove.connected',
    defaultMessage: 'The device is connected to this network now. If it has no other connection, it refuses, so it stays reachable.',
  },
});

const removeText = defineMessage<{ ssid: string }>({
  id: 'device.wifi.remove.text',
  defaultMessage: 'The device forgets {ssid} and its password. To use it again, add it with its password.',
});

const problemMessages = defineMessages<NetworkProblem>({
  ssid: { id: 'device.wifi.add.problem.ssid', defaultMessage: 'Enter a name of 1 to 32 bytes.' },
  openPassword: { id: 'device.wifi.add.problem.openPassword', defaultMessage: 'An open network takes no password.' },
  wepKey: { id: 'device.wifi.add.problem.wepKey', defaultMessage: 'Enter 5 or 13 characters, or 10 or 26 hex digits.' },
  wpaPassword: {
    id: 'device.wifi.add.problem.wpaPassword',
    defaultMessage: 'Enter 8 to 63 characters (letters, digits and symbols, no accents), or 64 hex digits.',
  },
  wpa3Password: {
    id: 'device.wifi.add.problem.wpa3Password',
    defaultMessage: 'Enter 8 to 63 characters (letters, digits and symbols, no accents).',
  },
});

const EMPTY: NewNetwork = { ssid: '', security: 'wpa', password: '', hidden: false };

/** Add network: the form for a wifi.save, checked as the agent checks it before it can be sent. */
export function AddNetworkDialog({ open, onCancel, onSave }: { open: boolean; onCancel: () => void; onSave: (n: NewNetwork) => void }) {
  const intl = useIntl();
  const formId = useId();
  const [n, setN] = useState<NewNetwork>(EMPTY);
  const [tried, setTried] = useState(false);
  const problem = networkProblem(n);
  const shown = tried ? problem : null;
  const close = () => {
    setN(EMPTY);
    setTried(false);
    onCancel();
  };
  const submit = () => {
    setTried(true);
    if (problem) return;
    onSave(n);
    setN(EMPTY);
    setTried(false);
  };
  const error = (field: 'ssid' | 'password') =>
    shown && (field === 'ssid') === (shown === 'ssid') ? intl.formatMessage(problemMessages[shown]) : undefined;

  return (
    <Modal
      open={open}
      size="sm"
      title={intl.formatMessage(messages.addTitle)}
      description={intl.formatMessage(messages.addDescription)}
      onClose={close}
      dismissOnBackdrop={false}
      footer={
        <>
          <Button size="lg" onClick={close}>
            <FormattedMessage {...messages.cancel} />
          </Button>
          <Button size="lg" variant="primary" type="submit" form={formId}>
            <FormattedMessage {...messages.save} />
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="v2-device-actionform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={intl.formatMessage(messages.ssid)} error={error('ssid')}>
          <Input autoComplete="off" spellCheck={false} value={n.ssid} onChange={(e) => setN({ ...n, ssid: e.target.value })} />
        </Field>
        <Field label={intl.formatMessage(messages.security)}>
          <Select value={n.security} onChange={(e) => setN({ ...n, security: e.target.value as NewNetworkSecurity, password: '' })}>
            <option value="wpa">{intl.formatMessage(messages.wpa)}</option>
            <option value="wpa3">{intl.formatMessage(messages.wpa3)}</option>
            <option value="wep">{intl.formatMessage(messages.wep)}</option>
            <option value="open">{intl.formatMessage(messages.open)}</option>
          </Select>
        </Field>
        {n.security !== 'open' ? (
          <Field label={intl.formatMessage(messages.password)} help={intl.formatMessage(messages.passwordHelp)} error={error('password')}>
            <PasswordInput size="md" autoComplete="new-password" value={n.password} onChange={(e) => setN({ ...n, password: e.target.value })} />
          </Field>
        ) : null}
        <Checkbox label={intl.formatMessage(messages.hidden)} checked={n.hidden} onChange={(e) => setN({ ...n, hidden: e.target.checked })} />
      </form>
    </Modal>
  );
}

/** Remove network: confirms a wifi.remove, and warns when it is the network the device is on. */
export function RemoveNetworkDialog({
  network,
  onCancel,
  onRemove,
}: {
  network: SavedNetwork | null;
  onCancel: () => void;
  onRemove: (n: SavedNetwork) => void;
}) {
  const intl = useIntl();
  return (
    <Modal
      open={!!network}
      size="sm"
      role="alertdialog"
      title={intl.formatMessage(messages.removeTitle)}
      description={network ? intl.formatMessage(removeText, { ssid: network.ssid }) : undefined}
      onClose={onCancel}
      footer={
        <>
          <Button size="lg" onClick={onCancel}>
            <FormattedMessage {...messages.cancel} />
          </Button>
          <Button size="lg" variant="danger-primary" onClick={() => network && onRemove(network)}>
            <FormattedMessage {...messages.remove} />
          </Button>
        </>
      }
    >
      {network?.connected ? (
        <Callout tone="warn" icon={<IconWarning size={16} />}>
          <FormattedMessage {...messages.removeConnected} />
        </Callout>
      ) : null}
    </Modal>
  );
}
