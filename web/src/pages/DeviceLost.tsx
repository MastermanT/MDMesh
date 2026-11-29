// Lost mode (#268): the red Lost badge, the device page's banner, and the dialog that marks a device lost. The server
// does the steps (AgentAdminResource.markLost / markFound); these only ask and show.
import { useId, useState, type ReactNode } from 'react';
import { defineMessage, defineMessages, FormattedMessage, useIntl, type PrimitiveType } from 'react-intl';
import type { DeviceView } from '../api/devices';
import { Badge, Button, Callout, Checkbox, Field, IconFactoryReset, IconPin, Modal, Textarea } from '../ui';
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
      'Locks the device, shows your message on its lock screen, and switches it to Always-on and Accurate location. Its location is kept even if its configuration says Do not track. Mark as found undoes this.',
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
});

/** Messages with values, typed one by one (a PrimitiveType value also takes an element). */
export const lostValueMessages = {
  badgeTitle: defineMessage<{ time: string }>({ id: 'devices.lost.badgeTitle', defaultMessage: 'Marked lost {time}' }),
  banner: defineMessage<{ time: PrimitiveType; user: PrimitiveType }>({
    id: 'devices.lost.banner',
    defaultMessage: 'Lost since {time}, marked by {user}.',
  }),
  bannerNoUser: defineMessage<{ time: PrimitiveType }>({ id: 'devices.lost.bannerNoUser', defaultMessage: 'Lost since {time}.' }),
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

/** The device page's banner for a lost device: since when and by whom, with Mark as found and Wipe for an editor. */
export function LostBanner({
  device,
  busy,
  onFound,
  onWipe,
}: {
  device: Pick<DeviceView, 'lostAt' | 'lostBy'> & { lostAt: number };
  busy: boolean;
  /** Absent for a role that can't send commands. */
  onFound?: () => void;
  onWipe?: () => void;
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
      {onFound || onWipe ? (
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
