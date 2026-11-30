// Lost mode (#268): the red Lost badge, the device page's banner, and the dialog that marks a device lost. The server
// does the steps (AgentAdminResource.markLost / markFound); these only ask and show.
import { useId, useState, type ReactNode } from 'react';
import {
  defineMessage,
  defineMessages,
  FormattedMessage,
  useIntl,
  type MessageDescriptor,
  type PrimitiveType,
} from 'react-intl';
import { revealLostPin, TYPED_PIN, type LostPinChoice } from '../api/commands';
import type { DeviceView } from '../api/devices';
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  IconEye,
  IconEyeOff,
  IconFactoryReset,
  IconKey,
  IconPin,
  Input,
  Modal,
  Segmented,
  Textarea,
} from '../ui';
import { fmtDateTime } from '../ui/format';
import { isoTime } from './deviceDetailFormat';

export const lostMessages = defineMessages({
  badge: { id: 'devices.lost.badge', defaultMessage: 'Lost', description: 'Red badge on a device marked lost' },
  markLost: { id: 'devices.lost.markLost', defaultMessage: 'Mark as lost' },
  dialogTitle: { id: 'devices.lost.dialogTitle', defaultMessage: 'Mark as lost?' },
  markLostTip: {
    id: 'devices.lost.markLostTip',
    defaultMessage: 'Locks the device, shows a message on its lock screen and keeps reporting where it is.',
  },
  dialogDescription: {
    id: 'devices.lost.dialogDescription',
    defaultMessage:
      'Sets a new 6-digit screen-lock PIN, which replaces the device’s own screen lock, locks the device, shows your message on its lock screen, and switches it to Always-on and Accurate location. Its location is kept even if its configuration says Do not track. You can reveal the PIN on the device’s page. Mark as found undoes this.',
  },
  message: { id: 'devices.lost.message', defaultMessage: 'Lock-screen message' },
  defaultText: {
    id: 'devices.lost.defaultText',
    defaultMessage: 'This device is lost. Please call …',
    description: 'Prefilled lock-screen message; the admin adds a phone number',
  },
  ring: { id: 'devices.lost.ring', defaultMessage: 'Ring the device' },
  cancel: { id: 'devices.lost.cancel', defaultMessage: 'Cancel' },
  bannerHelp: {
    id: 'devices.lost.bannerHelp',
    defaultMessage: 'Its location is kept while it is lost, whatever its configuration says.',
  },
  locationHint: {
    id: 'devices.lost.locationHint',
    defaultMessage: 'Lost mode reports an accurate (GPS) location, whatever the configuration says, until the device is marked as found.',
    description: 'Under the device page’s Location control while the device is marked lost',
  },
  markFound: { id: 'devices.lost.markFound', defaultMessage: 'Mark as found' },
  wipe: {
    id: 'devices.lost.wipe',
    defaultMessage: 'Wipe',
    description: 'DESTRUCTIVE: opens the factory reset confirmation for a lost device',
  },
  marked: { id: 'devices.lost.marked', defaultMessage: 'Marked as lost' },
  found: { id: 'devices.lost.found', defaultMessage: 'Marked as found' },
  markFailed: { id: 'devices.lost.markFailed', defaultMessage: 'Couldn’t mark as lost' },
  foundFailed: { id: 'devices.lost.foundFailed', defaultMessage: 'Couldn’t mark as found' },
  notLost: { id: 'devices.lost.notLost', defaultMessage: 'The device isn’t marked lost. Reload the page.' },
  foundTitle: { id: 'devices.lost.foundTitle', defaultMessage: 'Mark as found?' },
  foundDescription: {
    id: 'devices.lost.foundDescription',
    defaultMessage:
      'Clears the lock-screen message and puts connectivity and location back to the configuration’s. Choose what happens to the screen-lock PIN Lost mode set.',
  },
  pinChoice: { id: 'devices.lost.pinChoice', defaultMessage: 'Screen-lock PIN' },
  pinKeep: { id: 'devices.lost.pinKeep', defaultMessage: 'Keep', description: 'Mark as found: keep the Lost mode PIN' },
  pinNew: { id: 'devices.lost.pinNew', defaultMessage: 'New PIN', description: 'Mark as found: set a new random PIN' },
  pinRemove: { id: 'devices.lost.pinRemove', defaultMessage: 'Remove', description: 'Mark as found: remove the screen lock' },
  pinKeepHelp: {
    id: 'devices.lost.pinKeepHelp',
    defaultMessage: 'The PIN stays on the device, and you can still reveal it here to give it to the user.',
  },
  pinNewHelp: {
    id: 'devices.lost.pinNewHelp',
    defaultMessage:
      'The device gets the PIN you type, for example one its user picks. The server doesn’t keep it, so Reveal PIN goes away. The old one stops working.',
  },
  newPin: { id: 'devices.lost.newPin', defaultMessage: 'New PIN (4 to 16 digits)' },
  pinRemoveHelp: {
    id: 'devices.lost.pinRemoveHelp',
    defaultMessage: 'The device has no screen lock afterwards, also if it had its own before it was lost.',
  },
  pinSetByLost: { id: 'devices.lost.pinSetByLost', defaultMessage: 'Lost mode set this device’s screen-lock PIN.' },
  reveal: { id: 'devices.lost.reveal', defaultMessage: 'Reveal PIN' },
  hide: { id: 'devices.lost.hide', defaultMessage: 'Hide PIN' },
  pinLabel: { id: 'devices.lost.pinLabel', defaultMessage: 'Screen-lock PIN' },
  pinDone: { id: 'devices.lost.pinDone', defaultMessage: 'The device has this PIN.' },
  pinWaiting: { id: 'devices.lost.pinWaiting', defaultMessage: 'Waiting for the device to set it.' },
  pinFailedNoDetail: { id: 'devices.lost.pinFailedNoDetail', defaultMessage: 'The device couldn’t set it.' },
  revealFailed: { id: 'devices.lost.revealFailed', defaultMessage: 'Couldn’t reveal the PIN. Reload the page.' },
});

