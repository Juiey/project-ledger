import {
  Button,
  ContentUnavailableView,
  DisclosureGroup,
  Divider,
  HStack,
  Image,
  LabeledContent,
  List,
  NavigationLink,
  ProgressView,
  Section,
  Spacer,
  Text,
  Toolbar,
  ToolbarItem,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  buttonStyle,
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
  refreshable,
  textSelection,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { getTodayDateString } from '../../ledger/dates';
import { formatCents } from '../../ledger/money';
import {
  type EntryListItem,
  type LedgerOverview,
  type ProjectSummary,
} from '../../ledger/types';
import { EntryRow, FloatingAddMenu, ProjectProgressRow } from '../shared/LedgerRows.ios';
import {
  entryRoute,
  getErrorMessage,
  type LedgerUiActions,
  projectRoute,
  useIsLargeText,
  useStoreRevision,
} from '../shared/useLedgerData';

type OverviewScreenProps = {
  store: LedgerStore;
  actions: LedgerUiActions;
  onOpenSettings: () => void;
  onPreloadProjects?: (projects: ProjectSummary[]) => void;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
};

export function OverviewScreen({
  store,
  actions,
  onOpenSettings,
  onPreloadProjects,
  onPreloadEntries,
}: OverviewScreenProps) {
  const revision = useStoreRevision(store);
  const isLargeText = useIsLargeText();
  const [overview, setOverview] = useState<LedgerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [breakdownExpanded, setBreakdownExpanded] = useState(false);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const next = await store.getOverview();
      if (reqId !== reqIdRef.current) return;
      setOverview(next);
      if (next) {
        onPreloadProjects?.(next.topProjects);
        onPreloadEntries?.(next.recentEntries);
      }
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取账本总览失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [onPreloadEntries, onPreloadProjects, store]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const todayStr = getTodayDateString();

  const toolbarContent = (
    <Toolbar.Content>
      <ToolbarItem placement="topBarTrailing">
        <Button
          label="设置"
          systemImage="gearshape"
          onPress={onOpenSettings}
          modifiers={[labelStyle('iconOnly'), accessibilityLabel('打开设置')]}
        />
      </ToolbarItem>
    </Toolbar.Content>
  );

  if (loading && !overview && !error) {
    return (
      <Toolbar modifiers={[navigationTitle('总览'), navigationBarTitleDisplayMode('large')]}>
        <VStack alignment="center" spacing={12}>
          <ProgressView />
          <Text
            modifiers={[
              font({ textStyle: 'subheadline' }),
              foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
            ]}>
            正在加载账本…
          </Text>
        </VStack>
        {toolbarContent}
      </Toolbar>
    );
  }

  if (error || !overview) {
    return (
      <Toolbar modifiers={[navigationTitle('总览'), navigationBarTitleDisplayMode('large')]}>
        <ContentUnavailableView
          title="无法读取账本"
          systemImage="exclamationmark.triangle"
          description={error ?? '未找到账本数据，原数据未被清空，请稍后重试。'}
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
        {toolbarContent}
      </Toolbar>
    );
  }

  const currency = overview.ledger.currency;
  const isNegativeBalance = overview.balanceCents < 0;
  const isUnallocatedShortfall = overview.unallocatedCashCents < 0;

  return (
    <Toolbar modifiers={[navigationTitle('总览'), navigationBarTitleDisplayMode('large')]}>
      <ZStack alignment="bottomTrailing">
        <List modifiers={[listStyle('insetGrouped'), refreshable(load)]}>
          <Section>
            <VStack alignment="leading" spacing={14} modifiers={[padding({ vertical: 8 })]}>
              <VStack alignment="leading" spacing={6}>
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline' }),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  资金余额
                </Text>
                <Text
                  modifiers={[
                    font({ textStyle: 'largeTitle', weight: 'bold' }),
                    monospacedDigit(),
                    lineLimit(1),
                    minimumScaleFactor(0.65),
                    textSelection(true),
                    foregroundStyle(isNegativeBalance ? 'red' : 'primary'),
                    accessibilityLabel(
                      isNegativeBalance
                        ? `资金余额负 ${formatCents(Math.abs(overview.balanceCents), currency)}，存在资金缺口`
                        : `资金余额 ${formatCents(overview.balanceCents, currency)}`,
                    ),
                  ]}>
                  {formatCents(overview.balanceCents, currency)}
                </Text>

                {isNegativeBalance ? (
                  <HStack spacing={4}>
                    <Image
                      systemName="exclamationmark.triangle.fill"
                      modifiers={[font({ textStyle: 'caption' }), foregroundStyle('red')]}
                    />
                    <Text
                      modifiers={[
                        font({ textStyle: 'footnote', weight: 'medium' }),
                        monospacedDigit(),
                        foregroundStyle('red'),
                      ]}>
                      资金缺口 {formatCents(Math.abs(overview.balanceCents), currency)}
                    </Text>
                  </HStack>
                ) : isUnallocatedShortfall ? (
                  <HStack spacing={4}>
                    <Image
                      systemName="exclamationmark.circle.fill"
                      modifiers={[font({ textStyle: 'caption' }), foregroundStyle('orange')]}
                    />
                    <Text
                      modifiers={[
                        font({ textStyle: 'footnote' }),
                        monospacedDigit(),
                        foregroundStyle('orange'),
                      ]}>
                      待用项目预算超出当前余额 {formatCents(Math.abs(overview.unallocatedCashCents), currency)}
                    </Text>
                  </HStack>
                ) : null}
              </VStack>

              <Divider />

              {isLargeText ? (
                <VStack alignment="leading" spacing={8}>
                  <LabeledContent label="累计收入">
                    <Text
                      modifiers={[
                        font({ textStyle: 'headline' }),
                        monospacedDigit(),
                        foregroundStyle('green'),
                      ]}>
                      {formatCents(overview.totalIncomeCents, currency)}
                    </Text>
                  </LabeledContent>
                  <LabeledContent label="净支出">
                    <Text modifiers={[font({ textStyle: 'headline' }), monospacedDigit()]}>
                      {formatCents(overview.netExpenseCents, currency)}
                    </Text>
                  </LabeledContent>
                </VStack>
              ) : (
                <HStack spacing={16}>
                  <VStack alignment="leading" spacing={3}>
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption' }),
                        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                      ]}>
                      累计收入
                    </Text>
                    <Text
                      modifiers={[
                        font({ textStyle: 'headline' }),
                        monospacedDigit(),
                        foregroundStyle('green'),
                      ]}>
                      {formatCents(overview.totalIncomeCents, currency)}
                    </Text>
                  </VStack>
                  <Spacer />
                  <VStack alignment="trailing" spacing={3}>
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption' }),
                        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                      ]}>
                      净支出
                    </Text>
                    <Text modifiers={[font({ textStyle: 'headline' }), monospacedDigit()]}>
                      {formatCents(overview.netExpenseCents, currency)}
                    </Text>
                  </VStack>
                </HStack>
              )}
            </VStack>

            <DisclosureGroup
              label="资金构成"
              isExpanded={breakdownExpanded}
              onIsExpandedChange={setBreakdownExpanded}>
              <LabeledContent label={`初始资金（${overview.ledger.openedOn}）`}>
                <Text modifiers={[monospacedDigit(), textSelection(true)]}>
                  {formatCents(overview.ledger.openingCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="已到账收入">
                <Text
                  modifiers={[monospacedDigit(), foregroundStyle('green'), textSelection(true)]}>
                  +{formatCents(overview.totalIncomeCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="累计实际支出">
                <Text modifiers={[monospacedDigit(), textSelection(true)]}>
                  −{formatCents(overview.totalExpenseCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="已到账退款">
                <Text
                  modifiers={[monospacedDigit(), foregroundStyle('green'), textSelection(true)]}>
                  +{formatCents(overview.totalRefundCents, currency)}
                </Text>
              </LabeledContent>
              <Divider />
              <LabeledContent label="项目净成本合计">
                <Text
                  modifiers={[
                    monospacedDigit(),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  {formatCents(overview.allProjectsNetCostCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="非项目净支出">
                <Text
                  modifiers={[
                    monospacedDigit(),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  {formatCents(overview.nonProjectNetExpenseCents, currency)}
                </Text>
              </LabeledContent>
              <Divider />
              <LabeledContent label="进行中项目待用预算">
                <Text
                  modifiers={[
                    monospacedDigit(),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  {formatCents(overview.activeProjectsRemainingCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="非项目可用资金">
                <Text
                  modifiers={[
                    monospacedDigit(),
                    foregroundStyle(
                      isUnallocatedShortfall
                        ? 'red'
                        : { type: 'hierarchical', style: 'secondary' },
                    ),
                  ]}>
                  {formatCents(overview.unallocatedCashCents, currency)}
                </Text>
              </LabeledContent>
            </DisclosureGroup>
          </Section>

          <Section
            header={
              <HStack>
                <Text>进行中的项目</Text>
                <Spacer />
                {overview.activeProjectsCount > 0 || overview.archivedProjectsCount > 0 ? (
                  <Button
                    label="全部"
                    onPress={() => actions.switchTab('projects')}
                    modifiers={[font({ textStyle: 'subheadline' })]}
                  />
                ) : null}
              </HStack>
            }
            footer={
              overview.activeProjectsCount > 3 ? (
                <Text>优先展示超预算和最近有变动的 3 个项目，点“全部”查看其余项目。</Text>
              ) : undefined
            }>
            {overview.topProjects.length === 0 ? (
              <VStack alignment="leading" spacing={8} modifiers={[padding({ vertical: 6 })]}>
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline' }),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  还没有进行中的项目。你可以新建一个项目设置预算，也可以直接记收入或非项目支出。
                </Text>
                <Button
                  label="新建项目"
                  systemImage="folder.badge.plus"
                  onPress={actions.openCreateProject}
                />
              </VStack>
            ) : (
              overview.topProjects.map(project => (
                <NavigationLink key={project.id} value={projectRoute(project.id)}>
                  <ProjectProgressRow project={project} currency={currency} />
                </NavigationLink>
              ))
            )}
          </Section>

          <Section
            header={
              <HStack>
                <Text>最近流水</Text>
                <Spacer />
                {overview.entryCount > 0 ? (
                  <Button
                    label="全部"
                    onPress={() => actions.switchTab('entries')}
                    modifiers={[font({ textStyle: 'subheadline' })]}
                  />
                ) : null}
              </HStack>
            }
            footer={
              <VStack modifiers={[padding({ bottom: 72 })]}>
                <Text>{' '}</Text>
              </VStack>
            }>
            {overview.recentEntries.length === 0 ? (
              <VStack alignment="leading" spacing={8} modifiers={[padding({ vertical: 6 })]}>
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline' }),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  还没有收支记录，点右下角“＋”记下第一笔吧。
                </Text>
                <Button
                  label="记一笔"
                  systemImage="plus.circle"
                  onPress={() => actions.openCreateEntry()}
                />
              </VStack>
            ) : (
              overview.recentEntries.map(entry => (
                <NavigationLink key={entry.id} value={entryRoute(entry.id)}>
                  <EntryRow entry={entry} currency={currency} todayStr={todayStr} />
                </NavigationLink>
              ))
            )}
          </Section>
        </List>
        <FloatingAddMenu
          label="记一笔"
          accessibilityText="快速记收入或支出"
          onPressIncome={() => actions.openCreateEntry({ initialKind: 'income' })}
          onPressExpense={() => actions.openCreateEntry({ initialKind: 'expense' })}
        />
      </ZStack>
      {toolbarContent}
    </Toolbar>
  );
}
