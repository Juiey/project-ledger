import {
  Alert,
  Button,
  ConfirmationDialog,
  DatePicker,
  Form,
  HStack,
  Image,
  LabeledContent,
  NavigationStack,
  Picker,
  Section,
  Text,
  TextField,
  Toolbar,
  ToolbarItem,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  keyboardType,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  pickerStyle,
  submitLabel,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { restoreBackupWithSnapshot } from '../backup/backup';
import { type LedgerStore } from '../db/ledger-store';
import {
  CURRENCIES,
  type CurrencyCode,
  DEFAULT_CURRENCY,
  formatCurrencyPickerLabel,
  isSupportedCurrency,
} from '../ledger/currencies';
import {
  dateStringToEndOfDay,
  dateStringToLocalDate,
  formatTimestampLocal,
  getTodayDateString,
  localDateToDateString,
} from '../ledger/dates';
import {
  centsToEditableString,
  formatCents,
  parseMoneyToCents,
} from '../ledger/money';
import {
  type ImpactPreview,
  type LedgerConfig,
  type ProjectSummary,
  type ValidatedBackupSummary,
} from '../ledger/types';
import { ImpactSummaryRows } from '../features/shared/LedgerRows.ios';
import { getErrorMessage } from '../features/shared/useLedgerData';

// ---- Create / Edit Project Sheet ----

type ProjectSheetContentProps = {
  store: LedgerStore;
  currency?: CurrencyCode;
  mode: { type: 'create'; draftId: string } | { type: 'edit'; project: ProjectSummary };
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
};

export function ProjectSheetContent({
  store,
  currency = DEFAULT_CURRENCY,
  mode,
  onDirtyChange,
  onClose,
}: ProjectSheetContentProps) {
  const initialName = mode.type === 'edit' ? mode.project.name : '';
  const initialBudget =
    mode.type === 'edit' ? centsToEditableString(mode.project.budgetCents) : '';

  const nameState = useNativeState(initialName);
  const budgetState = useNativeState(initialBudget);

  const [name, setName] = useState(initialName);
  const [budgetRaw, setBudgetRaw] = useState(initialBudget);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const isDirty = name !== initialName || budgetRaw !== initialBudget;

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const parsedBudget = useMemo(
    () =>
      budgetRaw.trim().length > 0
        ? parseMoneyToCents(budgetRaw, { allowZero: false, currency })
        : null,
    [budgetRaw, currency],
  );

  const handleSave = useCallback(async () => {
    if (submitting) return;
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setError('请填写项目名称');
      return;
    }
    const parsed = parseMoneyToCents(budgetRaw, { allowZero: false, currency });
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      if (mode.type === 'create') {
        await store.createProject({
          id: mode.draftId,
          name: trimmedName,
          budgetCents: parsed.cents,
        });
      } else {
        await store.updateProject({
          id: mode.project.id,
          name: trimmedName,
          budgetCents: parsed.cents,
        });
      }
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, '保存项目失败，请重试'));
    } finally {
      setSubmitting(false);
    }
  }, [budgetRaw, currency, mode, name, onClose, store, submitting]);

  const handleCancel = useCallback(() => {
    if (submitting) return;
    if (isDirty) {
      setDiscardOpen(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose, submitting]);

  return (
    <NavigationStack>
      <Toolbar
        modifiers={[
          navigationTitle(mode.type === 'create' ? '新建项目' : '调整预算与名称'),
          navigationBarTitleDisplayMode('inline'),
        ]}>
            <Form>
              <Section
                footer={
                  <Text>
                    新建项目或调整预算均不改变资金余额，只影响该项目的预算剩余与已用比例。
                  </Text>
                }>
                <LabeledContent label="项目名称">
                  <TextField
                    text={nameState}
                    placeholder="例如 工作室改造"
                    autoFocus={mode.type === 'create'}
                    onTextChange={val => {
                      setName(val);
                      if (error) setError(null);
                    }}
                    modifiers={[submitLabel('next')]}
                  />
                </LabeledContent>

                <LabeledContent label="项目预算">
                  <TextField
                    text={budgetState}
                    placeholder="大于 0，例如 6000"
                    onTextChange={val => {
                      setBudgetRaw(val);
                      if (error) setError(null);
                    }}
                    modifiers={[keyboardType('decimal-pad'), submitLabel('done')]}
                  />
                </LabeledContent>

                {error ? (
                  <HStack spacing={6}>
                    <Image
                      systemName="exclamationmark.circle.fill"
                      modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                    />
                    <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                      {error}
                    </Text>
                  </HStack>
                ) : null}
              </Section>

              {mode.type === 'edit' && parsedBudget?.ok ? (
                <Section title="调整后预览">
                  <LabeledContent label="当前净成本">
                    <Text modifiers={[monospacedDigit()]}>
                      {formatCents(mode.project.costCents, currency)}
                    </Text>
                  </LabeledContent>
                  <LabeledContent label="调整后预算剩余">
                    <Text
                      modifiers={[
                        font({ textStyle: 'body', weight: 'semibold' }),
                        monospacedDigit(),
                        foregroundStyle(
                          parsedBudget.cents - mode.project.costCents < 0 ? 'red' : 'primary',
                        ),
                      ]}>
                      {parsedBudget.cents - mode.project.costCents < 0
                        ? `超出 ${formatCents(mode.project.costCents - parsedBudget.cents, currency)}`
                        : formatCents(parsedBudget.cents - mode.project.costCents, currency)}
                    </Text>
                  </LabeledContent>
                </Section>
              ) : null}
            </Form>

            <Toolbar.Content>
              <ToolbarItem placement="topBarLeading">
                <ConfirmationDialog
                  title="放弃未保存的更改？"
                  titleVisibility="visible"
                  isPresented={discardOpen}
                  onIsPresentedChange={setDiscardOpen}>
                  <ConfirmationDialog.Trigger>
                    <Button
                      label="取消"
                      role="cancel"
                      onPress={handleCancel}
                      modifiers={[disabled(submitting)]}
                    />
                  </ConfirmationDialog.Trigger>
                  <ConfirmationDialog.Actions>
                    <Button label="放弃更改" role="destructive" onPress={onClose} />
                    <Button label="继续编辑" role="cancel" onPress={() => setDiscardOpen(false)} />
                  </ConfirmationDialog.Actions>
                </ConfirmationDialog>
              </ToolbarItem>
              <ToolbarItem placement="confirmationAction">
                <Button
                  label={submitting ? '保存中…' : '保存'}
                  onPress={() => void handleSave()}
                  modifiers={[disabled(submitting)]}
                />
              </ToolbarItem>
            </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  );
}

// ---- Edit Opening Balance Sheet ----

type OpeningBalanceSheetProps = {
  store: LedgerStore;
  ledger: LedgerConfig;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
};

export function OpeningBalanceSheetContent({
  store,
  ledger,
  onDirtyChange,
  onClose,
}: OpeningBalanceSheetProps) {
  const todayStr = useMemo(() => getTodayDateString(), []);
  const initialAmount = centsToEditableString(ledger.openingCents);
  const amountState = useNativeState(initialAmount);

  const [amountRaw, setAmountRaw] = useState(initialAmount);
  const [openedOn, setOpenedOn] = useState(ledger.openedOn);
  const [currency, setCurrency] = useState<CurrencyCode>(ledger.currency);
  const [earliestEntryDate, setEarliestEntryDate] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImpactPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const isDirty =
    amountRaw !== initialAmount ||
    openedOn !== ledger.openedOn ||
    currency !== ledger.currency;

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    store
      .getEarliestEntryDate()
      .then(d => {
        if (active) setEarliestEntryDate(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [store]);

  useEffect(() => {
    const parsed = parseMoneyToCents(amountRaw, { allowZero: true, currency });
    if (!parsed.ok) {
      setPreview(null);
      return;
    }
    let active = true;
    store
      .previewUpdateOpeningLedger({ openingCents: parsed.cents, openedOn, currency })
      .then(next => {
        if (!active) return;
        setPreview(next);
        setError(null);
      })
      .catch(err => {
        if (!active) return;
        setPreview(null);
        setError(getErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [amountRaw, currency, openedOn, store]);

  const maxOpenedDateStr =
    earliestEntryDate && earliestEntryDate < todayStr ? earliestEntryDate : todayStr;
  const selectedOpenedDate = useMemo(() => dateStringToLocalDate(openedOn), [openedOn]);
  const openedDateRange = useMemo(
    () => ({ end: dateStringToEndOfDay(maxOpenedDateStr) }),
    [maxOpenedDateStr],
  );

  const handleSave = useCallback(async () => {
    if (submitting) return;
    const parsed = parseMoneyToCents(amountRaw, { allowZero: true, currency });
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await store.updateOpeningLedger({ openingCents: parsed.cents, openedOn, currency });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, '更新账本设置失败'));
    } finally {
      setSubmitting(false);
    }
  }, [amountRaw, currency, onClose, openedOn, store, submitting]);

  return (
    <NavigationStack>
      <Toolbar
        modifiers={[
          navigationTitle('账本基础设置'),
          navigationBarTitleDisplayMode('inline'),
        ]}>
            <Form>
              <Section
                footer={
                  <Text>
                    修改初始资金会直接影响整个账本的资金余额；切换主币种仅变更默认记账单位与货币符号，不会重算已有历史流水的数值。
                    {earliestEntryDate
                      ? `已有最早流水日期为 ${earliestEntryDate}，开户日不得晚于该日。`
                      : ''}
                  </Text>
                }>
                <Picker
                  label="记账主币种"
                  selection={currency}
                  onSelectionChange={val => {
                    if (isSupportedCurrency(val)) {
                      setCurrency(val);
                      setError(null);
                    }
                  }}
                  modifiers={[pickerStyle('menu')]}>
                  {CURRENCIES.map(item => (
                    <Text key={item.code} modifiers={[tag(item.code)]}>
                      {formatCurrencyPickerLabel(item.code)}
                    </Text>
                  ))}
                </Picker>

                <LabeledContent label="初始资金">
                  <TextField
                    text={amountState}
                    placeholder="0.00"
                    onTextChange={val => {
                      setAmountRaw(val);
                      setError(null);
                    }}
                    modifiers={[keyboardType('decimal-pad'), submitLabel('done')]}
                  />
                </LabeledContent>

                <DatePicker
                  title="开户日期"
                  selection={selectedOpenedDate}
                  range={openedDateRange}
                  displayedComponents={['date']}
                  onDateChange={d => {
                    setOpenedOn(localDateToDateString(d));
                    setError(null);
                  }}
                />

                {error ? (
                  <HStack spacing={6}>
                    <Image
                      systemName="exclamationmark.circle.fill"
                      modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                    />
                    <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                      {error}
                    </Text>
                  </HStack>
                ) : null}
              </Section>

              {preview ? (
                <Section title="全账影响预览">
                  <ImpactSummaryRows preview={preview} />
                </Section>
              ) : null}
            </Form>

            <Toolbar.Content>
              <ToolbarItem placement="topBarLeading">
                <ConfirmationDialog
                  title="放弃未保存的更改？"
                  titleVisibility="visible"
                  isPresented={discardOpen}
                  onIsPresentedChange={setDiscardOpen}>
                  <ConfirmationDialog.Trigger>
                    <Button
                      label="取消"
                      role="cancel"
                      onPress={() => (isDirty ? setDiscardOpen(true) : onClose())}
                      modifiers={[disabled(submitting)]}
                    />
                  </ConfirmationDialog.Trigger>
                  <ConfirmationDialog.Actions>
                    <Button label="放弃更改" role="destructive" onPress={onClose} />
                    <Button label="继续编辑" role="cancel" onPress={() => setDiscardOpen(false)} />
                  </ConfirmationDialog.Actions>
                </ConfirmationDialog>
              </ToolbarItem>
              <ToolbarItem placement="confirmationAction">
                <Button
                  label={submitting ? '保存中…' : '保存'}
                  onPress={() => void handleSave()}
                  modifiers={[disabled(submitting)]}
                />
              </ToolbarItem>
            </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  );
}

// ---- Backup Restore Preview Sheet ----

type RestorePreviewSheetProps = {
  store: LedgerStore;
  fileName: string;
  summary: ValidatedBackupSummary;
  onClose: () => void;
  onRestored: () => void;
};

export function RestorePreviewSheetContent({
  store,
  fileName,
  summary,
  onClose,
  onRestored,
}: RestorePreviewSheetProps) {
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleConfirmRestore = useCallback(async () => {
    if (restoring) return;
    setError(null);
    setRestoring(true);
    try {
      await restoreBackupWithSnapshot(store, summary);
      setConfirmOpen(false);
      onRestored();
    } catch (err) {
      setConfirmOpen(false);
      setError(getErrorMessage(err, '恢复失败，已自动回滚并保留原有账本'));
    } finally {
      setRestoring(false);
    }
  }, [onRestored, restoring, store, summary]);

  return (
    <NavigationStack>
      <Alert
        title="确认替换当前账本？"
        isPresented={confirmOpen}
        onIsPresentedChange={open => {
          if (!open && !restoring) setConfirmOpen(false);
        }}>
        <Alert.Trigger>
          <Toolbar
            modifiers={[
              navigationTitle('从备份恢复'),
              navigationBarTitleDisplayMode('inline'),
            ]}>
            <Form>
              <Section
                title="备份文件校验通过"
                footer={
                  <Text>
                    恢复会替换当前整本账目。开始替换前会自动在本机文档目录保存一份旧账快照；若恢复过程出错会自动回滚并保留旧账。
                  </Text>
                }>
                <LabeledContent label="文件名">
                  <Text>{fileName}</Text>
                </LabeledContent>
                <LabeledContent label="备份时间">
                  <Text modifiers={[monospacedDigit()]}>
                    {formatTimestampLocal(summary.exportedAt)}
                  </Text>
                </LabeledContent>
                <LabeledContent label="开户日期">
                  <Text modifiers={[monospacedDigit()]}>{summary.openedOn}</Text>
                </LabeledContent>
                <LabeledContent label="记账币种">
                  <Text>{formatCurrencyPickerLabel(summary.currency)}</Text>
                </LabeledContent>
                <LabeledContent label="项目数量">
                  <Text modifiers={[monospacedDigit()]}>
                    {summary.projectCount} 个（进行中 {summary.activeProjectCount} / 已归档{' '}
                    {summary.archivedProjectCount}）
                  </Text>
                </LabeledContent>
                <LabeledContent label="常用房间">
                  <Text modifiers={[monospacedDigit()]}>{summary.roomCount} 个</Text>
                </LabeledContent>
                <LabeledContent label="流水笔数">
                  <Text modifiers={[monospacedDigit()]}>{summary.entryCount} 笔</Text>
                </LabeledContent>
                <LabeledContent label="预计资金余额">
                  <Text
                    modifiers={[
                      font({ textStyle: 'body', weight: 'semibold' }),
                      monospacedDigit(),
                      foregroundStyle(summary.expectedBalanceCents < 0 ? 'red' : 'primary'),
                    ]}>
                    {formatCents(summary.expectedBalanceCents, summary.currency)}
                  </Text>
                </LabeledContent>
              </Section>

              {error ? (
                <Section>
                  <HStack spacing={6}>
                    <Image
                      systemName="exclamationmark.triangle.fill"
                      modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                    />
                    <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                      {error}
                    </Text>
                  </HStack>
                </Section>
              ) : null}

              <Section>
                <Button
                  label={restoring ? '正在恢复…' : '替换当前账本并恢复'}
                  role="destructive"
                  onPress={() => setConfirmOpen(true)}
                  modifiers={[
                    buttonStyle('borderedProminent'),
                    controlSize('large'),
                    disabled(restoring),
                  ]}
                />
              </Section>
            </Form>

            <Toolbar.Content>
              <ToolbarItem placement="topBarLeading">
                <Button
                  label="取消"
                  role="cancel"
                  onPress={onClose}
                  modifiers={[disabled(restoring)]}
                />
              </ToolbarItem>
            </Toolbar.Content>
          </Toolbar>
        </Alert.Trigger>
        <Alert.Actions>
          <Button label="取消" role="cancel" onPress={() => setConfirmOpen(false)} />
          <Button
            label={restoring ? '恢复中…' : '确认替换'}
            role="destructive"
            onPress={() => void handleConfirmRestore()}
          />
        </Alert.Actions>
        <Alert.Message>
          <Text>
            即将用该备份替换当前账本（恢复后预计余额{' '}
            {formatCents(summary.expectedBalanceCents, summary.currency)}
            ）。替换前会自动保留旧账快照，失败时保留旧账。
          </Text>
        </Alert.Message>
      </Alert>
    </NavigationStack>
  );
}