/** Messages with values, typed one by one (a PrimitiveType value also takes an element). */
export const lostValueMessages = {
  badgeTitle: defineMessage<{ time: string }>({ id: 'devices.lost.badgeTitle', defaultMessage: 'Marked lost {time}' }),
  banner: defineMessage<{ time: PrimitiveType; user: PrimitiveType }>({
    id: 'devices.lost.banner',
    defaultMessage: 'Lost since {time}, marked by {user}.',
  }),
  bannerNoUser: defineMessage<{ time: PrimitiveType }>({ id: 'devices.lost.bannerNoUser', defaultMessage: 'Lost since {time}.' }),
  pinFailed: defineMessage<{ detail: string }>({
    id: 'devices.lost.pinFailed',
    defaultMessage: 'The device couldn’t set it: {detail}',
  }),
  queued: defineMessage<{ count: number }>({
    id: 'devices.lost.queued',
    defaultMessage:
      '{count, plural, =0 {No command sent: the device doesn’t report support for these actions.} one {# command sent.} other {# commands sent.}}',
  }),
};

const timeOf = (at: number) => <time dateTime={isoTime(at)}>{fmtDateTime(at)}</time>;

/** The red Lost badge, its title saying since when. */
export function LostBadge({ lostAt }: { lostAt: number }) {
  const intl = useIntl();
  return (
    <Badge tone="alert" size="xs" title={intl.formatMessage(lostValueMessages.badgeTitle, { time: fmtDateTime(lostAt) })}>
      <FormattedMessage {...lostMessages.badge} />
    </Badge>
  );
}

/**
 * The device page's banner for a lost device: since when and by whom, with Mark as found and Wipe for an editor, and
 * Reveal PIN at the right end of the same row.
 */
