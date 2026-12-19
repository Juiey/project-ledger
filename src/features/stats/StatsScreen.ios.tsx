import {
  Button,
  Chart,
  ContentUnavailableView,
  DisclosureGroup,
  Group,
  HStack,
  Image,
  LabeledContent,
  List,
  NavigationLink,
  Picker,
  ProgressView,
  Section,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  buttonStyle,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listStyle,
  minimumScaleFactor,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  pickerStyle,
  refreshable,
  tag,
  textSelection,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import {
  type DatePreset,
  formatDurationMinutes,
  getTodayDateString,
} from '../../ledger/dates';
import { formatCents } from '../../ledger/money';
import {
  buildExpenseChartSlices,
  buildScopeComparisonSlices,
  formatSliceSharePercent,
} from '../../ledger/rules';
import {
  type EntryListItem,
  type ExpenseAnalytics,
  type ExpenseChartSlice,
  type ProjectSummary,
  type RevenueAnalytics,
  type RevenueChannelSummary,
  type RevenueRoomSummary,
} from '../../ledger/types';
import { EntryRow } from '../shared/LedgerRows.ios';
import {
  entryRoute,
  getErrorMessage,
  type LedgerUiActions,
  projectRoute,
  useIsLargeText,
  useStoreRevision,
} from '../shared/useLedgerData';
import {
  NON_PROJECT_SCOPE_COLOR,
  PROJECT_SCOPE_COLOR,
  resolveSliceColor,
} from './chartColors.ios';

type StatsScreenProps = {
  store: LedgerStore;
  actions: LedgerUiActions;
  initialPeriod?: DatePreset;
  isActive?: boolean;
  onPreloadProjects?: (projects: ProjectSummary[]) => void;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
};

type DonutViewMode = 'scope' | 'projects';
type StatsMode = 'revenue' | 'expense';

function periodDisplayName(period: DatePreset): string {
  switch (period) {
    case 'today':
      return '今日';
    case 'thisWeek':
      return '本周';
    case 'thisMonth':
      return '本月';
    case 'lastMonth':
      return '上月';
    case 'last30Days':
      return '近 30 天';
    case 'all':
      return '全部';
  }
}

function periodNetExpenseHeading(period: DatePreset): string {
  return period === 'all' ? '累计净支出' : `${periodDisplayName(period)}净支出`;
}

function periodRevenueHeading(period: DatePreset): string {
  return period === 'all' ? '累计总营收' : `${periodDisplayName(period)}总营收`;
}

function SliceBreakdownRow({
  slice,
  currency,
  isLargeText,
}: {
  slice: ExpenseChartSlice;
  currency: ExpenseAnalytics['currency'];
  isLargeText: boolean;
}) {
  const shareText = formatSliceSharePercent(slice.sharePercent, slice.netExpenseCents);
  const amountText = formatCents(slice.netExpenseCents, currency);
  const subtitle = `${slice.expenseCount} 笔 · 占总支出 ${shareText}`;
  const dotColor = resolveSliceColor(slice.colorToken);

  const voiceOver = [
    slice.name,
    slice.isArchived ? '已归档' : '',
    amountText,
    subtitle,
  ]
    .filter(Boolean)
    .join('，');

  if (isLargeText) {
    return (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[
          padding({ vertical: 4 }),
          accessibilityElement('ignore'),
          accessibilityLabel(voiceOver),
        ]}>
        <HStack spacing={8} alignment="center">
          <Image
            systemName="circle.fill"
            modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
          />
          <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(2)]}>
            {slice.isArchived ? `${slice.name}（已归档）` : slice.name}
          </Text>
        </HStack>
        <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
          {amountText}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
    );
  }

  return (
    <HStack
      spacing={10}
      alignment="center"
      modifiers={[
        padding({ vertical: 3 }),
        accessibilityElement('ignore'),
        accessibilityLabel(voiceOver),
      ]}>
      <Image
        systemName="circle.fill"
        modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
      />
      <VStack alignment="leading" spacing={2}>
        <HStack spacing={6}>
          <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(2)]}>
            {slice.name}
          </Text>
          {slice.isArchived ? (
            <Text
              modifiers={[
                font({ textStyle: 'caption', weight: 'medium' }),
                foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
              ]}>
              已归档
            </Text>
          ) : null}
        </HStack>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
      <Spacer />
      <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
        {amountText}
      </Text>
    </HStack>
  );
}

