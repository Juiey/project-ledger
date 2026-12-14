import {
  Alert,
  Button,
  ContentUnavailableView,
  HStack,
  Image,
  LabeledContent,
  List,
  Menu,
  NavigationLink,
  Picker,
  ProgressView,
  Section,
  Text,
  Toolbar,
  ToolbarItem,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  buttonStyle,
  disabled,
  font,
  foregroundStyle,
  labelStyle,
  lineLimit,
  listStyle,
  minimumScaleFactor,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  pickerStyle,
  progressViewStyle,
  refreshable,
  tag,
  textSelection,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../../ledger/currencies';
import { getTodayDateString } from '../../ledger/dates';
import { formatCents } from '../../ledger/money';
import { type EntryListItem, type ProjectSummary } from '../../ledger/types';
import { EntryRow, FloatingAddButton } from '../shared/LedgerRows.ios';
import {
  entryRoute,
  getErrorMessage,
  type LedgerUiActions,
  useStoreRevision,
} from '../shared/useLedgerData';

type ProjectDetailScreenProps = {
  store: LedgerStore;
  projectId: string;
  currency?: CurrencyCode;
  actions: LedgerUiActions;
  initialProject?: ProjectSummary;
  isActive?: boolean;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
};

export function ProjectDetailScreen({
  store,
  projectId,
  currency = DEFAULT_CURRENCY,
  actions,
  initialProject,
  isActive = true,
  onPreloadEntries,
}: ProjectDetailScreenProps) {
  const revision = useStoreRevision(store);
  const [project, setProject] = useState<ProjectSummary | null>(initialProject ?? null);
  const [expenses, setExpenses] = useState<EntryListItem[]>([]);
  const [timeline, setTimeline] = useState<EntryListItem[]>([]);
  const [viewMode, setViewMode] = useState<'purchases' | 'timeline'>('purchases');
  const [loading, setLoading] = useState(!initialProject);
  const [entriesLoaded, setEntriesLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archivedAlertOpen, setArchivedAlertOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  // Keep pre-mounted summary in sync when list/overview updates while off-screen
  useEffect(() => {
    if (initialProject && !isActive) {
      setProject(initialProject);
      setLoading(false);
    }
  }, [initialProject, isActive]);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const [proj, expList, allList] = await Promise.all([
        store.getProject(projectId),
        store.listProjectExpenses(projectId),
        store.listProjectTimeline(projectId),
      ]);
      if (reqId !== reqIdRef.current) return;
      setProject(proj);
      setExpenses(expList);
      setTimeline(allList);
      setEntriesLoaded(true);
      onPreloadEntries?.(allList.slice(0, 15));
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取项目详情失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [onPreloadEntries, projectId, store]);

  useEffect(() => {
    if (!isActive) return;
    void load();
  }, [isActive, load, revision]);

  const handleToggleArchive = useCallback(async () => {
    if (!project) return;
    try {
      await store.setProjectArchived(project.id, project.archivedAt === null);
    } catch (err) {
      setActionError(getErrorMessage(err, '更新项目状态失败'));
    }
  }, [project, store]);

  const handleAddExpense = useCallback(() => {
    if (!project) return;
    if (project.archivedAt !== null) {
      setArchivedAlertOpen(true);
      return;
    }
    actions.openCreateEntry({
      initialKind: 'expense',
      prefillProjectId: project.id,
    });
  }, [actions, project]);

  const todayStr = getTodayDateString();
  const isArchived = project?.archivedAt !== null;
  const isOverBudget = (project?.overBudgetCents ?? 0) > 0;
  const isNearLimit = !isOverBudget && (project?.usagePercent ?? 0) >= 85;
  const progressTint = isArchived ? 'gray' : isOverBudget ? 'red' : isNearLimit ? 'orange' : 'blue';

  const titleText = project?.name ?? initialProject?.name ?? '项目详情';
  const activeRecords = viewMode === 'purchases' ? expenses : timeline;

  const body =
    loading && !project && !error ? (
      <VStack alignment="center" spacing={12}>
        <ProgressView />
        <Text
          modifiers={[
            font({ textStyle: 'subheadline' }),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          正在加载项目…
        </Text>
      </VStack>
    ) : error || !project ? (
      <ContentUnavailableView
        title="无法打开项目"
        systemImage="exclamationmark.triangle"
        description={error ?? '未找到该项目，可能已被移除。'}
        actions={
          <Button
            label="重试"
            onPress={() => {
              setLoading(true);
              void load();
            }}
            modifiers={[buttonStyle('borderedProminent')]}
          />
        }
      />
    ) : (
      <ZStack alignment="bottomTrailing">
        <List modifiers={[listStyle('insetGrouped'), refreshable(load)]}>
        <Section>
          <VStack alignment="leading" spacing={10} modifiers={[padding({ vertical: 6 })]}>
            <HStack spacing={6}>
              {isOverBudget ? (
                <Image
                  systemName="exclamationmark.triangle.fill"
                  modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle('red')]}
                />
              ) : null}
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline' }),
                  foregroundStyle(
                    isOverBudget ? 'red' : { type: 'hierarchical', style: 'secondary' },
                  ),
                ]}>
                {isOverBudget ? '已超出预算' : '预算剩余'}
              </Text>
            </HStack>

            <Text
              modifiers={[
                font({ textStyle: 'largeTitle', weight: 'bold' }),
                monospacedDigit(),
                lineLimit(1),
                minimumScaleFactor(0.7),
                textSelection(true),
                foregroundStyle(isOverBudget ? 'red' : 'primary'),
              ]}>
              {isOverBudget
                ? formatCents(project.overBudgetCents, currency)
                : formatCents(project.remainingCents, currency)}
            </Text>

            <ProgressView
              value={project.progressValue}
              modifiers={[progressViewStyle('linear'), tint(progressTint)]}
            />
          </VStack>

          <LabeledContent label="项目预算">
            <Text modifiers={[monospacedDigit(), textSelection(true)]}>
              {formatCents(project.budgetCents, currency)}
            </Text>
          </LabeledContent>
          <LabeledContent label="项目净成本">
            <Text modifiers={[monospacedDigit(), textSelection(true)]}>
              {formatCents(project.costCents, currency)}
            </Text>
          </LabeledContent>
          <LabeledContent label="已用比例">
            <Text
              modifiers={[
                monospacedDigit(),
                foregroundStyle(
                  isOverBudget ? 'red' : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {project.usagePercent}%
            </Text>
          </LabeledContent>

          {isArchived ? (
            <VStack alignment="leading" spacing={8} modifiers={[padding({ vertical: 4 })]}>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                该项目已归档。历史记录与资金余额不受影响，仍可进入原支出登记退款；如需新增支出请先恢复项目。
              </Text>
              <Button
                label="恢复项目"
                systemImage="arrow.uturn.backward"
                onPress={() => void handleToggleArchive()}
              />
            </VStack>
          ) : null}
        </Section>

        <Section
          title="记录明细"
          footer={
            <VStack alignment="leading" modifiers={[padding({ bottom: 72 })]}>
              <Text>
                {viewMode === 'purchases'
                  ? '“购买与费用”将每笔购买合并为一行，直接展示实付、已退和物品净成本。'
                  : '“全部流水”按实际付款与到账日期分别列出原支出和每一笔退款，便于核对账单。'}
              </Text>
            </VStack>
          }>
          <Picker
            label="显示方式"
            selection={viewMode}
            onSelectionChange={val => {
              if (val === 'purchases' || val === 'timeline') {
                setViewMode(val);
              }
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('purchases')]}>
              购买与费用（{entriesLoaded ? expenses.length : project.expenseCount}）
            </Text>
            <Text modifiers={[tag('timeline')]}>
              全部流水（{entriesLoaded ? timeline.length : project.expenseCount}）
            </Text>
          </Picker>

          {!entriesLoaded ? (
            <HStack spacing={10} modifiers={[padding({ vertical: 8 })]}>
              <ProgressView />
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                正在加载记录…
              </Text>
            </HStack>
          ) : activeRecords.length === 0 ? (
            <VStack alignment="leading" spacing={8} modifiers={[padding({ vertical: 6 })]}>
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                {isArchived
                  ? '该项目下暂无记录。'
                  : '该项目还没有支出记录，点右下角“＋”直接给这个项目记一笔。'}
              </Text>
              {!isArchived ? (
                <Button
                  label="给当前项目记一笔"
                  systemImage="plus.circle"
                  onPress={handleAddExpense}
                />
              ) : null}
            </VStack>
          ) : (
            activeRecords.map(item => (
              <NavigationLink key={item.id} value={entryRoute(item.id)}>
                <EntryRow
                  entry={item}
                  currency={currency}
                  mode={viewMode === 'purchases' ? 'purchase' : 'timeline'}
                  todayStr={todayStr}
                  hideProjectName
                />
              </NavigationLink>
            ))
          )}
        </Section>
      </List>
        <FloatingAddButton
          label="记支出"
          accessibilityText="给当前项目记支出"
          isDisabled={!project}
          onPress={handleAddExpense}
        />
      </ZStack>
    );

  // Keep Toolbar (with navigationTitle & Toolbar.Content) as the stable outermost view
  // so SwiftUI commits the navigation bar title and action buttons on frame 0 of the push.
  return (
    <Toolbar
      modifiers={[
        navigationTitle(titleText),
        navigationBarTitleDisplayMode('inline'),
      ]}>
      <Alert
        title="项目已归档"
        isPresented={archivedAlertOpen}
        onIsPresentedChange={setArchivedAlertOpen}>
        <Alert.Trigger>
          <Alert
            title="操作未能完成"
            isPresented={actionError !== null}
            onIsPresentedChange={open => {
              if (!open) setActionError(null);
            }}>
            <Alert.Trigger>{body}</Alert.Trigger>
            <Alert.Actions>
              <Button label="知道了" role="cancel" onPress={() => setActionError(null)} />
            </Alert.Actions>
            <Alert.Message>
              <Text>{actionError ?? ''}</Text>
            </Alert.Message>
          </Alert>
        </Alert.Trigger>
        <Alert.Actions>
          <Button label="取消" role="cancel" onPress={() => setArchivedAlertOpen(false)} />
          <Button
            label="恢复项目"
            onPress={() => {
              setArchivedAlertOpen(false);
              void handleToggleArchive();
            }}
          />
        </Alert.Actions>
        <Alert.Message>
          <Text>已归档项目不能直接新增支出，是否先恢复该项目？</Text>
        </Alert.Message>
      </Alert>

      <Toolbar.Content>
        <ToolbarItem placement="topBarTrailing">
          <Menu
            label="项目操作"
            systemImage="ellipsis.circle"
            modifiers={[
              labelStyle('iconOnly'),
              accessibilityLabel('项目操作'),
              disabled(!project),
            ]}>
            <Button
              label="调整预算与名称"
              systemImage="slider.horizontal.3"
              onPress={() => {
                if (project) actions.openEditProject(project);
              }}
            />
            <Button
              label={isArchived ? '恢复项目' : '归档项目'}
              systemImage={isArchived ? 'arrow.uturn.backward' : 'archivebox'}
              onPress={() => void handleToggleArchive()}
            />
          </Menu>
        </ToolbarItem>
      </Toolbar.Content>
    </Toolbar>
  );
}
