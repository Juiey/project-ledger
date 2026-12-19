import {
  Button,
  ContentUnavailableView,
  Divider,
  HStack,
  LabeledContent,
  List,
  Menu,
  NavigationLink,
  Picker,
  ProgressView,
  Section,
  Spacer,
  Text,
  Toolbar,
  ToolbarItem,
  useNativeState,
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
  listStyle,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  pickerStyle,
  refreshable,
  searchable,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../../ledger/currencies';
import {
  type DatePreset,
  formatDaySectionHeader,
  getTodayDateString,
  resolveDatePresetRange,
} from '../../ledger/dates';
import { formatCashDelta, formatCents } from '../../ledger/money';
import {
  formatRoomDisplayLabel,
  paymentChannelLabel,
} from '../../ledger/rules';
import {
  type EntryFilter,
  type EntryKind,
  type EntryListItem,
  type EntryPageCursor,
  type EntryScopeFilter,
  type FilteredEntriesResult,
  PAYMENT_CHANNELS,
  type PaymentChannel,
  type ProjectSummary,
  type RoomRecord,
} from '../../ledger/types';
import { EntryRow, FloatingAddMenu } from '../shared/LedgerRows.ios';
import {
  type EntriesFilterPreset,
  entryRoute,
  getErrorMessage,
  type LedgerUiActions,
  useStoreRevision,
} from '../shared/useLedgerData';

const PAGE_SIZE = 50;
const PROJECT_FILTER_ALL = '__all__';
const PROJECT_FILTER_NONE = '__none__';
const ROOM_FILTER_ALL = '__all__';
const ROOM_FILTER_NONE = '__none__';
const ROOM_TAG_PREFIX = 'room:';

type EntriesScreenProps = {
  store: LedgerStore;
  currency?: CurrencyCode;
  actions: LedgerUiActions;
  filterPreset?: EntriesFilterPreset | null;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
  onPreloadProjects?: (projects: ProjectSummary[]) => void;
};

function groupByDate(items: EntryListItem[]): Array<{ date: string; entries: EntryListItem[] }> {
  const groups: Array<{ date: string; entries: EntryListItem[] }> = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.occurredOn) {
      last.entries.push(item);
    } else {
      groups.push({ date: item.occurredOn, entries: [item] });
    }
  }
  return groups;
}