function ScopeSummaryLabel({
  title,
  subtitle,
  amountText,
  dotColor,
  isLargeText,
}: {
  title: string;
  subtitle: string;
  amountText: string;
  dotColor: ReturnType<typeof resolveSliceColor>;
  isLargeText: boolean;
}) {
  if (isLargeText) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ vertical: 3 })]}>
        <HStack spacing={8} alignment="center">
          <Image
            systemName="circle.fill"
            modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
          />
          <Text modifiers={[font({ textStyle: 'body', weight: 'medium' })]}>{title}</Text>
        </HStack>
        <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
          {amountText}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
    );
  }

  return (
    <HStack spacing={10} alignment="center" modifiers={[padding({ vertical: 3 })]}>
      <Image
        systemName="circle.fill"
        modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
      />
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ textStyle: 'body', weight: 'medium' })]}>{title}</Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
      <Spacer />
      <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
        {amountText}
      </Text>
    </HStack>
  );
}

function RevenueChannelRow({
  channel,
  currency,
  isLargeText,
  tappable,
}: {
  channel: RevenueChannelSummary;
  currency: RevenueAnalytics['currency'];
  isLargeText: boolean;
  tappable: boolean;
}) {
  const dotColor = resolveSliceColor(channel.colorToken);
  const amountText = formatCents(channel.incomeCents, currency);
  const shareText = formatSliceSharePercent(channel.sharePercent, channel.incomeCents);
  const subtitle = `${channel.entryCount} 笔 · 占 ${shareText}`;
  const voiceOver = `${channel.label}，${amountText}，${subtitle}`;

  if (isLargeText) {
    return (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[
          padding({ vertical: 4 }),
          accessibilityElement('ignore'),
          accessibilityLabel(voiceOver),
        ]}>
        <HStack spacing={8} alignment="center">
          <Image
            systemName="circle.fill"
            modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
          />
          <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(2)]}>
            {channel.label}
          </Text>
          {tappable ? (
            <>
              <Spacer />
              <Image
                systemName="chevron.right"
                modifiers={[
                  font({ textStyle: 'caption', weight: 'semibold' }),
                  foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
                ]}
              />
            </>
          ) : null}
        </HStack>
        <Text
          modifiers={[
            font({ textStyle: 'body', weight: 'semibold' }),
            monospacedDigit(),
            foregroundStyle(
              channel.incomeCents > 0
                ? 'primary'
                : { type: 'hierarchical', style: 'secondary' },
            ),
          ]}>
          {amountText}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
    );
  }

  return (
    <HStack
      spacing={10}
      alignment="center"
      modifiers={[
        padding({ vertical: 3 }),
        accessibilityElement('ignore'),
        accessibilityLabel(voiceOver),
      ]}>
      <Image
        systemName="circle.fill"
        modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(dotColor)]}
      />
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(1)]}>
          {channel.label}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
      <Spacer />
      <Text
        modifiers={[
          font({ textStyle: 'body', weight: 'semibold' }),
          monospacedDigit(),
          foregroundStyle(
            channel.incomeCents > 0
              ? 'primary'
              : { type: 'hierarchical', style: 'secondary' },
          ),
        ]}>
        {amountText}
      </Text>
      {tappable ? (
        <Image
          systemName="chevron.right"
          modifiers={[
            font({ textStyle: 'caption', weight: 'semibold' }),
            foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
          ]}
        />
      ) : null}
    </HStack>
  );
}

