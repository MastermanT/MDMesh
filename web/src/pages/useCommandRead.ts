import { useEffect, useRef, useState } from 'react';
import { defineMessages, useIntl } from 'react-intl';
import type { CommandHistoryItem, QueueCommandRequest } from '../api/commands';
import { scanProgress } from '../data/deviceApps';

/** How long a read waits for the device, as the kiosk picker does (api/deviceApps runForResult). */
const READ_TIMEOUT_MS = 75_000;

const messages = defineMessages({
  timedOut: { id: 'device.read.timedOut', defaultMessage: 'Timed out waiting for the device (is it online?)' },
});

/** The page's queue: toasts the outcome, nudges the device and refreshes the polled history. */
export type Queue = (
  label: string,
  request: () => QueueCommandRequest,
  onQueued?: (cmdId: number | string | undefined) => void,
) => Promise<boolean>;

export interface CommandReadState {
  /** Queued and not answered yet (and not timed out). */
  running: boolean;
  /** Why the last read gave no result. */
  error: string | null;
  start: () => void;
  /** Sends another command the same way (a change whose result the page reads like the read's, e.g. wifi.save). */
  run: (label: string, request: QueueCommandRequest) => void;
}

/**
 * A command that asks the device for something and answers in its result (apps.scan, wifi.list): queues it through
 * the page's queue and follows it in the page's polled history, so there is no second poll. Kept by the page, so a
 * read in flight survives a tab change; a different device forgets it.
 */
export function useCommandRead(
  number: string | undefined,
  history: readonly CommandHistoryItem[],
  queue: Queue,
  label: string,
  request: QueueCommandRequest,
): CommandReadState {
  const intl = useIntl();
  const [queueing, setQueueing] = useState(false);
  const [queued, setQueued] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    seq.current++;
    setQueueing(false);
    setQueued(null);
    setTimedOut(false);
  }, [number]);

  const progress = queued ? scanProgress(history, queued) : null;
  const waiting = progress?.state === 'pending';
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setTimedOut(true), READ_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [queued, waiting]);

  async function send(sendLabel: string, sendRequest: QueueCommandRequest) {
    const mine = ++seq.current;
    setQueueing(true);
    setQueued(null);
    setTimedOut(false);
    try {
      await queue(sendLabel, () => sendRequest, (cmdId) => {
        if (mine === seq.current && cmdId != null) setQueued(String(cmdId));
      });
    } finally {
      if (mine === seq.current) setQueueing(false);
    }
  }

  return {
    running: queueing || (waiting && !timedOut),
    error:
      progress?.state === 'failed'
        ? progress.reason
        : waiting && timedOut
          ? intl.formatMessage(messages.timedOut)
          : null,
    start: () => void send(label, request),
    run: (l, r) => void send(l, r),
  };
}
