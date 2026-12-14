import {
  Alert,
  Button,
  ConfirmationDialog,
  DatePicker,
  DisclosureGroup,
  Form,
  HStack,
  Image,
  LabeledContent,
  NavigationStack,
  Picker,
  Section,
  Stepper,
  Text,
  TextField,
  type TextFieldRef,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
} from '@expo/ui/swift-ui';
import {
  disabled,
  font,
  foregroundStyle,
  keyboardType,
  lineLimit,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  onSubmit,
  pickerStyle,
  submitLabel,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LedgerStore } from '../db/ledger-store';
import {
  dateStringToEndOfDay,
  dateStringToLocalDate,
  dateStringToStartOfDay,
  getTodayDateString,
  localDateToDateString,
} from '../ledger/dates';
import {
  centsToEditableString,
  formatCents,
  formatUnitPrice,
  parseMoneyToCents,
} from '../ledger/money';
import {
  type EntryKind,
  type ImpactPreview,
  type LedgerConfig,
  type ProjectSummary,
} from '../ledger/types';
import { ImpactSummaryRows } from '../features/shared/LedgerRows.ios';
import { type ActiveSheet, getErrorMessage, useStoreRevision } from '../features/shared/useLedgerData';

const PROJECT_UNSET = '__unset__';
const PROJECT_NONE = '__none__';

export type EntrySheetConfig = Extract<
  ActiveSheet,
  { type: 'createEntry' | 'createRefund' | 'editEntry' }
>;

type EntrySheetContentProps = {
  store: LedgerStore;
  config: EntrySheetConfig;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
};