export function LostBanner({
  device,
  busy,
  onFound,
  onWipe,
  children,
}: {
  device: Pick<DeviceView, 'lostAt' | 'lostBy'> & { lostAt: number };
  busy: boolean;
  /** Absent for a role that can't send commands. */
  onFound?: () => void;
  onWipe?: () => void;
  /** The Lost mode PIN's reveal ({@link LostPin}), when there is one: last in the actions row. */
  children?: ReactNode;
}) {
  const time = timeOf(device.lostAt);
  return (
    <Callout tone="alert" icon={<IconPin size={16} />} className="v2-device-lost">
      <p>
        {device.lostBy ? (
          <FormattedMessage {...lostValueMessages.banner} values={{ time, user: <strong>{device.lostBy}</strong> }} />
        ) : (
          <FormattedMessage {...lostValueMessages.bannerNoUser} values={{ time }} />
        )}{' '}
        <FormattedMessage {...lostMessages.bannerHelp} />
      </p>
      {onFound || onWipe || children ? (
        <div className="v2-device-lost__actions">
          {onFound ? (
            <Button disabled={busy} onClick={onFound}>
              <FormattedMessage {...lostMessages.markFound} />
            </Button>
          ) : null}
          {onWipe ? (
            <Button variant="danger" icon={<IconFactoryReset />} disabled={busy} onClick={onWipe}>
              <FormattedMessage {...lostMessages.wipe} />
            </Button>
          ) : null}
          {children}
        </div>
      ) : null}
    </Callout>
  );
}

/**
 * Asks for the lock-screen message (required, prefilled) and whether to ring, then hands them to `onSend`. Keep it
 * mounted with `open` so it animates closed; a fresh `key` per opening gives fresh inputs.
 */
export function MarkLostDialog({
  open,
  target,
  busy,
  onCancel,
  onSend,
}: {
  open: boolean;
  /** Which device it acts on (DialogTarget). */
  target: ReactNode;
  busy: boolean;
  onCancel: () => void;
  onSend: (message: string, ring: boolean) => void;
}) {
  const intl = useIntl();
  const formId = useId();
  const [message, setMessage] = useState(() => intl.formatMessage(lostMessages.defaultText));
  const [ring, setRing] = useState(false);
  const canSend = message.trim() !== '';
  return (
    <Modal
      open={open}
      size="sm"
      role="alertdialog"
      title={intl.formatMessage(lostMessages.dialogTitle)}
      description={intl.formatMessage(lostMessages.dialogDescription)}
      onClose={onCancel}
      dismissOnBackdrop={false}
      footer={
        <>
          <Button size="lg" disabled={busy} onClick={onCancel}>
            <FormattedMessage {...lostMessages.cancel} />
          </Button>
          <Button size="lg" variant="primary" disabled={busy || !canSend} form={formId} type="submit">
            <FormattedMessage {...lostMessages.markLost} />
          </Button>
        </>
      }
    >
      {target}
      <form
        id={formId}
        className="v2-device-actionform"
        onSubmit={(e) => {
          e.preventDefault();
          if (open && !busy && canSend) onSend(message.trim(), ring);
        }}
      >
        <Field label={intl.formatMessage(lostMessages.message)}>
          <Textarea required value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        <Checkbox label={intl.formatMessage(lostMessages.ring)} checked={ring} onChange={(e) => setRing(e.target.checked)} />
      </form>
    </Modal>
  );
}

/** What the device did with the PIN, from its latest passcode reset's status; null when there is none to show. */
function pinStatus(
  intl: ReturnType<typeof useIntl>,
  status: string | null | undefined,
  detail: string | null | undefined,
): string | null {
  if (!status) return null;
  if (status === 'done') return intl.formatMessage(lostMessages.pinDone);
  if (status === 'pending' || status === 'delivered') return intl.formatMessage(lostMessages.pinWaiting);
  return detail
    ? intl.formatMessage(lostValueMessages.pinFailed, { detail })
    : intl.formatMessage(lostMessages.pinFailedNoDetail);
}

/**
 * The PIN Lost mode set, hidden until Reveal PIN (each reveal is in the audit log), then shown right of the button
 * (now Hide PIN) with whether the device took it.
 * Shown to an editor only: revealing needs edit_devices.
 */
