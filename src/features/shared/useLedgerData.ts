import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { type LedgerStore } from '../../db/ledger-store';
import { type DatePreset } from '../../ledger/dates';
import {
  type EntryKind,
  type EntryListItem,
  type EntryScopeFilter,
  type LedgerConfig,
  type PaymentChannel,
  type ProjectSummary,
  type ValidatedBackupSummary,
} from '../../ledger/types';

export type EntriesFilterPreset = {
  token: number;
  scope?: EntryScopeFilter;
  kind?: EntryKind | 'all';
  datePreset?: DatePreset;
  paymentChannel?: PaymentChannel | 'all';
  roomName?: string | null;
};

export type LedgerTabId = 'overview' | 'projects' | 'entries' | 'stats';

export const SETTINGS_ROUTE = 'settings';

export function projectRoute(projectId: string): string {
  return `project:${projectId}`;
}

export function entryRoute(entryId: string): string {
  return `entry:${entryId}`;
}

export type ParsedRoute =
  | { type: 'settings' }
  | { type: 'project'; id: string }
  | { type: 'entry'; id: string }
  | { type: 'unknown'; raw: string };

export function parseRoute(route: string): ParsedRoute {
  if (route === SETTINGS_ROUTE) {
    return { type: 'settings' };
  }
  if (route.startsWith('project:')) {
    return { type: 'project', id: route.slice('project:'.length) };
  }
  if (route.startsWith('entry:')) {
    return { type: 'entry', id: route.slice('entry:'.length) };
  }
  return { type: 'unknown', raw: route };
}

export type ActiveSheet =
  | {
      type: 'createEntry';
      draftId: string;
      initialKind: 'expense' | 'income';
      /** undefined = user must explicitly select project or non-project; string = prefilled project */
      prefillProjectId?: string;
      /** When set, copies fields (except date) from an existing expense or income entry */
      duplicateFrom?: EntryListItem;
    }
  | {
      type: 'createRefund';
      draftId: string;
      originalEntry: EntryListItem;
      refundableRemainingCents: number;
    }
  | {
      type: 'editEntry';
      entry: EntryListItem;
      refundedCents: number;
      earliestRefundDate: string | null;
    }
  | {
      type: 'createProject';
      draftId: string;
    }
  | {
      type: 'editProject';
      project: ProjectSummary;
    }
  | {
      type: 'editOpening';
      ledger: LedgerConfig;
    }
  | {
      type: 'restorePreview';
      fileName: string;
      summary: ValidatedBackupSummary;
    };

export type LedgerUiActions = {
  openCreateEntry: (options?: {
    initialKind?: 'expense' | 'income';
    prefillProjectId?: string;
    duplicateFrom?: EntryListItem;
  }) => void;
  openCreateRefund: (originalEntry: EntryListItem, refundableRemainingCents: number) => void;
  openEditEntry: (
    entry: EntryListItem,
    refundedCents: number,
    earliestRefundDate: string | null,
  ) => void;
  openCreateProject: () => void;
  openEditProject: (project: ProjectSummary) => void;
  openEditOpening: (ledger: LedgerConfig) => void;
  openRestorePreview: (fileName: string, summary: ValidatedBackupSummary) => void;
  switchTab: (tab: LedgerTabId) => void;
  openEntriesWithFilter: (preset: {
    scope?: EntryScopeFilter;
    kind?: EntryKind | 'all';
    datePreset?: DatePreset;
    paymentChannel?: PaymentChannel | 'all';
    roomName?: string | null;
  }) => void;
};

export type PreloadCallbacks = {
  onPreloadProjects?: (projects: ProjectSummary[]) => void;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
};

export function useStoreRevision(store: LedgerStore): number {
  const [revision, setRevision] = useState(() => store.getRevision());

  useEffect(() => {
    setRevision(store.getRevision());
    return store.subscribe(nextRevision => {
      setRevision(nextRevision);
    });
  }, [store]);

  return revision;
}

export function useIsLargeText(): boolean {
  const { fontScale } = useWindowDimensions();
  return fontScale >= 1.35;
}

export function getErrorMessage(error: unknown, fallback = '操作失败，请重试'): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}