export function EntriesScreen({
  store,
  currency = DEFAULT_CURRENCY,
  actions,
  filterPreset,
  onPreloadEntries,
  onPreloadProjects,
}: EntriesScreenProps) {
  const revision = useStoreRevision(store);
  const searchState = useNativeState('');
  const [searchText, setSearchText] = useState('');
  const [scopeFilter, setScopeFilter] = useState<EntryScopeFilter>('all');
  const [kindFilter, setKindFilter] = useState<EntryKind | 'all'>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [projectFilter, setProjectFilter] = useState<string>(PROJECT_FILTER_ALL);
  const [channelFilter, setChannelFilter] = useState<PaymentChannel | 'all'>('all');
  const [roomFilter, setRoomFilter] = useState<string>(ROOM_FILTER_ALL);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [usedRoomNames, setUsedRoomNames] = useState<string[]>([]);
  const [result, setResult] = useState<FilteredEntriesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const lastPresetTokenRef = useRef(0);

  useEffect(() => {
    if (!filterPreset || filterPreset.token === lastPresetTokenRef.current) return;
    lastPresetTokenRef.current = filterPreset.token;
    searchState.set('');
    setSearchText('');
    const nextScope = filterPreset.scope ?? 'all';
    setScopeFilter(nextScope);
    setProjectFilter(nextScope === 'nonProject' ? PROJECT_FILTER_NONE : PROJECT_FILTER_ALL);
    setKindFilter(filterPreset.kind ?? 'all');
    setDatePreset(filterPreset.datePreset ?? 'all');
    setChannelFilter(filterPreset.paymentChannel ?? 'all');
    if (filterPreset.roomName === undefined) {
      setRoomFilter(ROOM_FILTER_ALL);
    } else if (filterPreset.roomName === null) {
      setRoomFilter(ROOM_FILTER_NONE);
    } else {
      setRoomFilter(`${ROOM_TAG_PREFIX}${filterPreset.roomName}`);
    }
  }, [filterPreset, searchState]);

  const todayStr = getTodayDateString();

  const activeFilter: EntryFilter = useMemo(() => {
    const range = resolveDatePresetRange(datePreset, todayStr);
    let projectId: string | null | undefined;
    if (projectFilter === PROJECT_FILTER_NONE) {
      projectId = null;
    } else if (projectFilter !== PROJECT_FILTER_ALL) {
      projectId = projectFilter;
    }
    let roomName: string | null | undefined;
    if (roomFilter === ROOM_FILTER_NONE) {
      roomName = null;
    } else if (roomFilter.startsWith(ROOM_TAG_PREFIX)) {
      roomName = roomFilter.slice(ROOM_TAG_PREFIX.length);
    }
    return {
      search: searchText.trim() || undefined,
      kind: kindFilter,
      scope: projectId === undefined ? scopeFilter : undefined,
      projectId,
      paymentChannel: channelFilter,
      roomName,
      startDate: range.startDate,
      endDate: range.endDate,
    };
  }, [channelFilter, datePreset, kindFilter, projectFilter, roomFilter, scopeFilter, searchText, todayStr]);

  const hasActiveFilter =
    searchText.trim().length > 0 ||
    scopeFilter !== 'all' ||
    kindFilter !== 'all' ||
    datePreset !== 'all' ||
    projectFilter !== PROJECT_FILTER_ALL ||
    channelFilter !== 'all' ||
    roomFilter !== ROOM_FILTER_ALL;

  const loadInitial = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const [projList, page, roomList, usedNames] = await Promise.all([
        store.listProjects('all'),
        store.queryEntries(activeFilter, null, PAGE_SIZE),
        store.listRooms(),
        store.listUsedRoomNames(),
      ]);
      if (reqId !== reqIdRef.current) return;
      setProjects(projList);
      setRooms(roomList);
      setUsedRoomNames(usedNames);
      setResult(page);
      onPreloadProjects?.(projList.slice(0, 12));
      onPreloadEntries?.(page.items.slice(0, 20));
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取流水列表失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [activeFilter, onPreloadEntries, onPreloadProjects, store]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial, revision]);

  const handleLoadMore = useCallback(async () => {
    if (!result?.hasMore || !result.nextCursor || loadingMore) return;
    const reqId = reqIdRef.current;
    const cursor: EntryPageCursor = result.nextCursor;
    setLoadingMore(true);
    try {
      const nextPage = await store.queryEntries(activeFilter, cursor, PAGE_SIZE);
      if (reqId !== reqIdRef.current) return;
      setResult(prev => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.items.map(i => i.id));
        const appended = nextPage.items.filter(i => !existingIds.has(i.id));
        return {
          ...nextPage,
          items: [...prev.items, ...appended],
        };
      });
    } catch (err) {
      if (reqId === reqIdRef.current) {
        setError(getErrorMessage(err, '加载更多流水失败'));
      }
    } finally {
      if (reqId === reqIdRef.current) {
        setLoadingMore(false);
      }
    }
  }, [activeFilter, loadingMore, result, store]);

  const handleResetFilters = useCallback(() => {
    searchState.set('');
    setSearchText('');
    setScopeFilter('all');
    setKindFilter('all');
    setDatePreset('all');
    setProjectFilter(PROJECT_FILTER_ALL);
    setChannelFilter('all');
    setRoomFilter(ROOM_FILTER_ALL);
  }, [searchState]);

  const handleScopeChange = useCallback((next: EntryScopeFilter) => {
    setScopeFilter(next);
    if (next === 'all') {
      setProjectFilter(PROJECT_FILTER_ALL);
    } else if (next === 'nonProject') {
      setProjectFilter(PROJECT_FILTER_NONE);
    } else {
      setProjectFilter(prev => (prev === PROJECT_FILTER_NONE ? PROJECT_FILTER_ALL : prev));
    }
  }, []);

  const handleProjectFilterChange = useCallback((val: string) => {
    setProjectFilter(val);
    if (val === PROJECT_FILTER_ALL) {
      setScopeFilter('all');
    } else if (val === PROJECT_FILTER_NONE) {
      setScopeFilter('nonProject');
    } else {
      setScopeFilter('project');
    }
  }, []);

  const roomOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const r of rooms) {
      if (!seen.has(r.name)) {
        seen.add(r.name);
        list.push(r.name);
      }
    }
    for (const name of usedRoomNames) {
      if (!seen.has(name)) {
        seen.add(name);
        list.push(name);
      }
    }
    if (roomFilter.startsWith(ROOM_TAG_PREFIX)) {
      const selectedName = roomFilter.slice(ROOM_TAG_PREFIX.length);
      if (selectedName && !seen.has(selectedName)) {
        list.push(selectedName);
      }
    }
    return list;
  }, [roomFilter, rooms, usedRoomNames]);

  const filterSummaryChips = useMemo(() => {
    const parts: string[] = [];
    if (projectFilter === PROJECT_FILTER_NONE) {
      parts.push('非项目');
    } else if (projectFilter !== PROJECT_FILTER_ALL) {
      const match = projects.find(p => p.id === projectFilter);
      if (match) parts.push(match.name);
    } else if (scopeFilter === 'project') {
      parts.push('仅项目');
    } else if (scopeFilter === 'nonProject') {
      parts.push('非项目');
    }
    if (kindFilter !== 'all') {
      parts.push(kindFilter === 'expense' ? '仅支出' : kindFilter === 'income' ? '仅收入' : '仅退款');
    }
    if (channelFilter !== 'all') {
      parts.push(paymentChannelLabel(channelFilter));
    }
    if (roomFilter === ROOM_FILTER_NONE) {
      parts.push('非包间');
    } else if (roomFilter.startsWith(ROOM_TAG_PREFIX)) {
      parts.push(formatRoomDisplayLabel(roomFilter.slice(ROOM_TAG_PREFIX.length)));
    }
    if (datePreset !== 'all') {
      parts.push(
        datePreset === 'today'
          ? '今日'
          : datePreset === 'thisWeek'
            ? '本周'
            : datePreset === 'thisMonth'
              ? '本月'
              : datePreset === 'lastMonth'
                ? '上月'
                : '近 30 天',
      );
    }
    if (searchText.trim().length > 0) {
      parts.push(`“${searchText.trim()}”`);
    }
    return parts.join(' · ');
  }, [channelFilter, datePreset, kindFilter, projectFilter, projects, roomFilter, scopeFilter, searchText]);

  const grouped = useMemo(() => groupByDate(result?.items ?? []), [result?.items]);

  const toolbarContent = (
    <Toolbar.Content>
      <ToolbarItem placement="topBarTrailing">
        <Menu
          label="筛选"
          systemImage={
            hasActiveFilter
              ? 'line.3.horizontal.decrease.circle.fill'
              : 'line.3.horizontal.decrease.circle'
          }
          modifiers={[labelStyle('iconOnly'), accessibilityLabel('筛选流水')]}>
          <Picker
            label="类型"
            selection={kindFilter}
            onSelectionChange={val => {
              if (val === 'all' || val === 'expense' || val === 'income' || val === 'refund') {
                setKindFilter(val);
              }
            }}
            modifiers={[pickerStyle('inline')]}>
            <Text modifiers={[tag('all')]}>全部类型</Text>
            <Text modifiers={[tag('expense')]}>仅支出</Text>
            <Text modifiers={[tag('income')]}>仅收入</Text>
            <Text modifiers={[tag('refund')]}>仅退款</Text>
          </Picker>

          <Divider />

          <Picker
            label="日期范围"
            selection={datePreset}
            onSelectionChange={val => {
              if (
                val === 'today' ||
                val === 'all' ||
                val === 'thisWeek' ||
                val === 'thisMonth' ||
                val === 'lastMonth' ||
                val === 'last30Days'
              ) {
                setDatePreset(val);
              }
            }}
            modifiers={[pickerStyle('inline')]}>
            <Text modifiers={[tag('all')]}>全部日期</Text>
            <Text modifiers={[tag('today')]}>今日</Text>
            <Text modifiers={[tag('thisWeek')]}>本周</Text>
            <Text modifiers={[tag('thisMonth')]}>本月</Text>
            <Text modifiers={[tag('lastMonth')]}>上月</Text>
            <Text modifiers={[tag('last30Days')]}>近 30 天</Text>
          </Picker>

          <Divider />

          <Menu label="按收款渠道" systemImage="creditcard">
            <Picker
              label="收款渠道"
              selection={channelFilter}
              onSelectionChange={val => {
                if (
                  val === 'all' ||
                  val === 'cash' ||
                  val === 'wechat' ||
                  val === 'alipay' ||
                  val === 'douyin' ||
                  val === 'meituan'
                ) {
                  setChannelFilter(val);
                }
              }}
              modifiers={[pickerStyle('inline')]}>
              <Text modifiers={[tag('all')]}>全部渠道</Text>
              {PAYMENT_CHANNELS.map(ch => (
                <Text key={ch} modifiers={[tag(ch)]}>
                  {paymentChannelLabel(ch)}
                </Text>
              ))}
            </Picker>
          </Menu>

          <Menu label="按房间号" systemImage="door.left.hand.closed">
            <Picker
              label="房间号"
              selection={roomFilter}
              onSelectionChange={val => {
                if (typeof val === 'string') {
                  setRoomFilter(val);
                }
              }}
              modifiers={[pickerStyle('inline')]}>
              <Text modifiers={[tag(ROOM_FILTER_ALL)]}>全部房间</Text>
              <Text modifiers={[tag(ROOM_FILTER_NONE)]}>非包间记录</Text>
              {roomOptions.map(name => (
                <Text key={name} modifiers={[tag(`${ROOM_TAG_PREFIX}${name}`)]}>
                  {formatRoomDisplayLabel(name)}
                </Text>
              ))}
            </Picker>
          </Menu>

          <Menu label="按项目筛选" systemImage="folder">
            <Picker
              label="归属"
              selection={projectFilter}
              onSelectionChange={val => {
                if (typeof val === 'string') {
                  handleProjectFilterChange(val);
                }
              }}
              modifiers={[pickerStyle('inline')]}>
              <Text modifiers={[tag(PROJECT_FILTER_ALL)]}>全部归属</Text>
              <Text modifiers={[tag(PROJECT_FILTER_NONE)]}>非项目与共享资金</Text>
              {projects.map(p => (
                <Text key={p.id} modifiers={[tag(p.id)]}>
                  {p.archivedAt !== null ? `${p.name}（已归档）` : p.name}
                </Text>
              ))}
            </Picker>
          </Menu>

          {hasActiveFilter ? (
            <>
              <Divider />
              <Button
                label="清除全部筛选"
                systemImage="xmark.circle"
                role="destructive"
                onPress={handleResetFilters}
              />
            </>
          ) : null}
        </Menu>
      </ToolbarItem>
    </Toolbar.Content>
  );

  if (loading && !result && !error) {
    return (
      <Toolbar modifiers={[navigationTitle('流水'), navigationBarTitleDisplayMode('large')]}>
        <VStack alignment="center" spacing={12}>
          <ProgressView />
          <Text
            modifiers={[
              font({ textStyle: 'subheadline' }),
              foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
            ]}>
            正在加载流水…
          </Text>
        </VStack>
        {toolbarContent}
      </Toolbar>
    );
  }

  if (error) {
    return (
      <Toolbar modifiers={[navigationTitle('流水'), navigationBarTitleDisplayMode('large')]}>
        <ContentUnavailableView
          title="无法读取流水"
          systemImage="exclamationmark.triangle"
          description={error}
          actions={
            <Button
              label="重试"
              onPress={() => {
                setLoading(true);
                void loadInitial();
              }}
              modifiers={[buttonStyle('borderedProminent')]}
            />
          }
        />
        {toolbarContent}
      </Toolbar>
    );
  }

  return (
    <Toolbar modifiers={[navigationTitle('流水'), navigationBarTitleDisplayMode('large')]}>
      <ZStack
        alignment="bottomTrailing"
        modifiers={[
          searchable(searchState, {
            prompt: '搜索名称、房间号、商家、备注或项目',
            onChange: setSearchText,
          }),
        ]}>
        <List modifiers={[listStyle('insetGrouped'), refreshable(loadInitial)]}>
        <Section>
          <Picker
            label="花销归属"
            selection={scopeFilter}
            onSelectionChange={val => {
              if (val === 'all' || val === 'project' || val === 'nonProject') {
                handleScopeChange(val);
              }
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('all')]}>全部</Text>
            <Text modifiers={[tag('project')]}>项目</Text>
            <Text modifiers={[tag('nonProject')]}>非项目</Text>
          </Picker>
        </Section>

        {hasActiveFilter && result ? (
          <Section
            header={
              <HStack>
                <Text>筛选小计（{result.totalCount} 笔）</Text>
                <Spacer />
                <Button
                  label="清除"
                  onPress={handleResetFilters}
                  modifiers={[font({ textStyle: 'subheadline' })]}
                />
              </HStack>
            }
            footer={
              <Text>
                当前条件：{filterSummaryChips}。筛选只改变列表与小计，不影响总览资金余额。
              </Text>
            }>
            {result.filteredExpenseCents > 0 || result.filteredRefundCents > 0 ? (
              <LabeledContent label="筛选净支出">
                <Text
                  modifiers={[
                    font({ textStyle: 'body', weight: 'semibold' }),
                    monospacedDigit(),
                  ]}>
                  {formatCents(
                    result.filteredExpenseCents - result.filteredRefundCents,
                    currency,
                  )}
                </Text>
              </LabeledContent>
            ) : null}
            {result.filteredIncomeCents > 0 ||
            (result.filteredExpenseCents === 0 && result.filteredRefundCents === 0) ? (
              <LabeledContent label="筛选净收支">
                <Text
                  modifiers={[
                    font({ textStyle: 'body', weight: 'semibold' }),
                    monospacedDigit(),
                    foregroundStyle(
                      result.filteredNetCashDeltaCents > 0 ? 'green' : 'primary',
                    ),
                  ]}>
                  {formatCashDelta(result.filteredNetCashDeltaCents, currency)}
                </Text>
              </LabeledContent>
            ) : null}
            {result.filteredExpenseCents > 0 ? (
              <LabeledContent label="筛选支出">
                <Text modifiers={[monospacedDigit()]}>
                  −{formatCents(result.filteredExpenseCents, currency)}
                </Text>
              </LabeledContent>
            ) : null}
            {result.filteredIncomeCents > 0 ? (
              <LabeledContent label="筛选收入">
                <Text modifiers={[monospacedDigit(), foregroundStyle('green')]}>
                  +{formatCents(result.filteredIncomeCents, currency)}
                </Text>
              </LabeledContent>
            ) : null}
            {result.filteredRefundCents > 0 ? (
              <LabeledContent label="筛选退款">
                <Text modifiers={[monospacedDigit(), foregroundStyle('green')]}>
                  +{formatCents(result.filteredRefundCents, currency)}
                </Text>
              </LabeledContent>
            ) : null}
          </Section>
        ) : null}

        {grouped.length === 0 ? (
          <Section>
            {hasActiveFilter ? (
              <ContentUnavailableView
                title="没有找到匹配的流水"
                systemImage="magnifyingglass"
                description="可以换个关键词，或清除筛选条件查看全部记录。"
                actions={
                  <Button
                    label="清除筛选"
                    onPress={handleResetFilters}
                    modifiers={[buttonStyle('borderedProminent')]}
                  />
                }
              />
            ) : (
              <ContentUnavailableView
                title="还没有流水记录"
                systemImage="doc.text"
                description="购买物品、收到收入或登记退款后，所有记录都会按日期倒序出现在这里。"
                actions={
                  <Button
                    label="记一笔"
                    onPress={() => actions.openCreateEntry()}
                    modifiers={[buttonStyle('borderedProminent')]}
                  />
                }
              />
            )}
          </Section>
        ) : (
          grouped.map((group, index) => (
            <Section
              key={group.date}
              title={formatDaySectionHeader(group.date, todayStr)}
              footer={
                !result?.hasMore && index === grouped.length - 1 ? (
                  <VStack modifiers={[padding({ bottom: 72 })]}>
                    <Text>{' '}</Text>
                  </VStack>
                ) : undefined
              }>
              {group.entries.map(entry => (
                <NavigationLink key={entry.id} value={entryRoute(entry.id)}>
                  <EntryRow entry={entry} currency={currency} todayStr={todayStr} />
                </NavigationLink>
              ))}
            </Section>
          ))
        )}

        {result?.hasMore ? (
          <Section footer={<VStack modifiers={[padding({ bottom: 72 })]}><Text>{' '}</Text></VStack>}>
            <Button
              label={
                loadingMore
                  ? '正在加载更多…'
                  : `加载更多（已显示 ${result.items.length} / ${result.totalCount} 笔）`
              }
              onPress={() => void handleLoadMore()}
              modifiers={[disabled(loadingMore)]}
            />
          </Section>
        ) : null}
      </List>
        <FloatingAddMenu
          label="记一笔"
          accessibilityText="新增流水"
          onPressIncome={() => actions.openCreateEntry({ initialKind: 'income' })}
          onPressExpense={() => actions.openCreateEntry({ initialKind: 'expense' })}
        />
      </ZStack>
      {toolbarContent}
    </Toolbar>
  );
}