export function LostPin({ deviceNumber }: { deviceNumber: string }) {
  const intl = useIntl();
  const [shown, setShown] = useState<{ pin: string; status?: string | null; detail?: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function reveal() {
    setBusy(true);
    setFailed(false);
    try {
      setShown(await revealLostPin(deviceNumber));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const status = shown ? pinStatus(intl, shown.status, shown.detail) : null;
  return (
    <div className="v2-device-lostpin">
      {shown ? (
        <>
          <Button icon={<IconEyeOff />} onClick={() => setShown(null)}>
            <FormattedMessage {...lostMessages.hide} />
          </Button>
          <span>
            <FormattedMessage {...lostMessages.pinLabel} />:{' '}
            <code className="v2-device-lostpin__pin" aria-label={intl.formatMessage(lostMessages.pinLabel)}>
              {shown.pin}
            </code>
          </span>
          {status ? <span className="v2-device-lostpin__status">{status}</span> : null}
        </>
      ) : (
        <Button icon={<IconEye />} disabled={busy} onClick={() => void reveal()}>
          <FormattedMessage {...lostMessages.reveal} />
        </Button>
      )}
      {failed ? (
        <span role="alert" className="v2-device-lostpin__status">
          <FormattedMessage {...lostMessages.revealFailed} />
        </span>
      ) : null}
    </div>
  );
}

/** For a device that is no longer lost but still has Lost mode's PIN (Mark as found kept or replaced it). */
export function LostPinCallout({ deviceNumber }: { deviceNumber: string }) {
  return (
    <Callout tone="info" icon={<IconKey size={16} />} className="v2-device-lost">
      <p>
        <FormattedMessage {...lostMessages.pinSetByLost} />
      </p>
      <LostPin deviceNumber={deviceNumber} />
    </Callout>
  );
}

const PIN_HELP: Record<LostPinChoice, MessageDescriptor> = {
  keep: lostMessages.pinKeepHelp,
  new: lostMessages.pinNewHelp,
  remove: lostMessages.pinRemoveHelp,
};

/** Mark as found for a device with a Lost mode PIN: asks what happens to it (keep, new, remove), then `onSend`. */
export function MarkFoundDialog({
  open,
  target,
  busy,
  onCancel,
  onSend,
}: {
  open: boolean;
  target: ReactNode;
  busy: boolean;
  onCancel: () => void;
  onSend: (pin: LostPinChoice, newPin?: string) => void;
}) {
  const intl = useIntl();
  const labelId = useId();
  const helpId = useId();
  const formId = useId();
  const [choice, setChoice] = useState<LostPinChoice>('keep');
  const [newPin, setNewPin] = useState('');
  const canSend = choice !== 'new' || TYPED_PIN.test(newPin);
  return (
    <Modal
      open={open}
      size="sm"
      title={intl.formatMessage(lostMessages.foundTitle)}
      description={intl.formatMessage(lostMessages.foundDescription)}
      onClose={onCancel}
      footer={
        <>
          <Button size="lg" disabled={busy} onClick={onCancel}>
            <FormattedMessage {...lostMessages.cancel} />
          </Button>
          <Button size="lg" variant="primary" disabled={busy || !canSend} form={formId} type="submit">
            <FormattedMessage {...lostMessages.markFound} />
          </Button>
        </>
      }
    >
      {target}
      <form
        id={formId}
        className="v2-device-actionform"
        onSubmit={(e) => {
          e.preventDefault();
          if (open && !busy && canSend) onSend(choice, choice === 'new' ? newPin : undefined);
        }}
      >
        <span id={labelId} className="v2-field__label">
          <FormattedMessage {...lostMessages.pinChoice} />
        </span>
        <Segmented<LostPinChoice>
          aria-labelledby={labelId}
          aria-describedby={helpId}
          value={choice}
          onChange={setChoice}
          options={[
            { value: 'keep', label: intl.formatMessage(lostMessages.pinKeep) },
            { value: 'new', label: intl.formatMessage(lostMessages.pinNew) },
            { value: 'remove', label: intl.formatMessage(lostMessages.pinRemove) },
          ]}
        />
        <p id={helpId} className="v2-device-lostpin__status">
          <FormattedMessage {...PIN_HELP[choice]} />
        </p>
        {choice === 'new' ? (
          <Field label={intl.formatMessage(lostMessages.newPin)}>
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={16}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/[^0-9]/g, ''))}
            />
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
