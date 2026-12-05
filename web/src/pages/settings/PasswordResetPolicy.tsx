import { useEffect, useState } from 'react';
import { defineMessages, useIntl } from 'react-intl';
import { getPasswordResetPolicy, managementError, savePasswordResetPolicy } from '../../api/users';
import { Callout, LinkButton, Toggle, useToast } from '../../ui';

const LABEL_ID = 'v2-users-password-reset';
const HELP_ID = 'v2-users-password-reset-help';

const messages = defineMessages({
  label: { id: 'settings.users.passwordReset.label', defaultMessage: 'Users choose their own password' },
  help: {
    id: 'settings.users.passwordReset.help',
    defaultMessage: 'A new account, or one you set a password for, picks its own password at its next sign-in.',
  },
  loadError: { id: 'settings.users.passwordReset.loadError', defaultMessage: 'Couldn’t load this setting.' },
  retry: { id: 'settings.users.passwordReset.retry', defaultMessage: 'Retry' },
  saved: { id: 'settings.users.passwordReset.saved', defaultMessage: 'Password setting saved' },
  savedOn: {
    id: 'settings.users.passwordReset.savedOn',
    defaultMessage: 'Passwords you set from now on work for the first sign-in only.',
  },
  savedOff: {
    id: 'settings.users.passwordReset.savedOff',
    defaultMessage: 'Passwords you set from now on stay until the user changes them.',
  },
});

/** Settings → Users & roles: the server's password reset policy (settings.passwordReset), saved on change. */
export function PasswordResetPolicy() {
  const intl = useIntl();
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoadFailed(false);
    getPasswordResetPolicy(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setOn(value);
      },
      () => {
        if (!controller.signal.aborted) setLoadFailed(true);
      },
    );
    return () => controller.abort();
  }, [retry]);

  const change = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await savePasswordResetPolicy(next);
      setOn(next);
      toast.push(
        'ok',
        intl.formatMessage(messages.saved),
        intl.formatMessage(next ? messages.savedOn : messages.savedOff),
      );
    } catch (e) {
      setSaveError(managementError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="v2-users-policy">
      <div className="v2-settings-pref">
        <div className="v2-settings-pref__text">
          <span id={LABEL_ID} className="v2-settings-pref__label">
            {intl.formatMessage(messages.label)}
          </span>
          <span id={HELP_ID} className="v2-settings-pref__help">
            {loadFailed ? (
              <>
                {intl.formatMessage(messages.loadError)}{' '}
                <LinkButton tone="inline" onClick={() => setRetry((r) => r + 1)}>
                  {intl.formatMessage(messages.retry)}
                </LinkButton>
              </>
            ) : (
              intl.formatMessage(messages.help)
            )}
          </span>
        </div>
        <Toggle
          className="v2-settings-pref__control"
          aria-labelledby={LABEL_ID}
          aria-describedby={HELP_ID}
          checked={on === true}
          disabled={on === null || saving}
          onChange={(next) => void change(next)}
        />
      </div>
      {saveError ? (
        <Callout tone="alert" role="alert">
          {saveError}
        </Callout>
      ) : null}
    </div>
  );
}