function RevenueRoomRow({
  room,
  currency,
  isLargeText,
}: {
  room: RevenueRoomSummary;
  currency: RevenueAnalytics['currency'];
  isLargeText: boolean;
}) {
  const amountText = formatCents(room.incomeCents, currency);
  const subtitleParts: string[] = [];
  if (room.sessionCount > 0) {
    subtitleParts.push(`${room.sessionCount} 台次`);
  }
  if (room.totalDurationMinutes > 0) {
    subtitleParts.push(formatDurationMinutes(room.totalDurationMinutes));
  }
  if (room.sessionCount === 0 || room.entryCount !== room.sessionCount) {
    subtitleParts.push(`${room.entryCount} 笔`);
  }
  const subtitle = subtitleParts.join(' · ');
  const voiceOver = `${room.label}，${amountText}，${subtitle}`;

  if (isLargeText) {
    return (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[
          padding({ vertical: 4 }),
          accessibilityElement('ignore'),
          accessibilityLabel(voiceOver),
        ]}>
        <HStack spacing={8} alignment="center">
          <Image
            systemName={room.roomName !== null ? 'door.left.hand.closed' : 'tray'}
            modifiers={[
              font({ textStyle: 'subheadline' }),
              foregroundStyle(room.roomName !== null ? 'blue' : 'green'),
            ]}
          />
          <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(2)]}>
            {room.label}
          </Text>
          <Spacer />
          <Image
            systemName="chevron.right"
            modifiers={[
              font({ textStyle: 'caption', weight: 'semibold' }),
              foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
            ]}
          />
        </HStack>
        <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
          {amountText}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
    );
  }

  return (
    <HStack
      spacing={10}
      alignment="center"
      modifiers={[
        padding({ vertical: 3 }),
        accessibilityElement('ignore'),
        accessibilityLabel(voiceOver),
      ]}>
      <Image
        systemName={room.roomName !== null ? 'door.left.hand.closed' : 'tray'}
        modifiers={[
          font({ textStyle: 'subheadline' }),
          foregroundStyle(room.roomName !== null ? 'blue' : 'green'),
        ]}
      />
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(1)]}>
          {room.label}
        </Text>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {subtitle}
        </Text>
      </VStack>
      <Spacer />
      <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit()]}>
        {amountText}
      </Text>
      <Image
        systemName="chevron.right"
        modifiers={[
          font({ textStyle: 'caption', weight: 'semibold' }),
          foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
        ]}
      />
    </HStack>
  );
}

