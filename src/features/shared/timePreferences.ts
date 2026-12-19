import { File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';

import {
  isTimeFormatPreference,
  type TimeFormatPreference,
} from '../../ledger/dates';

const UI_PREFS_FILENAME = 'project-ledger-ui-prefs.json';

type TimeFormatListener = (next: TimeFormatPreference) => void;

let currentTimeFormat: TimeFormatPreference = '24h';
let hydrated = false;
let hydratingPromise: Promise<void> | null = null;
const listeners = new Set<TimeFormatListener>();

function emitTimeFormat(next: TimeFormatPreference): void {
  for (const listener of listeners) {
    listener(next);
  }
}

async function readSavedTimeFormat(): Promise<TimeFormatPreference | null> {
  try {
    const file = new File(Paths.document, UI_PREFS_FILENAME);
    if (!file.exists) return null;
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = (parsed as Record<string, unknown>).timeFormat;
    return isTimeFormatPreference(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

async function writeSavedTimeFormat(next: TimeFormatPreference): Promise<void> {
  try {
    const file = new File(Paths.document, UI_PREFS_FILENAME);
    file.create({ overwrite: true });
    await file.write(JSON.stringify({ timeFormat: next }));
  } catch {
    // Non-fatal: keep in-memory preference if disk write fails
  }
}

function ensureHydrated(): void {
  if (hydrated || hydratingPromise) return;
  hydratingPromise = readSavedTimeFormat()
    .then(saved => {
      hydrated = true;
      if (saved && saved !== currentTimeFormat) {
        currentTimeFormat = saved;
        emitTimeFormat(saved);
      }
    })
    .finally(() => {
      hydratingPromise = null;
    });
}

export function getTimeFormatPreference(): TimeFormatPreference {
  return currentTimeFormat;
}

export function setTimeFormatPreference(next: TimeFormatPreference): void {
  hydrated = true;
  if (next === currentTimeFormat) {
    void writeSavedTimeFormat(next);
    return;
  }
  currentTimeFormat = next;
  emitTimeFormat(next);
  void writeSavedTimeFormat(next);
}

export function useTimeFormat(): [TimeFormatPreference, (next: TimeFormatPreference) => void] {
  const [timeFormat, setLocalFormat] = useState<TimeFormatPreference>(() => currentTimeFormat);

  useEffect(() => {
    ensureHydrated();
    setLocalFormat(currentTimeFormat);
    const listener: TimeFormatListener = next => {
      setLocalFormat(next);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const update = useCallback((next: TimeFormatPreference) => {
    setTimeFormatPreference(next);
  }, []);

  return [timeFormat, update];
}
