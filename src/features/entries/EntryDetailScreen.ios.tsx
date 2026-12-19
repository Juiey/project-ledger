import {
  Alert,
  Button,
  ContentUnavailableView,
  HStack,
  LabeledContent,
  List,
  NavigationLink,
  ProgressView,
  Section,
  Text,
  Toolbar,
  ToolbarItem,
  VStack,
} from '@expo/ui/swift-ui';
import {
  buttonStyle,
  disabled,
  font,
  foregroundStyle,
  listStyle,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  refreshable,
  textSelection,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../../ledger/currencies';
import { formatRoomSessionRange, getTodayDateString } from '../../ledger/dates';
import {
  formatCashDelta,
  formatCents,
  formatEntryAmount,
  formatUnitPrice,
} from '../../ledger/money';
import {
  entryKindLabel,
  formatRoomDisplayLabel,
  paymentChannelLabel,
} from '../../ledger/rules';
import {
  type EntryDetail,
  type EntryListItem,
  type ImpactPreview,
} from '../../ledger/types';
import { EntryRow } from '../shared/LedgerRows.ios';
import { useTimeFormat } from '../shared/timePreferences';
import {
  entryRoute,
  getErrorMessage,
  type LedgerUiActions,
  projectRoute,
  useStoreRevision,
} from '../shared/useLedgerData';

type EntryDetailScreenProps = {
  store: LedgerStore;
  entryId: string;
  currency?: CurrencyCode;
  actions: LedgerUiActions;
  onDeleted: () => void;
  initialEntry?: EntryListItem;
  isActive?: boolean;
  onPreloadEntries?: (entries: EntryListItem[]) => void;
};

function makeInitialDetail(entry?: EntryListItem): EntryDetail | null {
  if (!entry) return null;
  return {
    entry,
    originalEntry: null,
    refunds: [],
    refundableRemainingCents:
      entry.kind === 'expense' ? Math.max(0, entry.amountCents - entry.refundedCents) : 0,
  };
}

export function EntryDetailScreen({
  store,
  entryId,
  currency = DEFAULT_CURRENCY,
  actions,
  onDeleted,
  initialEntry,
  isActive = true,
  onPreloadEntries,
}: EntryDetailScreenProps) {
  const revision = useStoreRevision(store);
  const [timeFormat] = useTimeFormat();
  const [detail, setDetail] = useState<EntryDetail | null>(() => makeInitialDetail(initialEntry));
  const [loading, setLoading] = useState(!initialEntry);
  const [relationsLoaded, setRelationsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deletePreview, setDeletePreview] = useState<ImpactPreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [infoAlert, setInfoAlert] = useState<{ title: string; message: string } | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (initialEntry && !isActive) {
      setDetail(makeInitialDetail(initialEntry));
      setLoading(false);
    }
  }, [initialEntry, isActive]);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const next = await store.getEntryDetail(entryId);
      if (reqId !== reqIdRef.current) return;
      setDetail(next);
      setRelationsLoaded(true);
      if (next) {
        const related: EntryListItem[] = [];
        if (next.originalEntry) related.push(next.originalEntry);
        related.push(...next.refunds);
        if (related.length > 0) {
          onPreloadEntries?.(related);
        }
      }
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取流水详情失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [entryId, onPreloadEntries, store]);

  useEffect(() => {
    if (!isActive) return;
    void load();
  }, [isActive, load, revision]);

  const handleRequestDelete = useCallback(async () => {
    if (!detail) return;
    if (detail.entry.kind === 'expense' && detail.entry.refundCount > 0) {
      setInfoAlert({
        title: '无法直接删除原支出',
        message: `这笔支出已有 ${detail.entry.refundCount} 笔关联退款。为避免账目断链，请先更正或删除下方的关联退款记录。`,
      });
      return;
    }

    try {
      const preview = await store.previewDeleteEntry(detail.entry.id);
      setDeletePreview(preview);
    } catch (err) {
      setInfoAlert({
        title: '无法删除',
        message: getErrorMessage(err, '预览删除影响失败'),
      });
    }
  }, [detail, store]);

  const handleConfirmDelete = useCallback(async () => {
    if (!detail || deleting) return;
    setDeleting(true);
    try {
      await store.deleteEntry(detail.entry.id);
      setDeletePreview(null);
      onDeleted();
    } catch (err) {
      setDeletePreview(null);
      setInfoAlert({
        title: '删除失败',
        message: getErrorMessage(err, '删除记录失败，请重试'),
      });
    } finally {
      setDeleting(false);
    }
  }, [deleting, detail, onDeleted, store]);

  const todayStr = getTodayDateString();
  const earliestRefundDate =
    detail && detail.refunds.length > 0
      ? detail.refunds.reduce(
          (min, r) => (r.occurredOn < min ? r.occurredOn : min),
          detail.refunds[0].occurredOn,
        )
      : null;

  const deleteConfirmMessage = deletePreview
    ? [
        `删除后资金余额将变化 ${formatCashDelta(deletePreview.balanceDeltaCents, deletePreview.currency)}，变为 ${formatCents(deletePreview.projectedBalanceCents, deletePreview.currency)}。`,
        ...deletePreview.affectedProjects.flatMap(p => {
          const lines: string[] = [];
          const costDeltaCents = p.projectedCostCents - p.currentCostCents;
          if (costDeltaCents !== 0) {
            lines.push(
              p.overBudgetCents > 0
                ? `项目“${p.projectName}”预计超出预算 ${formatCents(p.overBudgetCents, deletePreview.currency)}。`
                : `项目“${p.projectName}”预计剩余预算 ${formatCents(p.projectedRemainingCents, deletePreview.currency)}。`,
            );
          }
          if (p.incomeDeltaCents !== 0) {
            lines.push(
              `项目“${p.projectName}”预计累计收入变为 ${formatCents(p.projectedIncomeCents, deletePreview.currency)}，净盈亏变为 ${formatCashDelta(p.projectedNetProfitCents, deletePreview.currency)}。`,
            );
          }
          return lines;
        }),
        ...deletePreview.warnings.map(w => `提示：${w.message}`),
        '此操作不可撤销。',
      ].join('\n')
    : '';

  const body =
    loading && !detail && !error ? (
      <VStack alignment="center" spacing={12}>
        <ProgressView />
        <Text
          modifiers={[
            font({ textStyle: 'subheadline' }),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          正在加载详情…
        </Text>
      </VStack>
    ) : error || !detail ? (
      <ContentUnavailableView
        title="未找到这条流水"
        systemImage="doc.questionmark"
        description={error ?? '该记录可能已被删除。'}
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
          <VStack alignment="leading" spacing={6} modifiers={[padding({ vertical: 6 })]}>
            <HStack spacing={8}>
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline', weight: 'medium' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                {entryKindLabel(detail.entry.kind)}
              </Text>
              {detail.entry.isFullyRefunded ? (
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline', weight: 'semibold' }),
                    foregroundStyle('green'),
                  ]}>
                  · 已全退
                </Text>
              ) : null}
            </HStack>

            <Text
              modifiers={[
                font({ textStyle: 'largeTitle', weight: 'bold' }),
                monospacedDigit(),
                textSelection(true),
                foregroundStyle(
                  detail.entry.kind === 'income' || detail.entry.kind === 'refund'
                    ? 'green'
                    : 'primary',
                ),
              ]}>
              {formatEntryAmount(detail.entry.amountCents, detail.entry.kind, currency)}
            </Text>

            {detail.entry.originalCurrency &&
            detail.entry.originalAmountCents !== null &&
            detail.entry.exchangeRate ? (
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline' }),
                  monospacedDigit(),
                  textSelection(true),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                原币 {formatCents(detail.entry.originalAmountCents, detail.entry.originalCurrency)}{' '}
                · 汇率 {detail.entry.exchangeRate}
              </Text>
            ) : null}

            <Text
              modifiers={[
                font({ textStyle: 'title3', weight: 'semibold' }),
                textSelection(true),
              ]}>
              {detail.entry.title}
            </Text>
          </VStack>
        </Section>

        <Section
          title="账务明细"
          footer={<Text>长按金额或名称可直接复制。</Text>}>
          {detail.entry.originalCurrency &&
          detail.entry.originalAmountCents !== null &&
          detail.entry.exchangeRate ? (
            <>
              <LabeledContent label="原币金额">
                <Text modifiers={[monospacedDigit(), textSelection(true)]}>
                  {formatCents(detail.entry.originalAmountCents, detail.entry.originalCurrency)}{' '}
                  {detail.entry.originalCurrency}
                </Text>
              </LabeledContent>
              <LabeledContent label="记账汇率">
                <Text
                  modifiers={[
                    monospacedDigit(),
                    textSelection(true),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  1 {detail.entry.originalCurrency} = {detail.entry.exchangeRate} {currency}
                </Text>
              </LabeledContent>
            </>
          ) : null}

          {detail.entry.kind === 'expense' ? (
            <>
              <LabeledContent label="实付总额">
                <Text modifiers={[monospacedDigit(), textSelection(true)]}>
                  {formatCents(detail.entry.amountCents, currency)}
                </Text>
              </LabeledContent>
              {detail.entry.refundedCents > 0 ? (
                <LabeledContent label="已到账退款">
                  <Text modifiers={[monospacedDigit(), foregroundStyle('green'), textSelection(true)]}>
                    +{formatCents(detail.entry.refundedCents, currency)}
                  </Text>
                </LabeledContent>
              ) : null}
              <LabeledContent label="物品净成本">
                <Text
                  modifiers={[
                    font({ textStyle: 'body', weight: 'semibold' }),
                    monospacedDigit(),
                    textSelection(true),
                  ]}>
                  {formatCents(detail.entry.netCostCents, currency)}
                </Text>
              </LabeledContent>
              <LabeledContent label="数量">
                <VStack alignment="trailing" spacing={2}>
                  <Text modifiers={[monospacedDigit()]}>{detail.entry.quantity} 件</Text>
                  {detail.entry.quantity > 1 ? (
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption' }),
                        monospacedDigit(),
                        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                      ]}>
                      {formatUnitPrice(detail.entry.amountCents, detail.entry.quantity, currency) ?? ''}
                    </Text>
                  ) : null}
                </VStack>
              </LabeledContent>
            </>
          ) : null}

          {detail.entry.kind === 'income' ? (
            <>
              <LabeledContent label="收款渠道">
                <Text
                  modifiers={[
                    foregroundStyle(
                      detail.entry.paymentChannel
                        ? 'primary'
                        : { type: 'hierarchical', style: 'secondary' },
                    ),
                  ]}>
                  {detail.entry.paymentChannel
                    ? paymentChannelLabel(detail.entry.paymentChannel)
                    : '未指定'}
                </Text>
              </LabeledContent>
              {detail.entry.roomName ? (
                <LabeledContent label="房间号">
                  <Text modifiers={[textSelection(true)]}>
                    {formatRoomDisplayLabel(detail.entry.roomName)}
                  </Text>
                </LabeledContent>
              ) : null}
              {detail.entry.checkInTime && detail.entry.checkOutTime ? (
                <LabeledContent label="包间时段">
                  <Text modifiers={[monospacedDigit(), textSelection(true)]}>
                    {formatRoomSessionRange(
                      detail.entry.checkInTime,
                      detail.entry.checkOutTime,
                      detail.entry.durationMinutes,
                      timeFormat,
                    )}
                  </Text>
                </LabeledContent>
              ) : null}
            </>
          ) : null}

          {detail.entry.effectiveProjectId && detail.entry.effectiveProjectName ? (
            <NavigationLink value={projectRoute(detail.entry.effectiveProjectId)}>
              <LabeledContent label="所属项目">
                <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                  {detail.entry.effectiveProjectArchived
                    ? `${detail.entry.effectiveProjectName}（已归档）`
                    : detail.entry.effectiveProjectName}
                </Text>
              </LabeledContent>
            </NavigationLink>
          ) : (
            <LabeledContent label="归属">
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                {detail.entry.kind === 'income' ? '共享资金' : '非项目'}
              </Text>
            </LabeledContent>
          )}

          <LabeledContent label={detail.entry.kind === 'expense' ? '付款日期' : '到账日期'}>
            <Text modifiers={[monospacedDigit()]}>{detail.entry.occurredOn}</Text>
          </LabeledContent>

          {detail.entry.merchant ? (
            <LabeledContent label={detail.entry.kind === 'income' ? '付款方' : '商家'}>
              <Text modifiers={[textSelection(true)]}>{detail.entry.merchant}</Text>
            </LabeledContent>
          ) : null}

          {detail.entry.note ? (
            <VStack alignment="leading" spacing={4} modifiers={[padding({ vertical: 4 })]}>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                备注
              </Text>
              <Text modifiers={[font({ textStyle: 'body' }), textSelection(true)]}>
                {detail.entry.note}
              </Text>
            </VStack>
          ) : null}
        </Section>

        {detail.entry.kind === 'refund' && detail.originalEntry ? (
          <Section title="关联原支出">
            <NavigationLink value={entryRoute(detail.originalEntry.id)}>
              <EntryRow
                entry={detail.originalEntry}
                currency={currency}
                mode="purchase"
                todayStr={todayStr}
              />
            </NavigationLink>
          </Section>
        ) : null}

        {detail.entry.kind === 'expense' ? (
          <Section
            title={
              detail.entry.refundCount > 0
                ? `关联退款（${detail.entry.refundCount} 笔）`
                : '退款处理'
            }
            footer={
              <Text>
                {detail.refundableRemainingCents > 0
                  ? `当前剩余可退额度 ${formatCents(detail.refundableRemainingCents, currency)}。支持部分退款和多次退款。`
                  : '该笔购买已全额退款，购买历史已完整保留。'}
              </Text>
            }>
            {detail.refundableRemainingCents > 0 ? (
              <Button
                label="登记退款"
                systemImage="arrow.uturn.backward.circle"
                onPress={() =>
                  actions.openCreateRefund(detail.entry, detail.refundableRemainingCents)
                }
              />
            ) : null}

            {!relationsLoaded && detail.entry.refundCount > 0 ? (
              <HStack spacing={10} modifiers={[padding({ vertical: 4 })]}>
                <ProgressView />
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline' }),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  正在加载退款记录…
                </Text>
              </HStack>
            ) : (
              detail.refunds.map(refItem => (
                <NavigationLink key={refItem.id} value={entryRoute(refItem.id)}>
                  <EntryRow
                    entry={refItem}
                    currency={currency}
                    todayStr={todayStr}
                    hideProjectName
                  />
                </NavigationLink>
              ))
            )}
          </Section>
        ) : null}

        <Section>
          {detail.entry.kind === 'expense' || detail.entry.kind === 'income' ? (
            <Button
              label="再来一笔"
              systemImage="doc.on.doc"
              onPress={() =>
                actions.openCreateEntry({
                  initialKind: detail.entry.kind === 'income' ? 'income' : 'expense',
                  duplicateFrom: detail.entry,
                })
              }
            />
          ) : null}
          <Button
            label="删除此记录"
            systemImage="trash"
            role="destructive"
            onPress={() => void handleRequestDelete()}
            modifiers={[disabled(deleting)]}
          />
        </Section>
      </List>
    );

  // Keep Toolbar (with navigationTitle & Toolbar.Content) as the stable outermost view
  // so SwiftUI commits the navigation bar title and Edit button on frame 0 of the push.
  return (
    <Toolbar
      modifiers={[
        navigationTitle('流水详情'),
        navigationBarTitleDisplayMode('inline'),
      ]}>
      <Alert
        title="确认删除这条记录？"
        isPresented={deletePreview !== null}
        onIsPresentedChange={open => {
          if (!open && !deleting) setDeletePreview(null);
        }}>
        <Alert.Trigger>
          <Alert
            title={infoAlert?.title ?? '提示'}
            isPresented={infoAlert !== null}
            onIsPresentedChange={open => {
              if (!open) setInfoAlert(null);
            }}>
            <Alert.Trigger>{body}</Alert.Trigger>
            <Alert.Actions>
              <Button label="知道了" role="cancel" onPress={() => setInfoAlert(null)} />
            </Alert.Actions>
            <Alert.Message>
              <Text>{infoAlert?.message ?? ''}</Text>
            </Alert.Message>
          </Alert>
        </Alert.Trigger>
        <Alert.Actions>
          <Button label="取消" role="cancel" onPress={() => setDeletePreview(null)} />
          <Button
            label={deleting ? '正在删除…' : '删除'}
            role="destructive"
            onPress={() => void handleConfirmDelete()}
          />
        </Alert.Actions>
        <Alert.Message>
          <Text>{deleteConfirmMessage}</Text>
        </Alert.Message>
      </Alert>

      <Toolbar.Content>
        <ToolbarItem placement="topBarTrailing">
          <Button
            label="编辑"
            onPress={() => {
              if (detail) {
                actions.openEditEntry(
                  detail.entry,
                  detail.entry.refundedCents,
                  earliestRefundDate,
                );
              }
            }}
            modifiers={[disabled(!detail)]}
          />
        </ToolbarItem>
      </Toolbar.Content>
    </Toolbar>
  );
}