export function StatsScreen({
  store,
  actions,
  initialPeriod = 'thisWeek',
  isActive = true,
  onPreloadProjects,
  onPreloadEntries,
}: StatsScreenProps) {
  const revision = useStoreRevision(store);
  const isLargeText = useIsLargeText();
  const [statsMode, setStatsMode] = useState<StatsMode>('revenue');
  const [period, setPeriod] = useState<DatePreset>(initialPeriod);
  const [donutMode, setDonutMode] = useState<DonutViewMode>('scope');
  const [projectsExpanded, setProjectsExpanded] = useState(false);
  const [nonProjectExpanded, setNonProjectExpanded] = useState(false);
  const [analytics, setAnalytics] = useState<ExpenseAnalytics | null>(null);
  const [revenueAnalytics, setRevenueAnalytics] = useState<RevenueAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const [nextExpense, nextRevenue, allProjects] = await Promise.all([
        store.getExpenseAnalytics(period),
        store.getRevenueAnalytics(period),
        store.listProjects('all'),
      ]);
      if (reqId !== reqIdRef.current) return;
      setAnalytics(nextExpense);
      setRevenueAnalytics(nextRevenue);
      if (allProjects.length > 0) {
        onPreloadProjects?.(allProjects.slice(0, 20));
      }
      if (nextExpense && nextExpense.topNonProjectExpenses.length > 0) {
        onPreloadEntries?.(nextExpense.topNonProjectExpenses);
      }
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取统计数据失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [onPreloadEntries, onPreloadProjects, period, store]);

  useEffect(() => {
    if (!isActive) return;
    void load();
  }, [isActive, load, revision]);

  const scopeSlices = useMemo(
    () =>
      analytics
        ? buildScopeComparisonSlices({
            projectsNetExpenseCents: analytics.projectsNetExpenseCents,
            projectsExpenseCount: analytics.projectsExpenseCount,
            nonProjectNetExpenseCents: analytics.nonProjectNetExpenseCents,
            nonProjectExpenseCount: analytics.nonProjectExpenseCount,
          })
        : [],
    [analytics],
  );

  const detailedSlices = useMemo(
    () => (analytics ? buildExpenseChartSlices(analytics.slices) : []),
    [analytics],
  );

  const projectOnlySlices = useMemo<ExpenseChartSlice[]>(() => {
    if (!analytics) return [];
    const colorByProjectId = new Map<string, ExpenseChartSlice['colorToken']>();
    for (const s of detailedSlices) {
      if (s.projectId) {
        colorByProjectId.set(s.projectId, s.colorToken);
      }
    }
    return analytics.slices
      .filter(s => s.projectId !== null && s.netExpenseCents > 0)
      .map(s => ({
        key: s.projectId ?? '__unknown__',
        projectId: s.projectId,
        isOther: false,
        otherCount: 0,
        name: s.name,
        isArchived: s.isArchived,
        netExpenseCents: s.netExpenseCents,
        expenseCount: s.expenseCount,
        sharePercent: s.sharePercent,
        colorToken: (s.projectId ? colorByProjectId.get(s.projectId) : undefined) ?? 'gray',
      }));
  }, [analytics, detailedSlices]);

  const activeDonutSlices = donutMode === 'scope' ? scopeSlices : detailedSlices;

  const pieData = useMemo(
    () =>
      activeDonutSlices.map(slice => ({
        x: slice.name,
        y: slice.netExpenseCents / 100,
        color: resolveSliceColor(slice.colorToken),
      })),
    [activeDonutSlices],
  );

  const currency = analytics?.currency ?? revenueAnalytics?.currency ?? 'CNY';
  const todayStr = getTodayDateString();

  const revenuePositiveChannels = useMemo(
    () => (revenueAnalytics ? revenueAnalytics.channels.filter(c => c.incomeCents > 0) : []),
    [revenueAnalytics],
  );

  const revenuePieData = useMemo(
    () =>
      revenuePositiveChannels.map(channel => ({
        x: channel.label,
        y: channel.incomeCents / 100,
        color: resolveSliceColor(channel.colorToken),
      })),
    [revenuePositiveChannels],
  );

  const revenueDonutVoiceOver = useMemo(() => {
    if (!revenueAnalytics || revenueAnalytics.totalIncomeCents <= 0) return '';
    const heading = periodRevenueHeading(revenueAnalytics.period);
    const total = formatCents(revenueAnalytics.totalIncomeCents, revenueAnalytics.currency);
    const details = revenuePositiveChannels
      .slice(0, 5)
      .map(
        c =>
          `${c.label} ${formatCents(c.incomeCents, revenueAnalytics.currency)}，占 ${formatSliceSharePercent(c.sharePercent, c.incomeCents)}`,
      )
      .join('；');
    return `${heading} ${total}，共 ${revenueAnalytics.sessionCount} 台次，${revenueAnalytics.incomeCount} 笔收入。渠道构成：${details}`;
  }, [revenueAnalytics, revenuePositiveChannels]);

  const projectScopeSlice = scopeSlices.find(s => s.key === '__scope_projects__') ?? null;
  const nonProjectScopeSlice = scopeSlices.find(s => s.key === '__scope_non_project__') ?? null;

  const projectShareText = projectScopeSlice
    ? formatSliceSharePercent(projectScopeSlice.sharePercent, projectScopeSlice.netExpenseCents)
    : '0%';
  const nonProjectShareText = nonProjectScopeSlice
    ? formatSliceSharePercent(
        nonProjectScopeSlice.sharePercent,
        nonProjectScopeSlice.netExpenseCents,
      )
    : '0%';

  const donutVoiceOver = useMemo(() => {
    if (!analytics || activeDonutSlices.length === 0) return '';
    const heading = periodNetExpenseHeading(analytics.period);
    const total = formatCents(analytics.netExpenseCents, analytics.currency);
    const details = activeDonutSlices
      .slice(0, 4)
      .map(
        s =>
          `${s.name} ${formatCents(s.netExpenseCents, analytics.currency)}，占 ${formatSliceSharePercent(s.sharePercent, s.netExpenseCents)}`,
      )
      .join('；');
    return `${heading} ${total}，共 ${analytics.expenseCount} 笔支出。构成：${details}`;
  }, [activeDonutSlices, analytics]);

  const hasProjectDetail = projectOnlySlices.length > 0 || (analytics?.projectsExpenseCount ?? 0) > 0;
  const hasNonProjectDetail =
    (analytics?.topNonProjectExpenses.length ?? 0) > 0 ||
    (analytics?.nonProjectExpenseCount ?? 0) > 0;

  const body =
    loading && !analytics && !revenueAnalytics && !error ? (
      <VStack alignment="center" spacing={12}>
        <ProgressView />
        <Text
          modifiers={[
            font({ textStyle: 'subheadline' }),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          正在统计账目…
        </Text>
      </VStack>
    ) : error || !analytics || !revenueAnalytics ? (
      <ContentUnavailableView
        title="无法读取统计"
        systemImage="exclamationmark.triangle"
        description={error ?? '未找到账本数据，请稍后重试。'}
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
      <List modifiers={[listStyle('insetGrouped'), refreshable(load)]}>
        <Section>
          <Picker
            label="统计维度"
            selection={statsMode}
            onSelectionChange={val => {
              if (val === 'revenue' || val === 'expense') {
                setStatsMode(val);
              }
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('revenue')]}>营收</Text>
            <Text modifiers={[tag('expense')]}>支出</Text>
          </Picker>

          <Picker
            label="统计周期"
            selection={period}
            onSelectionChange={val => {
              if (
                val === 'today' ||
                val === 'thisWeek' ||
                val === 'thisMonth' ||
                val === 'lastMonth' ||
                val === 'last30Days' ||
                val === 'all'
              ) {
                setPeriod(val);
              }
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('today')]}>今日</Text>
            <Text modifiers={[tag('thisWeek')]}>本周</Text>
            <Text modifiers={[tag('thisMonth')]}>本月</Text>
            <Text modifiers={[tag('lastMonth')]}>上月</Text>
            <Text modifiers={[tag('last30Days')]}>近30天</Text>
            <Text modifiers={[tag('all')]}>全部</Text>
          </Picker>
        </Section>

        {statsMode === 'revenue' ? (
          <>
            <Section>
              {revenueAnalytics.totalIncomeCents <= 0 || revenuePieData.length === 0 ? (
                <VStack
                  alignment="center"
                  spacing={10}
                  modifiers={[frame({ maxWidth: Infinity }), padding({ vertical: 24 })]}>
                  <Image
                    systemName="chart.pie"
                    modifiers={[
                      font({ textStyle: 'largeTitle' }),
                      foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
                    ]}
                  />
                  <Text modifiers={[font({ textStyle: 'headline' })]}>
                    {`${periodDisplayName(revenueAnalytics.period)}暂无营收`}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: 'footnote' }),
                      foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                    ]}>
                    可以切换上方时间范围，或先去记一笔收入。
                  </Text>
                </VStack>
              ) : (
                <VStack
                  alignment="center"
                  spacing={14}
                  modifiers={[
                    frame({ maxWidth: Infinity }),
                    padding({ vertical: 12 }),
                    accessibilityElement('ignore'),
                    accessibilityLabel(revenueDonutVoiceOver),
                  ]}>
                  {isLargeText ? (
                    <VStack alignment="center" spacing={4}>
                      <Text
                        modifiers={[
                          font({ textStyle: 'subheadline' }),
                          foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                        ]}>
                        {periodRevenueHeading(revenueAnalytics.period)}
                      </Text>
                      <Text
                        modifiers={[
                          font({ textStyle: 'title', weight: 'bold' }),
                          monospacedDigit(),
                          foregroundStyle('green'),
                          textSelection(true),
                        ]}>
                        {formatCents(revenueAnalytics.totalIncomeCents, currency)}
                      </Text>
                      <Text
                        modifiers={[
                          font({ textStyle: 'footnote' }),
                          monospacedDigit(),
                          foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                        ]}>
                        {`${revenueAnalytics.sessionCount} 台次 · ${revenueAnalytics.incomeCount} 笔`}
                      </Text>
                    </VStack>
                  ) : null}

                  <ZStack alignment="center">
                    <Chart
                      type="pie"
                      data={revenuePieData}
                      showGrid={false}
                      showLegend={false}
                      animate
                      pieStyle={{
                        innerRadius: 0.64,
                        angularInset: revenuePositiveChannels.length > 1 ? 2 : 0,
                        cornerRadius: 4,
                        opacity: 1,
                      }}
                      modifiers={[frame({ width: 212, height: 212 })]}
                    />
                    {!isLargeText ? (
                      <VStack
                        alignment="center"
                        spacing={2}
                        modifiers={[frame({ maxWidth: 118 })]}>
                        <Text
                          modifiers={[
                            font({ textStyle: 'caption' }),
                            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                            lineLimit(1),
                          ]}>
                          {periodRevenueHeading(revenueAnalytics.period)}
                        </Text>
                        <Text
                          modifiers={[
                            font({ textStyle: 'title3', weight: 'bold' }),
                            monospacedDigit(),
                            lineLimit(1),
                            minimumScaleFactor(0.55),
                            foregroundStyle('green'),
                            textSelection(true),
                          ]}>
                          {formatCents(revenueAnalytics.totalIncomeCents, currency)}
                        </Text>
                        <Text
                          modifiers={[
                            font({ textStyle: 'caption2' }),
                            monospacedDigit(),
                            foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
                            lineLimit(1),
                          ]}>
                          {`${revenueAnalytics.sessionCount} 台次 · ${revenueAnalytics.incomeCount} 笔`}
                        </Text>
                      </VStack>
                    ) : null}
                  </ZStack>
                </VStack>
              )}

              <LabeledContent label="总台次">
                <Text modifiers={[monospacedDigit()]}>
                  {`${revenueAnalytics.sessionCount} 台次`}
                </Text>
              </LabeledContent>
              <LabeledContent label="收入笔数">
                <Text modifiers={[monospacedDigit()]}>
                  {`${revenueAnalytics.incomeCount} 笔`}
                </Text>
              </LabeledContent>
              {revenueAnalytics.totalDurationMinutes > 0 ? (
                <LabeledContent label="累计包间时长">
                  <Text modifiers={[monospacedDigit()]}>
                    {formatDurationMinutes(revenueAnalytics.totalDurationMinutes)}
                  </Text>
                </LabeledContent>
              ) : null}
            </Section>

            <Section
              title="收款渠道汇总"
              footer={
                <Text>
                  点击有流水的渠道可跳转到“流水”查看明细。抖音团购、美团统一按商家实际到手金额统计。
                </Text>
              }>
              {revenueAnalytics.channels.map(channel => {
                const tappable = channel.entryCount > 0 && channel.channel !== null;
                const row = (
                  <RevenueChannelRow
                    channel={channel}
                    currency={currency}
                    isLargeText={isLargeText}
                    tappable={tappable}
                  />
                );
                if (!tappable || channel.channel === null) {
                  return <Group key={channel.channel ?? '__legacy__'}>{row}</Group>;
                }
                const targetChannel = channel.channel;
                return (
                  <Button
                    key={targetChannel}
                    onPress={() =>
                      actions.openEntriesWithFilter({
                        kind: 'income',
                        datePreset: period,
                        paymentChannel: targetChannel,
                      })
                    }
                    modifiers={[foregroundStyle('primary')]}>
                    {row}
                  </Button>
                );
              })}
            </Section>

            {revenueAnalytics.rooms.length > 0 ? (
              <Section
                title="包间营收汇总"
                footer={<Text>点击包间可跳转到“流水”查看该包间的收入明细。</Text>}>
                {revenueAnalytics.rooms.map(room => (
                  <Button
                    key={room.roomName ?? '__non_room__'}
                    onPress={() =>
                      actions.openEntriesWithFilter({
                        kind: 'income',
                        datePreset: period,
                        roomName: room.roomName,
                      })
                    }
                    modifiers={[foregroundStyle('primary')]}>
                    <RevenueRoomRow
                      room={room}
                      currency={currency}
                      isLargeText={isLargeText}
                    />
                  </Button>
                ))}
              </Section>
            ) : null}
          </>
        ) : (
          <>

        <Section
          footer={
            analytics.crossPeriodRefundOffsetCents > 0 ? (
              <Text>
                {`${periodDisplayName(analytics.period)}另有跨期退款抵减 ${formatCents(analytics.crossPeriodRefundOffsetCents, currency)}，圆环图仅按正净支出计算占比。点开项目或非项目花销可查看明细。`}
              </Text>
            ) : scopeSlices.length > 0 ? (
              <Text>点开“项目花销”或“非项目花销”可展开各项目占比与支出明细。</Text>
            ) : undefined
          }>
          {activeDonutSlices.length > 0 ? (
            <Picker
              label="汇总视角"
              selection={donutMode}
              onSelectionChange={val => {
                if (val === 'scope' || val === 'projects') {
                  setDonutMode(val);
                  if (val === 'projects' && projectOnlySlices.length > 0) {
                    setProjectsExpanded(true);
                  }
                }
              }}
              modifiers={[pickerStyle('segmented')]}>
              <Text modifiers={[tag('scope')]}>项目 vs 非项目</Text>
              <Text modifiers={[tag('projects')]}>按各项目细分</Text>
            </Picker>
          ) : null}

          {activeDonutSlices.length === 0 ? (
            <VStack
              alignment="center"
              spacing={10}
              modifiers={[frame({ maxWidth: Infinity }), padding({ vertical: 24 })]}>
              <Image
                systemName="chart.pie"
                modifiers={[
                  font({ textStyle: 'largeTitle' }),
                  foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
                ]}
              />
              <Text modifiers={[font({ textStyle: 'headline' })]}>
                {`${periodDisplayName(analytics.period)}暂无支出`}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                {analytics.refundCents > 0
                  ? `${periodDisplayName(analytics.period)}收到退款 ${formatCents(analytics.refundCents, currency)}，无新增净支出。`
                  : '可以切换上方时间范围，或先去记一笔开销。'}
              </Text>
            </VStack>
          ) : (
            <VStack
              alignment="center"
              spacing={14}
              modifiers={[
                frame({ maxWidth: Infinity }),
                padding({ vertical: 12 }),
                accessibilityElement('ignore'),
                accessibilityLabel(donutVoiceOver),
              ]}>
              {isLargeText ? (
                <VStack alignment="center" spacing={4}>
                  <Text
                    modifiers={[
                      font({ textStyle: 'subheadline' }),
                      foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                    ]}>
                    {periodNetExpenseHeading(analytics.period)}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: 'title', weight: 'bold' }),
                      monospacedDigit(),
                      textSelection(true),
                    ]}>
                    {formatCents(analytics.netExpenseCents, currency)}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: 'footnote' }),
                      monospacedDigit(),
                      foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                    ]}>
                    {`${analytics.expenseCount} 笔支出`}
                  </Text>
                </VStack>
              ) : null}

              <ZStack alignment="center">
                <Chart
                  type="pie"
                  data={pieData}
                  showGrid={false}
                  showLegend={false}
                  animate
                  pieStyle={{
                    innerRadius: 0.64,
                    angularInset: activeDonutSlices.length > 1 ? 2 : 0,
                    cornerRadius: 4,
                    opacity: 1,
                  }}
                  modifiers={[frame({ width: 212, height: 212 })]}
                />
                {!isLargeText ? (
                  <VStack
                    alignment="center"
                    spacing={2}
                    modifiers={[frame({ maxWidth: 118 })]}>
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption' }),
                        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                        lineLimit(1),
                      ]}>
                      {periodNetExpenseHeading(analytics.period)}
                    </Text>
                    <Text
                      modifiers={[
                        font({ textStyle: 'title3', weight: 'bold' }),
                        monospacedDigit(),
                        lineLimit(1),
                        minimumScaleFactor(0.55),
                        textSelection(true),
                      ]}>
                      {formatCents(analytics.netExpenseCents, currency)}
                    </Text>
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption2' }),
                        monospacedDigit(),
                        foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
                        lineLimit(1),
                      ]}>
                      {`${analytics.expenseCount} 笔支出`}
                    </Text>
                  </VStack>
                ) : null}
              </ZStack>
            </VStack>
          )}

          {scopeSlices.length > 0 ? (
            <>
              {hasProjectDetail ? (
                <DisclosureGroup
                  isExpanded={projectsExpanded}
                  onIsExpandedChange={setProjectsExpanded}>
                  <DisclosureGroup.Label>
                    <ScopeSummaryLabel
                      title="项目花销"
                      subtitle={`${analytics.projectsExpenseCount} 笔 · 占 ${projectShareText}`}
                      amountText={formatCents(
                        Math.max(0, analytics.projectsNetExpenseCents),
                        currency,
                      )}
                      dotColor={PROJECT_SCOPE_COLOR}
                      isLargeText={isLargeText}
                    />
                  </DisclosureGroup.Label>

                  {projectOnlySlices.map(slice =>
                    slice.projectId !== null ? (
                      <NavigationLink key={slice.key} value={projectRoute(slice.projectId)}>
                        <SliceBreakdownRow
                          slice={slice}
                          currency={currency}
                          isLargeText={isLargeText}
                        />
                      </NavigationLink>
                    ) : (
                      <SliceBreakdownRow
                        key={slice.key}
                        slice={slice}
                        currency={currency}
                        isLargeText={isLargeText}
                      />
                    ),
                  )}

                  <Button
                    label="在流水中查看全部项目支出"
                    systemImage="folder"
                    onPress={() =>
                      actions.openEntriesWithFilter({
                        scope: 'project',
                        kind: 'expense',
                        datePreset: period,
                      })
                    }
                  />
                </DisclosureGroup>
              ) : (
                <ScopeSummaryLabel
                  title="项目花销"
                  subtitle="0 笔 · 占 0%"
                  amountText={formatCents(0, currency)}
                  dotColor={PROJECT_SCOPE_COLOR}
                  isLargeText={isLargeText}
                />
              )}

              {hasNonProjectDetail ? (
                <DisclosureGroup
                  isExpanded={nonProjectExpanded}
                  onIsExpandedChange={setNonProjectExpanded}>
                  <DisclosureGroup.Label>
                    <ScopeSummaryLabel
                      title="非项目花销"
                      subtitle={`${analytics.nonProjectExpenseCount} 笔 · 占 ${nonProjectShareText}`}
                      amountText={formatCents(
                        Math.max(0, analytics.nonProjectNetExpenseCents),
                        currency,
                      )}
                      dotColor={NON_PROJECT_SCOPE_COLOR}
                      isLargeText={isLargeText}
                    />
                  </DisclosureGroup.Label>

                  {analytics.topNonProjectExpenses.map(item => (
                    <NavigationLink key={item.id} value={entryRoute(item.id)}>
                      <EntryRow
                        entry={item}
                        currency={currency}
                        mode="purchase"
                        todayStr={todayStr}
                        hideProjectName
                      />
                    </NavigationLink>
                  ))}

                  <Button
                    label={
                      analytics.nonProjectExpenseCount > analytics.topNonProjectExpenses.length
                        ? `查看全部 ${analytics.nonProjectExpenseCount} 笔非项目支出`
                        : '在流水中查看非项目支出'
                    }
                    systemImage="list.bullet"
                    onPress={() =>
                      actions.openEntriesWithFilter({
                        scope: 'nonProject',
                        kind: 'expense',
                        datePreset: period,
                      })
                    }
                  />
                </DisclosureGroup>
              ) : (
                <ScopeSummaryLabel
                  title="非项目花销"
                  subtitle="0 笔 · 占 0%"
                  amountText={formatCents(0, currency)}
                  dotColor={NON_PROJECT_SCOPE_COLOR}
                  isLargeText={isLargeText}
                />
              )}
            </>
          ) : null}

          {analytics.refundCents > 0 ? (
            <>
              <LabeledContent label={`${periodDisplayName(analytics.period)}实付`}>
                <Text modifiers={[monospacedDigit()]}>
                  {formatCents(analytics.expenseCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label={`${periodDisplayName(analytics.period)}退款`}>
                <Text modifiers={[monospacedDigit(), foregroundStyle('green')]}>
                  +{formatCents(analytics.refundCents, currency)}
                </Text>
              </LabeledContent>
            </>
          ) : null}

          {analytics.incomeCents > 0 ? (
            <LabeledContent label={`${periodDisplayName(analytics.period)}收入`}>
              <Text modifiers={[monospacedDigit(), foregroundStyle('green')]}>
                +{formatCents(analytics.incomeCents, currency)}
              </Text>
            </LabeledContent>
          ) : null}
        </Section>
          </>
        )}
      </List>
    );

  return (
    <Group
      modifiers={[
        navigationTitle('统计'),
        navigationBarTitleDisplayMode('large'),
      ]}>
      {body}
    </Group>
  );
}