export function EntrySheetContent({
  store,
  config,
  onDirtyChange,
  onClose,
}: EntrySheetContentProps) {
  const revision = useStoreRevision(store);
  const todayStr = useMemo(() => getTodayDateString(), []);

  const initialKind: EntryKind =
    config.type === 'createEntry'
      ? config.initialKind
      : config.type === 'createRefund'
        ? 'refund'
        : config.entry.kind;

  const initialAmountStr =
    config.type === 'createRefund'
      ? centsToEditableString(config.refundableRemainingCents)
      : config.type === 'editEntry'
        ? centsToEditableString(config.entry.amountCents)
        : '';

  const initialTitleStr =
    config.type === 'createRefund'
      ? `${config.originalEntry.title}退款`
      : config.type === 'editEntry'
        ? config.entry.title
        : '';

  const initialProjectChoice =
    config.type === 'createEntry'
      ? config.prefillProjectId ?? PROJECT_UNSET
      : config.type === 'editEntry'
        ? config.entry.projectId ?? PROJECT_NONE
        : PROJECT_NONE;

  const initialDateStr =
    config.type === 'editEntry' ? config.entry.occurredOn : todayStr;

  const initialQuantity = config.type === 'editEntry' ? config.entry.quantity : 1;
  const initialMerchant = config.type === 'editEntry' ? config.entry.merchant ?? '' : '';
  const initialNote = config.type === 'editEntry' ? config.entry.note ?? '' : '';

  const amountNativeState = useNativeState(initialAmountStr);
  const titleNativeState = useNativeState(initialTitleStr);
  const merchantNativeState = useNativeState(initialMerchant);
  const noteNativeState = useNativeState(initialNote);

  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [amountRaw, setAmountRaw] = useState(initialAmountStr);
  const [title, setTitle] = useState(initialTitleStr);
  const [projectChoice, setProjectChoice] = useState(initialProjectChoice);
  const [occurredOn, setOccurredOn] = useState(initialDateStr);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [merchant, setMerchant] = useState(initialMerchant);
  const [note, setNote] = useState(initialNote);
  const [moreExpanded, setMoreExpanded] = useState(
    config.type === 'editEntry' &&
      (initialQuantity > 1 || initialMerchant.length > 0 || initialNote.length > 0),
  );

  const [ledger, setLedger] = useState<LedgerConfig | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [preview, setPreview] = useState<ImpactPreview | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [pendingWarning, setPendingWarning] = useState<{
    preview: ImpactPreview;
    checkedRevision: number;
  } | null>(null);

  const previewReqRef = useRef(0);
  const amountFieldRef = useRef<TextFieldRef>(null);

  // Load ledger config & projects
  useEffect(() => {
    let active = true;
    Promise.all([store.getLedgerConfig(), store.listProjects('all')])
      .then(([cfg, list]) => {
        if (!active) return;
        setLedger(cfg);
        setProjects(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision, store]);

  const selectableProjects = useMemo(() => {
    const activeOnly = projects.filter(p => p.archivedAt === null);
    if (config.type === 'editEntry' && config.entry.projectId) {
      const current = projects.find(p => p.id === config.entry.projectId);
      if (current && current.archivedAt !== null) {
        return [current, ...activeOnly];
      }
    }
    return activeOnly;
  }, [config, projects]);

  const isDirty = useMemo(() => {
    return (
      kind !== initialKind ||
      amountRaw !== initialAmountStr ||
      title !== initialTitleStr ||
      projectChoice !== initialProjectChoice ||
      occurredOn !== initialDateStr ||
      quantity !== initialQuantity ||
      merchant !== initialMerchant ||
      note !== initialNote
    );
  }, [
    amountRaw,
    initialAmountStr,
    initialDateStr,
    initialKind,
    initialMerchant,
    initialNote,
    initialProjectChoice,
    initialQuantity,
    initialTitleStr,
    kind,
    merchant,
    note,
    occurredOn,
    projectChoice,
    quantity,
    title,
  ]);

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const parsedAmount = useMemo(
    () => (amountRaw.trim().length > 0 ? parseMoneyToCents(amountRaw, { allowZero: false }) : null),
    [amountRaw],
  );

  const resolvedProjectId: string | null | undefined = useMemo(() => {
    if (kind !== 'expense') return null;
    if (projectChoice === PROJECT_UNSET) return undefined;
    if (projectChoice === PROJECT_NONE) return null;
    return projectChoice;
  }, [kind, projectChoice]);

  // Only refunds have a hard lower date bound (original purchase date).
  // Expenses and incomes allow any historical date up to maxDateStr and auto-pull openedOn back on save.
  const minDateStr = useMemo(() => {
    if (config.type === 'createRefund') {
      return config.originalEntry.occurredOn;
    }
    if (config.type === 'editEntry' && config.entry.kind === 'refund' && config.entry.originalOccurredOn) {
      return config.entry.originalOccurredOn;
    }
    return undefined;
  }, [config]);

  const maxDateStr = useMemo(() => {
    if (config.type === 'editEntry' && config.entry.kind === 'expense' && config.earliestRefundDate) {
      return config.earliestRefundDate < todayStr ? config.earliestRefundDate : todayStr;
    }
    return todayStr;
  }, [config, todayStr]);

  const selectedDate = useMemo(() => dateStringToLocalDate(occurredOn), [occurredOn]);
  const datePickerRange = useMemo(
    () =>
      minDateStr
        ? {
            start: dateStringToStartOfDay(minDateStr),
            end: dateStringToEndOfDay(maxDateStr),
          }
        : {
            end: dateStringToEndOfDay(maxDateStr),
          },
    [maxDateStr, minDateStr],
  );
  const willExtendOpenedOn =
    kind !== 'refund' && ledger !== null && occurredOn < ledger.openedOn;

  // Live preview computation
  useEffect(() => {
    const reqId = ++previewReqRef.current;

    if (!parsedAmount || !parsedAmount.ok) {
      setPreview(null);
      return;
    }
    if (kind === 'expense' && resolvedProjectId === undefined) {
      setPreview(null);
      return;
    }

    const compute = async (): Promise<ImpactPreview> => {
      if (config.type === 'createEntry') {
        if (kind === 'expense') {
          return store.previewSaveExpense({
            title: title.trim() || '预览',
            amountCents: parsedAmount.cents,
            projectId: resolvedProjectId ?? null,
            quantity,
            merchant,
            note,
            occurredOn,
            autoExtendOpenedOn: true,
          });
        }
        return store.previewSaveIncome({
          title: title.trim() || '预览',
          amountCents: parsedAmount.cents,
          merchant,
          note,
          occurredOn,
          autoExtendOpenedOn: true,
        });
      }
      if (config.type === 'createRefund') {
        return store.previewSaveRefund({
          refundOf: config.originalEntry.id,
          title: title.trim() || '预览',
          amountCents: parsedAmount.cents,
          note,
          occurredOn,
        });
      }
      return store.previewUpdateEntry({
        id: config.entry.id,
        title: title.trim() || config.entry.title,
        amountCents: parsedAmount.cents,
        projectId: kind === 'expense' ? resolvedProjectId ?? null : null,
        quantity: kind === 'expense' ? quantity : 1,
        merchant: kind === 'refund' ? null : merchant,
        note,
        occurredOn,
        autoExtendOpenedOn: kind !== 'refund',
      });
    };

    compute()
      .then(next => {
        if (reqId !== previewReqRef.current) return;
        setPreview(next);
        setValidationError(null);
      })
      .catch(err => {
        if (reqId !== previewReqRef.current) return;
        setPreview(null);
        setValidationError(getErrorMessage(err));
      });
  }, [
    config,
    kind,
    merchant,
    note,
    occurredOn,
    parsedAmount,
    quantity,
    resolvedProjectId,
    revision,
    store,
    title,
  ]);

  const validateAndPreview = useCallback(async (): Promise<{
    cents: number;
    cleanTitle: string;
    freshPreview: ImpactPreview;
    checkedRevision: number;
  } | null> => {
    const cleanTitle = title.trim();
    if (cleanTitle.length === 0) {
      setValidationError(
        kind === 'expense'
          ? '请填写物品或费用名称'
          : kind === 'income'
            ? '请填写收入来源'
            : '请填写退款说明',
      );
      return null;
    }
    const parsed = parseMoneyToCents(amountRaw, { allowZero: false });
    if (!parsed.ok) {
      setValidationError(parsed.error);
      return null;
    }
    if (kind === 'expense' && resolvedProjectId === undefined) {
      setValidationError('请选择所属项目或“非项目”');
      return null;
    }

    const checkedRevision = store.getRevision();
    let freshPreview: ImpactPreview;
    if (config.type === 'createEntry') {
      freshPreview =
        kind === 'expense'
          ? await store.previewSaveExpense({
              title: cleanTitle,
              amountCents: parsed.cents,
              projectId: resolvedProjectId ?? null,
              quantity,
              merchant,
              note,
              occurredOn,
              autoExtendOpenedOn: true,
            })
          : await store.previewSaveIncome({
              title: cleanTitle,
              amountCents: parsed.cents,
              merchant,
              note,
              occurredOn,
              autoExtendOpenedOn: true,
            });
    } else if (config.type === 'createRefund') {
      freshPreview = await store.previewSaveRefund({
        refundOf: config.originalEntry.id,
        title: cleanTitle,
        amountCents: parsed.cents,
        note,
        occurredOn,
      });
    } else {
      freshPreview = await store.previewUpdateEntry({
        id: config.entry.id,
        title: cleanTitle,
        amountCents: parsed.cents,
        projectId: kind === 'expense' ? resolvedProjectId ?? null : null,
        quantity: kind === 'expense' ? quantity : 1,
        merchant: kind === 'refund' ? null : merchant,
        note,
        occurredOn,
        autoExtendOpenedOn: kind !== 'refund',
      });
    }

    return { cents: parsed.cents, cleanTitle, freshPreview, checkedRevision };
  }, [
    amountRaw,
    config,
    kind,
    merchant,
    note,
    occurredOn,
    quantity,
    resolvedProjectId,
    store,
    title,
  ]);

  const commitWrite = useCallback(
    async (cents: number, cleanTitle: string) => {
      if (config.type === 'createEntry') {
        if (kind === 'expense') {
          await store.saveExpense({
            id: config.draftId,
            title: cleanTitle,
            amountCents: cents,
            projectId: resolvedProjectId ?? null,
            quantity,
            merchant,
            note,
            occurredOn,
            autoExtendOpenedOn: true,
          });
        } else {
          await store.saveIncome({
            id: config.draftId,
            title: cleanTitle,
            amountCents: cents,
            merchant,
            note,
            occurredOn,
            autoExtendOpenedOn: true,
          });
        }
      } else if (config.type === 'createRefund') {
        await store.saveRefund({
          id: config.draftId,
          refundOf: config.originalEntry.id,
          title: cleanTitle,
          amountCents: cents,
          note,
          occurredOn,
        });
      } else {
        await store.updateEntry({
          id: config.entry.id,
          title: cleanTitle,
          amountCents: cents,
          projectId: kind === 'expense' ? resolvedProjectId ?? null : null,
          quantity: kind === 'expense' ? quantity : 1,
          merchant: kind === 'refund' ? null : merchant,
          note,
          occurredOn,
          autoExtendOpenedOn: kind !== 'refund',
        });
      }
    },
    [config, kind, merchant, note, occurredOn, quantity, resolvedProjectId, store],
  );

  const handleSavePress = useCallback(async () => {
    if (submitting) return;
    setValidationError(null);
    setSubmitting(true);
    try {
      const checked = await validateAndPreview();
      if (!checked) return;

      if (checked.freshPreview.requiresConfirmation) {
        setPendingWarning({
          preview: checked.freshPreview,
          checkedRevision: checked.checkedRevision,
        });
        return;
      }

      await commitWrite(checked.cents, checked.cleanTitle);
      onClose();
    } catch (err) {
      setValidationError(getErrorMessage(err, '保存失败，请检查输入后重试'));
    } finally {
      setSubmitting(false);
    }
  }, [commitWrite, onClose, submitting, validateAndPreview]);

  const handleConfirmWarningSave = useCallback(async () => {
    if (!pendingWarning || submitting) return;
    const expectedRevision = pendingWarning.checkedRevision;
    setSubmitting(true);
    try {
      const checked = await validateAndPreview();
      if (!checked) {
        setPendingWarning(null);
        return;
      }
      // If ledger data changed while the warning dialog was open, re-show updated preview
      if (checked.checkedRevision !== expectedRevision) {
        setPendingWarning({
          preview: checked.freshPreview,
          checkedRevision: checked.checkedRevision,
        });
        return;
      }

      await commitWrite(checked.cents, checked.cleanTitle);
      setPendingWarning(null);
      onClose();
    } catch (err) {
      setPendingWarning(null);
      setValidationError(getErrorMessage(err, '保存失败，请检查输入后重试'));
    } finally {
      setSubmitting(false);
    }
  }, [commitWrite, onClose, pendingWarning, submitting, validateAndPreview]);

  const handleCancelPress = useCallback(() => {
    if (submitting) return;
    if (isDirty) {
      setDiscardDialogOpen(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose, submitting]);

  const sheetTitle =
    config.type === 'createRefund'
      ? '登记退款'
      : config.type === 'editEntry'
        ? kind === 'expense'
          ? '编辑支出'
          : kind === 'income'
            ? '编辑收入'
            : '编辑退款'
        : '记一笔';

  const amountLabel =
    kind === 'expense' ? '实付总额' : kind === 'income' ? '实收金额' : '退款金额';
  const titleLabel =
    kind === 'expense' ? '名称' : kind === 'income' ? '收入来源' : '退款说明';
  const titlePlaceholder =
    kind === 'expense'
      ? '如 显示器支架、运费'
      : kind === 'income'
        ? '如 项目回款、工资'
        : '如 部分退款、退货退款';

  const avgUnitPrice =
    kind === 'expense' && parsedAmount?.ok
      ? formatUnitPrice(parsedAmount.cents, quantity)
      : null;

  const warningMessage = pendingWarning
    ? [
        ...pendingWarning.preview.warnings.map(w => `• ${w.message}`),
        '',
        `记后资金余额：${formatCents(pendingWarning.preview.projectedBalanceCents)}`,
        '如该笔交易已真实发生，仍可据实保存。',
      ].join('\n')
    : '';

  return (
    <NavigationStack>
      <Alert
        title="超出预算或余额提示"
        isPresented={pendingWarning !== null}
        onIsPresentedChange={open => {
          if (!open && !submitting) setPendingWarning(null);
        }}>
        <Alert.Trigger>
          <ConfirmationDialog
            title="放弃未保存的更改？"
            titleVisibility="visible"
            isPresented={discardDialogOpen}
            onIsPresentedChange={setDiscardDialogOpen}>
            <ConfirmationDialog.Trigger>
              <Toolbar
                modifiers={[
                  navigationTitle(sheetTitle),
                  navigationBarTitleDisplayMode('inline'),
                ]}>
                <Form>
                  {config.type === 'createEntry' ? (
                    <Section>
                      <Picker
                        label="记录类型"
                        selection={kind}
                        onSelectionChange={val => {
                          if (val === 'expense' || val === 'income') {
                            setKind(val);
                            setValidationError(null);
                          }
                        }}
                        modifiers={[pickerStyle('segmented')]}>
                        <Text modifiers={[tag('expense')]}>支出</Text>
                        <Text modifiers={[tag('income')]}>收入</Text>
                      </Picker>
                    </Section>
                  ) : null}

                  {config.type === 'createRefund' ? (
                    <Section title="关联原支出">
                      <LabeledContent label="原支出名称">
                        <Text>{config.originalEntry.title}</Text>
                      </LabeledContent>
                      <LabeledContent label="原实付 / 剩余可退">
                        <Text modifiers={[monospacedDigit()]}>
                          {formatCents(config.originalEntry.amountCents)} /{' '}
                          {formatCents(config.refundableRemainingCents)}
                        </Text>
                      </LabeledContent>
                    </Section>
                  ) : null}

                  <Section
                    footer={
                      kind === 'expense' ? (
                        <Text>
                          实付总额请填写实际支付的总金额（已包含优惠或一起付的费用），不会再乘数量。
                        </Text>
                      ) : kind === 'income' ? (
                        <Text>首版收入统一归入共享资金，不增加单个项目预算。</Text>
                      ) : (
                        <Text>按实际到账日期计入共享资金，并自动冲减原支出所属项目成本。</Text>
                      )
                    }>
                    <LabeledContent label={titleLabel}>
                      <TextField
                        text={titleNativeState}
                        placeholder={titlePlaceholder}
                        autoFocus={config.type === 'createEntry'}
                        onTextChange={val => {
                          setTitle(val);
                          setValidationError(null);
                        }}
                        modifiers={[
                          submitLabel('next'),
                          onSubmit(() => {
                            void amountFieldRef.current?.focus();
                          }),
                        ]}
                      />
                    </LabeledContent>

                    <LabeledContent label={amountLabel}>
                      <TextField
                        ref={amountFieldRef}
                        text={amountNativeState}
                        placeholder="0.00"
                        onTextChange={val => {
                          setAmountRaw(val);
                          setValidationError(null);
                        }}
                        modifiers={[keyboardType('decimal-pad'), submitLabel('done')]}
                      />
                    </LabeledContent>

                    {kind === 'expense' ? (
                      <Picker
                        label="所属项目"
                        selection={projectChoice}
                        onSelectionChange={val => {
                          if (typeof val === 'string') {
                            setProjectChoice(val);
                            setValidationError(null);
                          }
                        }}
                        modifiers={[pickerStyle('menu')]}>
                        {projectChoice === PROJECT_UNSET ? (
                          <Text modifiers={[tag(PROJECT_UNSET)]}>请选择项目或非项目</Text>
                        ) : null}
                        <Text modifiers={[tag(PROJECT_NONE)]}>非项目（仅计入总账）</Text>
                        {selectableProjects.map(p => (
                          <Text key={p.id} modifiers={[tag(p.id)]}>
                            {p.archivedAt !== null ? `${p.name}（已归档）` : p.name}
                          </Text>
                        ))}
                      </Picker>
                    ) : null}

                    <DatePicker
                      title={kind === 'expense' ? '付款日期' : '到账日期'}
                      selection={selectedDate}
                      range={datePickerRange}
                      displayedComponents={['date']}
                      onDateChange={d => {
                        setOccurredOn(localDateToDateString(d));
                        setValidationError(null);
                      }}
                    />

                    {willExtendOpenedOn && ledger ? (
                      <Text
                        modifiers={[
                          font({ textStyle: 'footnote' }),
                          foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                        ]}>
                        该日期早于当前开户日（{ledger.openedOn}），保存时将自动把开户日同步提前至 {occurredOn}。
                      </Text>
                    ) : null}

                    {validationError ? (
                      <HStack spacing={6}>
                        <Image
                          systemName="exclamationmark.circle.fill"
                          modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                        />
                        <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                          {validationError}
                        </Text>
                      </HStack>
                    ) : null}
                  </Section>

                  <Section>
                    <DisclosureGroup
                      label="更多信息"
                      isExpanded={moreExpanded}
                      onIsExpandedChange={setMoreExpanded}>
                      {kind === 'expense' ? (
                        <>
                          <Stepper
                            label={`数量：${quantity} 件`}
                            value={quantity}
                            min={1}
                            max={999}
                            step={1}
                            onValueChange={setQuantity}
                          />
                          {avgUnitPrice ? (
                            <LabeledContent label="折合均价（仅展示）">
                              <Text
                                modifiers={[
                                  monospacedDigit(),
                                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                                ]}>
                                {avgUnitPrice}
                              </Text>
                            </LabeledContent>
                          ) : null}
                        </>
                      ) : null}

                      {kind !== 'refund' ? (
                        <LabeledContent label={kind === 'income' ? '付款方' : '商家'}>
                          <TextField
                            text={merchantNativeState}
                            placeholder="选填"
                            onTextChange={setMerchant}
                          />
                        </LabeledContent>
                      ) : null}

                      <VStack alignment="leading" spacing={4}>
                        <Text
                          modifiers={[
                            font({ textStyle: 'footnote' }),
                            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                          ]}>
                          备注（选填）
                        </Text>
                        <TextField
                          text={noteNativeState}
                          placeholder="补充型号、规格或退款原因"
                          axis="vertical"
                          onTextChange={setNote}
                          modifiers={[lineLimit({ min: 2, max: 4 })]}
                        />
                      </VStack>
                    </DisclosureGroup>
                  </Section>

                  {preview ? (
                    <Section title="保存后的结果">
                      <ImpactSummaryRows preview={preview} />
                    </Section>
                  ) : null}
                </Form>

                <Toolbar.Content>
                  <ToolbarItem placement="topBarLeading">
                    <Button
                      label="取消"
                      role="cancel"
                      onPress={handleCancelPress}
                      modifiers={[disabled(submitting)]}
                    />
                  </ToolbarItem>
                  <ToolbarItem placement="confirmationAction">
                    <Button
                      label={submitting ? '保存中…' : '保存'}
                      onPress={() => void handleSavePress()}
                      modifiers={[disabled(submitting)]}
                    />
                  </ToolbarItem>
                </Toolbar.Content>
              </Toolbar>
            </ConfirmationDialog.Trigger>
            <ConfirmationDialog.Actions>
              <Button label="放弃更改" role="destructive" onPress={onClose} />
              <Button
                label="继续编辑"
                role="cancel"
                onPress={() => setDiscardDialogOpen(false)}
              />
            </ConfirmationDialog.Actions>
            <ConfirmationDialog.Message>
              <Text>关闭面板后，当前填写的内容将不会被保存。</Text>
            </ConfirmationDialog.Message>
          </ConfirmationDialog>
        </Alert.Trigger>
        <Alert.Actions>
          <Button
            label="返回修改"
            role="cancel"
            onPress={() => setPendingWarning(null)}
          />
          <Button
            label="继续保存"
            onPress={() => void handleConfirmWarningSave()}
          />
        </Alert.Actions>
        <Alert.Message>
          <Text>{warningMessage}</Text>
        </Alert.Message>
      </Alert>
    </NavigationStack>
  );
}
