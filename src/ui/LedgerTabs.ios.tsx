import {
  BottomSheet,
  ContentUnavailableView,
  Group,
  NavigationDestination,
  NavigationStack,
  TabView,
} from '@expo/ui/swift-ui';
import {
  interactiveDismissDisabled,
  presentationDetents,
  presentationDragIndicator,
  tabViewStyle,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { type LedgerStore } from '../db/ledger-store';
import { generateDraftId } from '../db/runtime';
import { EntriesScreen } from '../features/entries/EntriesScreen.ios';
import { EntryDetailScreen } from '../features/entries/EntryDetailScreen.ios';
import { OverviewScreen } from '../features/overview/OverviewScreen.ios';
import { ProjectDetailScreen } from '../features/projects/ProjectDetailScreen.ios';
import { ProjectsScreen } from '../features/projects/ProjectsScreen.ios';
import { SettingsScreen } from '../features/settings/SettingsScreen.ios';
import { StatsScreen } from '../features/stats/StatsScreen.ios';
import {
  type ActiveSheet,
  type EntriesFilterPreset,
  entryRoute,
  type LedgerTabId,
  type LedgerUiActions,
  parseRoute,
  projectRoute,
  SETTINGS_ROUTE,
  useStoreRevision,
} from '../features/shared/useLedgerData';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../ledger/currencies';
import { type EntryListItem, type ProjectSummary } from '../ledger/types';
import { EntrySheetContent } from './EntrySheet.ios';
import {
  OpeningBalanceSheetContent,
  ProjectSheetContent,
  RestorePreviewSheetContent,
} from './LedgerModals.ios';

type LedgerTabsProps = {
  store: LedgerStore;
  initialProjectId?: string;
};

const MAX_PRELOADED_PER_TAB = 24;

function mergeProjectCache(
  prev: Record<string, ProjectSummary>,
  items: ProjectSummary[],
): Record<string, ProjectSummary> {
  let changed = false;
  for (const item of items) {
    const existing = prev[item.id];
    if (
      !existing ||
      existing.name !== item.name ||
      existing.budgetCents !== item.budgetCents ||
      existing.costCents !== item.costCents ||
      existing.incomeCents !== item.incomeCents ||
      existing.incomeCount !== item.incomeCount ||
      existing.archivedAt !== item.archivedAt ||
      existing.expenseCount !== item.expenseCount ||
      existing.updatedAt !== item.updatedAt
    ) {
      changed = true;
      break;
    }
  }
  if (!changed) return prev;
  const next = { ...prev };
  for (const item of items) {
    next[item.id] = item;
  }
  return next;
}

function mergeEntryCache(
  prev: Record<string, EntryListItem>,
  items: EntryListItem[],
): Record<string, EntryListItem> {
  let changed = false;
  for (const item of items) {
    const existing = prev[item.id];
    if (
      !existing ||
      existing.title !== item.title ||
      existing.amountCents !== item.amountCents ||
      existing.refundedCents !== item.refundedCents ||
      existing.projectId !== item.projectId ||
      existing.effectiveProjectId !== item.effectiveProjectId ||
      existing.effectiveProjectName !== item.effectiveProjectName ||
      existing.effectiveProjectArchived !== item.effectiveProjectArchived ||
      existing.occurredOn !== item.occurredOn ||
      existing.originalCurrency !== item.originalCurrency ||
      existing.originalAmountCents !== item.originalAmountCents ||
      existing.exchangeRate !== item.exchangeRate ||
      existing.paymentChannel !== item.paymentChannel ||
      existing.roomName !== item.roomName ||
      existing.checkInTime !== item.checkInTime ||
      existing.checkOutTime !== item.checkOutTime ||
      existing.durationMinutes !== item.durationMinutes ||
      existing.updatedAt !== item.updatedAt
    ) {
      changed = true;
      break;
    }
  }
  if (!changed) return prev;
  const next = { ...prev };
  for (const item of items) {
    next[item.id] = item;
  }
  return next;
}

function mergeRoutes(prev: string[], incoming: string[]): string[] {
  const combined = Array.from(new Set([...incoming, ...prev])).slice(0, MAX_PRELOADED_PER_TAB);
  if (combined.length === prev.length && combined.every((r, idx) => r === prev[idx])) {
    return prev;
  }
  return combined;
}

export function LedgerTabs({ store, initialProjectId }: LedgerTabsProps) {
  const revision = useStoreRevision(store);
  const [ledgerCurrency, setLedgerCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);

  useEffect(() => {
    let active = true;
    store
      .getLedgerConfig()
      .then(cfg => {
        if (active && cfg) {
          setLedgerCurrency(cfg.currency);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision, store]);

  const [activeTab, setActiveTab] = useState<LedgerTabId>(
    initialProjectId ? 'projects' : 'overview',
  );
  const [overviewPath, setOverviewPath] = useState<string[]>([]);
  const [projectsPath, setProjectsPath] = useState<string[]>(() =>
    initialProjectId ? [projectRoute(initialProjectId)] : [],
  );
  const [entriesPath, setEntriesPath] = useState<string[]>([]);
  const [statsPath, setStatsPath] = useState<string[]>([]);

  // Pre-mounted destination routes per tab + cached item metadata so pushed screens
  // already carry their exact navigationTitle and Toolbar before the push slide begins.
  const [projectCache, setProjectCache] = useState<Record<string, ProjectSummary>>({});
  const [entryCache, setEntryCache] = useState<Record<string, EntryListItem>>({});
  const [overviewPreload, setOverviewPreload] = useState<string[]>([]);
  const [projectsPreload, setProjectsPreload] = useState<string[]>([]);
  const [entriesPreload, setEntriesPreload] = useState<string[]>([]);
  const [statsPreload, setStatsPreload] = useState<string[]>([]);

  const [activeSheet, setActiveSheet] = useState<ActiveSheet | null>(null);
  const [sheetDirty, setSheetDirty] = useState(false);
  const [entriesFilterPreset, setEntriesFilterPreset] = useState<EntriesFilterPreset | null>(null);

  const registerProjects = useCallback(
    (tab: LedgerTabId, projects: ProjectSummary[]) => {
      if (projects.length === 0) return;
      setProjectCache(prev => mergeProjectCache(prev, projects));
      const routes = projects.map(p => projectRoute(p.id));
      if (tab === 'overview') {
        setOverviewPreload(prev => mergeRoutes(prev, routes));
      } else if (tab === 'projects') {
        setProjectsPreload(prev => mergeRoutes(prev, routes));
      } else if (tab === 'stats') {
        setStatsPreload(prev => mergeRoutes(prev, routes));
      } else {
        setEntriesPreload(prev => mergeRoutes(prev, routes));
      }
    },
    [],
  );

  const registerEntries = useCallback(
    (tab: LedgerTabId, entries: EntryListItem[]) => {
      if (entries.length === 0) return;
      setEntryCache(prev => mergeEntryCache(prev, entries));
      const routes = entries.map(e => entryRoute(e.id));
      if (tab === 'overview') {
        setOverviewPreload(prev => mergeRoutes(prev, routes));
      } else if (tab === 'projects') {
        setProjectsPreload(prev => mergeRoutes(prev, routes));
      } else if (tab === 'stats') {
        setStatsPreload(prev => mergeRoutes(prev, routes));
      } else {
        setEntriesPreload(prev => mergeRoutes(prev, routes));
      }
    },
    [],
  );

  const preloadOverviewProjects = useCallback(
    (items: ProjectSummary[]) => registerProjects('overview', items),
    [registerProjects],
  );
  const preloadOverviewEntries = useCallback(
    (items: EntryListItem[]) => registerEntries('overview', items),
    [registerEntries],
  );
  const preloadProjectsTab = useCallback(
    (items: ProjectSummary[]) => registerProjects('projects', items),
    [registerProjects],
  );
  const preloadProjectsEntries = useCallback(
    (items: EntryListItem[]) => registerEntries('projects', items),
    [registerEntries],
  );
  const preloadEntriesTab = useCallback(
    (items: EntryListItem[]) => registerEntries('entries', items),
    [registerEntries],
  );
  const preloadEntriesProjects = useCallback(
    (items: ProjectSummary[]) => registerProjects('entries', items),
    [registerProjects],
  );
  const preloadStatsProjects = useCallback(
    (items: ProjectSummary[]) => registerProjects('stats', items),
    [registerProjects],
  );
  const preloadStatsEntries = useCallback(
    (items: EntryListItem[]) => registerEntries('stats', items),
    [registerEntries],
  );

  const closeSheet = useCallback(() => {
    setSheetDirty(false);
    setActiveSheet(null);
  }, []);

  const actions: LedgerUiActions = useMemo(
    () => ({
      openCreateEntry: options => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'createEntry',
          draftId: generateDraftId(),
          initialKind: options?.initialKind ?? 'expense',
          prefillProjectId: options?.prefillProjectId,
          duplicateFrom: options?.duplicateFrom,
        });
      },
      openCreateRefund: (originalEntry, refundableRemainingCents) => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'createRefund',
          draftId: generateDraftId(),
          originalEntry,
          refundableRemainingCents,
        });
      },
      openEditEntry: (entry, refundedCents, earliestRefundDate) => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'editEntry',
          entry,
          refundedCents,
          earliestRefundDate,
        });
      },
      openCreateProject: () => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'createProject',
          draftId: generateDraftId(),
        });
      },
      openEditProject: project => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'editProject',
          project,
        });
      },
      openEditOpening: ledger => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'editOpening',
          ledger,
        });
      },
      openRestorePreview: (fileName, summary) => {
        setSheetDirty(false);
        setActiveSheet({
          type: 'restorePreview',
          fileName,
          summary,
        });
      },
      switchTab: tab => {
        setActiveTab(tab);
      },
      openEntriesWithFilter: preset => {
        setEntriesPath([]);
        setEntriesFilterPreset(prev => ({
          token: (prev?.token ?? 0) + 1,
          scope: preset.scope,
          kind: preset.kind,
          datePreset: preset.datePreset,
          paymentChannel: preset.paymentChannel,
          roomName: preset.roomName,
        }));
        setActiveTab('entries');
      },
    }),
    [],
  );

  const handleRestoredBackup = useCallback(() => {
    setSheetDirty(false);
    setActiveSheet(null);
    setOverviewPath([]);
    setProjectsPath([]);
    setEntriesPath([]);
    setStatsPath([]);
    setOverviewPreload([]);
    setProjectsPreload([]);
    setEntriesPreload([]);
    setStatsPreload([]);
    setProjectCache({});
    setEntryCache({});
    setActiveTab('overview');
  }, []);

  const renderDestinations = useCallback(
    (
      tab: LedgerTabId,
      path: string[],
      setPath: React.Dispatch<React.SetStateAction<string[]>>,
      preloadedRoutes: string[],
      includeSettings: boolean,
    ) => {
      const uniqueRoutes = Array.from(
        new Set([...(includeSettings ? [SETTINGS_ROUTE] : []), ...preloadedRoutes, ...path]),
      );
      const onChildPreloadEntries =
        tab === 'overview'
          ? preloadOverviewEntries
          : tab === 'projects'
            ? preloadProjectsEntries
            : tab === 'stats'
              ? preloadStatsEntries
              : preloadEntriesTab;

      return uniqueRoutes.map(route => {
        const isActive = path.includes(route);
        const parsed = parseRoute(route);
        if (parsed.type === 'settings') {
          return (
            <NavigationDestination key={route} value={route}>
              <SettingsScreen store={store} actions={actions} isActive={isActive} />
            </NavigationDestination>
          );
        }
        if (parsed.type === 'project') {
          return (
            <NavigationDestination key={route} value={route}>
              <ProjectDetailScreen
                store={store}
                projectId={parsed.id}
                currency={ledgerCurrency}
                actions={actions}
                initialProject={projectCache[parsed.id]}
                isActive={isActive}
                onPreloadEntries={onChildPreloadEntries}
              />
            </NavigationDestination>
          );
        }
        if (parsed.type === 'entry') {
          return (
            <NavigationDestination key={route} value={route}>
              <EntryDetailScreen
                store={store}
                entryId={parsed.id}
                currency={ledgerCurrency}
                actions={actions}
                initialEntry={entryCache[parsed.id]}
                isActive={isActive}
                onPreloadEntries={onChildPreloadEntries}
                onDeleted={() => {
                  setPath(prev => prev.filter(item => item !== route));
                }}
              />
            </NavigationDestination>
          );
        }
        return (
          <NavigationDestination key={route} value={route}>
            <ContentUnavailableView
              title="页面不可用"
              systemImage="questionmark.circle"
              description="未能识别该页面路径。"
            />
          </NavigationDestination>
        );
      });
    },
    [
      actions,
      entryCache,
      ledgerCurrency,
      preloadEntriesTab,
      preloadOverviewEntries,
      preloadProjectsEntries,
      preloadStatsEntries,
      projectCache,
      store,
    ],
  );

  const tabView = (
    <TabView
      selection={activeTab}
      onSelectionChange={selection => {
        if (
          selection === 'overview' ||
          selection === 'projects' ||
          selection === 'entries' ||
          selection === 'stats'
        ) {
          setActiveTab(selection);
        }
      }}
      modifiers={[tabViewStyle({ type: 'automatic' })]}>
      <TabView.Tab value="overview" label="总览" systemImage="wallet.pass.fill">
        <NavigationStack path={overviewPath} onPathChange={setOverviewPath}>
          <OverviewScreen
            store={store}
            actions={actions}
            onPreloadProjects={preloadOverviewProjects}
            onPreloadEntries={preloadOverviewEntries}
            onOpenSettings={() => {
              setOverviewPath(prev =>
                prev[prev.length - 1] === SETTINGS_ROUTE ? prev : [...prev, SETTINGS_ROUTE],
              );
            }}
          />
          {renderDestinations('overview', overviewPath, setOverviewPath, overviewPreload, true)}
        </NavigationStack>
      </TabView.Tab>

      <TabView.Tab value="projects" label="项目" systemImage="folder.fill">
        <NavigationStack path={projectsPath} onPathChange={setProjectsPath}>
          <ProjectsScreen
            store={store}
            currency={ledgerCurrency}
            actions={actions}
            onPreloadProjects={preloadProjectsTab}
          />
          {renderDestinations('projects', projectsPath, setProjectsPath, projectsPreload, false)}
        </NavigationStack>
      </TabView.Tab>

      <TabView.Tab value="entries" label="流水" systemImage="list.bullet.rectangle.fill">
        <NavigationStack path={entriesPath} onPathChange={setEntriesPath}>
          <EntriesScreen
            store={store}
            currency={ledgerCurrency}
            actions={actions}
            filterPreset={entriesFilterPreset}
            onPreloadEntries={preloadEntriesTab}
            onPreloadProjects={preloadEntriesProjects}
          />
          {renderDestinations('entries', entriesPath, setEntriesPath, entriesPreload, false)}
        </NavigationStack>
      </TabView.Tab>

      <TabView.Tab value="stats" label="统计" systemImage="chart.pie.fill">
        <NavigationStack path={statsPath} onPathChange={setStatsPath}>
          <StatsScreen
            store={store}
            actions={actions}
            onPreloadProjects={preloadStatsProjects}
            onPreloadEntries={preloadStatsEntries}
          />
          {renderDestinations('stats', statsPath, setStatsPath, statsPreload, false)}
        </NavigationStack>
      </TabView.Tab>
    </TabView>
  );

  const sheetKey = activeSheet
    ? activeSheet.type === 'createEntry' ||
      activeSheet.type === 'createRefund' ||
      activeSheet.type === 'createProject'
      ? `${activeSheet.type}:${activeSheet.draftId}`
      : activeSheet.type === 'editEntry'
        ? `editEntry:${activeSheet.entry.id}:${activeSheet.entry.updatedAt}`
        : activeSheet.type === 'editProject'
          ? `editProject:${activeSheet.project.id}:${activeSheet.project.updatedAt}`
          : activeSheet.type === 'editOpening'
            ? `editOpening:${activeSheet.ledger.openingCents}:${activeSheet.ledger.openedOn}:${activeSheet.ledger.currency}`
            : `restore:${activeSheet.fileName}:${activeSheet.summary.exportedAt}`
    : 'none';

  return (
    <BottomSheet
      isPresented={activeSheet !== null}
      onIsPresentedChange={open => {
        if (!open) {
          closeSheet();
        }
      }}
      anchor={tabView}>
      <Group
        modifiers={[
          presentationDetents(['large']),
          presentationDragIndicator('visible'),
          interactiveDismissDisabled(sheetDirty),
        ]}>
        {activeSheet?.type === 'createEntry' ||
        activeSheet?.type === 'createRefund' ||
        activeSheet?.type === 'editEntry' ? (
          <EntrySheetContent
            key={sheetKey}
            store={store}
            baseCurrency={ledgerCurrency}
            config={activeSheet}
            onDirtyChange={setSheetDirty}
            onClose={closeSheet}
          />
        ) : activeSheet?.type === 'createProject' ? (
          <ProjectSheetContent
            key={sheetKey}
            store={store}
            currency={ledgerCurrency}
            mode={{ type: 'create', draftId: activeSheet.draftId }}
            onDirtyChange={setSheetDirty}
            onClose={closeSheet}
          />
        ) : activeSheet?.type === 'editProject' ? (
          <ProjectSheetContent
            key={sheetKey}
            store={store}
            currency={ledgerCurrency}
            mode={{ type: 'edit', project: activeSheet.project }}
            onDirtyChange={setSheetDirty}
            onClose={closeSheet}
          />
        ) : activeSheet?.type === 'editOpening' ? (
          <OpeningBalanceSheetContent
            key={sheetKey}
            store={store}
            ledger={activeSheet.ledger}
            onDirtyChange={setSheetDirty}
            onClose={closeSheet}
          />
        ) : activeSheet?.type === 'restorePreview' ? (
          <RestorePreviewSheetContent
            key={sheetKey}
            store={store}
            fileName={activeSheet.fileName}
            summary={activeSheet.summary}
            onClose={closeSheet}
            onRestored={handleRestoredBackup}
          />
        ) : null}
      </Group>
    </BottomSheet>
  );
}
