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
  multilineTextAlignment,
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
  CURRENCIES,
  type CurrencyCode,
  DEFAULT_CURRENCY,
  formatCurrencyPickerLabel,
  getCurrencyMeta,
  getSuggestedExchangeRate,
  isSupportedCurrency,
} from '../ledger/currencies';
import {
  dateStringToEndOfDay,
  dateStringToLocalDate,
  dateStringToStartOfDay,
  getTodayDateString,
  localDateToDateString,
} from '../ledger/dates';
import {
  centsToEditableString,
  convertCentsWithRate,
  formatCents,
  formatUnitPrice,
  parseExchangeRate,
  parseMoneyToCents,
} from '../ledger/money';
import {
  type EntryKind,
  type ForeignCurrencyFields,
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
  baseCurrency?: CurrencyCode;
  config: EntrySheetConfig;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
};

export function EntrySheetContent({
  store,
  baseCurrency = DEFAULT_CURRENCY,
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

  // Determine whether editEntry or full-amount createRefund starts in a foreign currency
  const initialCurrencySetup = useMemo<{
    currency: CurrencyCode;
    amountStr: string;
    rateStr: string;
  }>(() => {
    if (config.type === 'editEntry') {
      const e = config.entry;
      if (
        e.originalCurrency &&
        e.originalCurrency !== baseCurrency &&
        e.originalAmountCents !== null &&
        e.exchangeRate
      ) {
        return {
          currency: e.originalCurrency,
          amountStr: centsToEditableString(e.originalAmountCents),
          rateStr: e.exchangeRate,
        };
      }
      return {
        currency: baseCurrency,
        amountStr: centsToEditableString(e.amountCents),
        rateStr: '1',
      };
    }

    if (config.type === 'createRefund') {
      const orig = config.originalEntry;
      if (
        config.refundableRemainingCents === orig.amountCents &&
        orig.originalCurrency &&
        orig.originalCurrency !== baseCurrency &&
        orig.originalAmountCents !== null &&
        orig.exchangeRate
      ) {
        const parsedRate = parseExchangeRate(orig.exchangeRate);
        const converted = parsedRate.ok
          ? convertCentsWithRate(orig.originalAmountCents, parsedRate.micros)
          : null;
        if (converted?.ok && converted.cents <= config.refundableRemainingCents) {
          return {
            currency: orig.originalCurrency,
            amountStr: centsToEditableString(orig.originalAmountCents),
            rateStr: orig.exchangeRate,
          };
        }
      }
      return {
        currency: baseCurrency,
        amountStr: centsToEditableString(config.refundableRemainingCents),
        rateStr: '1',
      };
    }

    if (config.type === 'createEntry' && config.duplicateFrom) {
      const src = config.duplicateFrom;
      if (
        src.originalCurrency &&
        src.originalCurrency !== baseCurrency &&
        src.originalAmountCents !== null &&
        src.exchangeRate
      ) {
        return {
          currency: src.originalCurrency,
          amountStr: centsToEditableString(src.originalAmountCents),
          rateStr: src.exchangeRate,
        };
      }
      return {
        currency: baseCurrency,
        amountStr: centsToEditableString(src.amountCents),
        rateStr: '1',
      };
    }

    return {
      currency: baseCurrency,
      amountStr: '',
      rateStr: '1',
    };
  }, [baseCurrency, config]);

  const initialCurrency = initialCurrencySetup.currency;
  const initialAmountStr = initialCurrencySetup.amountStr;
  const initialExchangeRateStr = initialCurrencySetup.rateStr;

  const initialTitleStr =
    config.type === 'createRefund'
      ? `${config.originalEntry.title}退款`
      : config.type === 'editEntry'
        ? config.entry.title
        : config.duplicateFrom
          ? config.duplicateFrom.title
          : '';

  const initialProjectChoice =
    config.type === 'createEntry'
      ? config.duplicateFrom
        ? config.duplicateFrom.projectId === null
          ? PROJECT_NONE
          : config.duplicateFrom.effectiveProjectArchived
            ? PROJECT_UNSET
            : config.duplicateFrom.projectId
        : config.prefillProjectId ?? PROJECT_UNSET
      : config.type === 'editEntry'
        ? config.entry.projectId ?? PROJECT_NONE
        : PROJECT_NONE;

  const initialDateStr =
    config.type === 'editEntry' ? config.entry.occurredOn : todayStr;

  const initialQuantity =
    config.type === 'editEntry'
      ? config.entry.quantity
      : config.type === 'createEntry' && config.duplicateFrom
        ? config.duplicateFrom.quantity
        : 1;
  const initialMerchant =
    config.type === 'editEntry'
      ? config.entry.merchant ?? ''
      : config.type === 'createEntry' && config.duplicateFrom
        ? config.duplicateFrom.merchant ?? ''
        : '';
  const initialNote =
    config.type === 'editEntry'
      ? config.entry.note ?? ''
      : config.type === 'createEntry' && config.duplicateFrom
        ? config.duplicateFrom.note ?? ''
        : '';

  const amountNativeState = useNativeState(initialAmountStr);
  const exchangeRateNativeState = useNativeState(initialExchangeRateStr);
  const titleNativeState = useNativeState(initialTitleStr);
  const merchantNativeState = useNativeState(initialMerchant);
  const noteNativeState = useNativeState(initialNote);

  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(initialCurrency);
  const [amountRaw, setAmountRaw] = useState(initialAmountStr);
  const [exchangeRateRaw, setExchangeRateRaw] = useState(initialExchangeRateStr);
  const [title, setTitle] = useState(initialTitleStr);
  const [projectChoice, setProjectChoice] = useState(initialProjectChoice);
  const [occurredOn, setOccurredOn] = useState(initialDateStr);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [merchant, setMerchant] = useState(initialMerchant);
  const [note, setNote] = useState(initialNote);
  const [moreExpanded, setMoreExpanded] = useState(
    (config.type === 'editEntry' || (config.type === 'createEntry' && Boolean(config.duplicateFrom))) &&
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

  const activeBaseCurrency = ledger?.currency ?? baseCurrency;
  const isForeignCurrency = selectedCurrency !== activeBaseCurrency;

  const isDirty = useMemo(() => {
    return (
      kind !== initialKind ||
      selectedCurrency !== initialCurrency ||
      amountRaw !== initialAmountStr ||
      (isForeignCurrency && exchangeRateRaw !== initialExchangeRateStr) ||
      title !== initialTitleStr ||
      projectChoice !== initialProjectChoice ||
      occurredOn !== initialDateStr ||
      quantity !== initialQuantity ||
      merchant !== initialMerchant ||
      note !== initialNote
    );
  }, [
    amountRaw,
    exchangeRateRaw,
    initialAmountStr,
    initialCurrency,
    initialDateStr,
    initialExchangeRateStr,
    initialKind,
    initialMerchant,
    initialNote,
    initialProjectChoice,
    initialQuantity,
    initialTitleStr,
    isForeignCurrency,
    kind,
    merchant,
    note,
    occurredOn,
    projectChoice,
    quantity,
    selectedCurrency,
    title,
  ]);

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const handleCurrencyChange = useCallback(
    (nextCurrency: CurrencyCode) => {
      if (nextCurrency === selectedCurrency) return;
      setSelectedCurrency(nextCurrency);
      setValidationError(null);
      if (nextCurrency === activeBaseCurrency) {
        setExchangeRateRaw('1');
        exchangeRateNativeState.set('1');
      } else {
        const preservedRate =
          config.type === 'editEntry' &&
          config.entry.originalCurrency === nextCurrency &&
          config.entry.exchangeRate
            ? config.entry.exchangeRate
            : config.type === 'createRefund' &&
                config.originalEntry.originalCurrency === nextCurrency &&
                config.originalEntry.exchangeRate
              ? config.originalEntry.exchangeRate
              : getSuggestedExchangeRate(nextCurrency, activeBaseCurrency);
        setExchangeRateRaw(preservedRate);
        exchangeRateNativeState.set(preservedRate);
      }
    },
    [activeBaseCurrency, config, exchangeRateNativeState, selectedCurrency],
  );

  const parsedInputAmount = useMemo(
    () =>
      amountRaw.trim().length > 0
        ? parseMoneyToCents(amountRaw, { allowZero: false, currency: selectedCurrency })
        : null,
    [amountRaw, selectedCurrency],
  );

  const parsedExchangeRate = useMemo(
    () => (isForeignCurrency ? parseExchangeRate(exchangeRateRaw) : null),
    [exchangeRateRaw, isForeignCurrency],
  );

  const convertedBaseAmount = useMemo(() => {
    if (!parsedInputAmount || !parsedInputAmount.ok) return null;
    if (!isForeignCurrency) return parsedInputAmount;
    if (!parsedExchangeRate || !parsedExchangeRate.ok) return null;
    return convertCentsWithRate(parsedInputAmount.cents, parsedExchangeRate.micros);
  }, [isForeignCurrency, parsedExchangeRate, parsedInputAmount]);

  const resolvedForeignFields = useMemo<ForeignCurrencyFields>(() => {
    if (!isForeignCurrency) {
      return {
        originalCurrency: null,
        originalAmountCents: null,
        exchangeRate: null,
      };
    }
    if (!parsedInputAmount?.ok || !parsedExchangeRate?.ok) {
      return {
        originalCurrency: null,
        originalAmountCents: null,
        exchangeRate: null,
      };
    }
    return {
      originalCurrency: selectedCurrency,
      originalAmountCents: parsedInputAmount.cents,
      exchangeRate: parsedExchangeRate.normalized,
    };
  }, [isForeignCurrency, parsedExchangeRate, parsedInputAmount, selectedCurrency]);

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

    if (!convertedBaseAmount || !convertedBaseAmount.ok) {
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
            amountCents: convertedBaseAmount.cents,
            projectId: resolvedProjectId ?? null,
            quantity,
            merchant,
            note,
            occurredOn,
            autoExtendOpenedOn: true,
            ...resolvedForeignFields,
          });
        }
        return store.previewSaveIncome({
          title: title.trim() || '预览',
          amountCents: convertedBaseAmount.cents,
          merchant,
          note,
          occurredOn,
          autoExtendOpenedOn: true,
          ...resolvedForeignFields,
        });
      }
      if (config.type === 'createRefund') {
        return store.previewSaveRefund({
          refundOf: config.originalEntry.id,
          title: title.trim() || '预览',
          amountCents: convertedBaseAmount.cents,
          note,
          occurredOn,
          ...resolvedForeignFields,
        });
      }
      return store.previewUpdateEntry({
        id: config.entry.id,
        title: title.trim() || config.entry.title,
        amountCents: convertedBaseAmount.cents,
        projectId: kind === 'expense' ? resolvedProjectId ?? null : null,
        quantity: kind === 'expense' ? quantity : 1,
        merchant: kind === 'refund' ? null : merchant,
        note,
        occurredOn,
        autoExtendOpenedOn: kind !== 'refund',
        ...resolvedForeignFields,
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
    convertedBaseAmount,
    kind,
    merchant,
    note,
    occurredOn,
    quantity,
    resolvedForeignFields,
    resolvedProjectId,
    revision,
    store,
    title,
  ]);

  const validateAndPreview = useCallback(async (): Promise<{
    cents: number;
    cleanTitle: string;
    foreign: ForeignCurrencyFields;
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
    const parsedInput = parseMoneyToCents(amountRaw, {
      allowZero: false,
      currency: selectedCurrency,
    });
    if (!parsedInput.ok) {
      setValidationError(parsedInput.error);
      return null;
    }

    let baseCents = parsedInput.cents;
    let foreign: ForeignCurrencyFields = {
      originalCurrency: null,
      originalAmountCents: null,
      exchangeRate: null,
    };

    if (isForeignCurrency) {
      const rateRes = parseExchangeRate(exchangeRateRaw);
      if (!rateRes.ok) {
        setValidationError(rateRes.error);
        return null;
      }
      const convRes = convertCentsWithRate(parsedInput.cents, rateRes.micros);
      if (!convRes.ok) {
        setValidationError(convRes.error);
        return null;
      }
      baseCents = convRes.cents;
      foreign = {
        originalCurrency: selectedCurrency,
        originalAmountCents: parsedInput.cents,
        exchangeRate: rateRes.normalized,
      };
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
              amountCents: baseCents,
              projectId: resolvedProjectId ?? null,
              quantity,
              merchant,
              note,
              occurredOn,
              autoExtendOpenedOn: true,
              ...foreign,
            })
          : await store.previewSaveIncome({
              title: cleanTitle,
              amountCents: baseCents,
              merchant,
              note,
              occurredOn,
              autoExtendOpenedOn: true,
              ...foreign,
            });
    } else if (config.type === 'createRefund') {
      freshPreview = await store.previewSaveRefund({
        refundOf: config.originalEntry.id,
        title: cleanTitle,
        amountCents: baseCents,
        note,
        occurredOn,
        ...foreign,
      });
    } else {
      freshPreview = await store.previewUpdateEntry({
        id: config.entry.id,
        title: cleanTitle,
        amountCents: baseCents,
        projectId: kind === 'expense' ? resolvedProjectId ?? null : null,
        quantity: kind === 'expense' ? quantity : 1,
        merchant: kind === 'refund' ? null : merchant,
        note,
        occurredOn,
        autoExtendOpenedOn: kind !== 'refund',
        ...foreign,
      });
    }

    return { cents: baseCents, cleanTitle, foreign, freshPreview, checkedRevision };
  }, [
    amountRaw,
    config,
    exchangeRateRaw,
    isForeignCurrency,
    kind,
    merchant,
    note,
    occurredOn,
    quantity,
    resolvedProjectId,
    selectedCurrency,
    store,
    title,
  ]);

  const commitWrite = useCallback(
    async (cents: number, cleanTitle: string, foreign: ForeignCurrencyFields) => {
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
            ...foreign,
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
            ...foreign,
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
          ...foreign,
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
          ...foreign,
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

      await commitWrite(checked.cents, checked.cleanTitle, checked.foreign);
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

      await commitWrite(checked.cents, checked.cleanTitle, checked.foreign);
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
        : config.duplicateFrom
          ? '再来一笔'
          : '记一笔';

  const selectedCurrencyMeta = getCurrencyMeta(selectedCurrency);
  const baseCurrencyMeta = getCurrencyMeta(activeBaseCurrency);

  const amountLabel = isForeignCurrency
    ? `原币金额（${selectedCurrency}）`
    : kind === 'refund'
      ? '退款金额'
      : '金额';
  const amountPlaceholder =
    selectedCurrencyMeta.displayDecimals === 0 ? '例如 5000' : '0.00';
  const titleLabel =
    kind === 'expense' ? '名称' : kind === 'income' ? '收入来源' : '退款说明';
  const titlePlaceholder =
    kind === 'expense'
      ? '如 显示器支架、运费'
      : kind === 'income'
        ? '如 项目回款、工资'
        : '如 部分退款、退货退款';

  const avgUnitPrice =
    kind === 'expense' && convertedBaseAmount?.ok
      ? formatUnitPrice(convertedBaseAmount.cents, quantity, activeBaseCurrency)
      : null;

  const warningMessage = pendingWarning
    ? [
        ...pendingWarning.preview.warnings.map(w => `• ${w.message}`),
        '',
        `记后资金余额：${formatCents(pendingWarning.preview.projectedBalanceCents, pendingWarning.preview.currency)}`,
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
                          {formatCents(config.originalEntry.amountCents, activeBaseCurrency)} /{' '}
                          {formatCents(config.refundableRemainingCents, activeBaseCurrency)}
                        </Text>
                      </LabeledContent>
                      {config.originalEntry.originalCurrency &&
                      config.originalEntry.originalAmountCents !== null &&
                      config.originalEntry.exchangeRate ? (
                        <LabeledContent label="原单外币">
                          <Text
                            modifiers={[
                              monospacedDigit(),
                              foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                            ]}>
                            {formatCents(
                              config.originalEntry.originalAmountCents,
                              config.originalEntry.originalCurrency,
                            )}{' '}
                            · 汇率 {config.originalEntry.exchangeRate}
                          </Text>
                        </LabeledContent>
                      ) : null}
                    </Section>
                  ) : null}

                  <Section
                    footer={
                      isForeignCurrency ? (
                        <Text>
                          参考汇率仅作默认预填，可按银行或卡组织实际结算汇率修改；余额与项目预算统一按{baseCurrencyMeta.name}（{activeBaseCurrency}）入账并保留原币明细。
                        </Text>
                      ) : kind === 'expense' ? (
                        <Text>
                          金额请填写实际支付的总额（已包含优惠或一起付的费用），不会再乘数量。
                        </Text>
                      ) : kind === 'income' ? (
                        <Text>收入统一归入共享资金，不增加单个项目预算。</Text>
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
                          multilineTextAlignment('trailing'),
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
                        placeholder={amountPlaceholder}
                        onTextChange={val => {
                          setAmountRaw(val);
                          setValidationError(null);
                        }}
                        modifiers={[
                          multilineTextAlignment('trailing'),
                          keyboardType('decimal-pad'),
                          submitLabel('done'),
                        ]}
                      />
                    </LabeledContent>

                    <Picker
                      label="币种"
                      selection={selectedCurrency}
                      onSelectionChange={val => {
                        if (isSupportedCurrency(val)) {
                          handleCurrencyChange(val);
                        }
                      }}
                      modifiers={[pickerStyle('menu')]}>
                      {CURRENCIES.map(item => (
                        <Text key={item.code} modifiers={[tag(item.code)]}>
                          {formatCurrencyPickerLabel(item.code)}
                        </Text>
                      ))}
                    </Picker>

                    {isForeignCurrency ? (
                      <>
                        <LabeledContent
                          label={`汇率（1 ${selectedCurrency}→${activeBaseCurrency}）`}>
                          <TextField
                            text={exchangeRateNativeState}
                            placeholder="例如 7.25"
                            onTextChange={val => {
                              setExchangeRateRaw(val);
                              setValidationError(null);
                            }}
                            modifiers={[
                              multilineTextAlignment('trailing'),
                              keyboardType('decimal-pad'),
                              submitLabel('done'),
                            ]}
                          />
                        </LabeledContent>

                        <LabeledContent label={`折合${baseCurrencyMeta.name}（入账）`}>
                          {convertedBaseAmount?.ok ? (
                            <Text
                              modifiers={[
                                font({ textStyle: 'body', weight: 'semibold' }),
                                monospacedDigit(),
                              ]}>
                              {formatCents(convertedBaseAmount.cents, activeBaseCurrency)}
                            </Text>
                          ) : (
                            <Text
                              modifiers={[
                                font({ textStyle: 'footnote' }),
                                foregroundStyle(
                                  parsedExchangeRate && !parsedExchangeRate.ok
                                    ? 'red'
                                    : { type: 'hierarchical', style: 'secondary' },
                                ),
                              ]}>
                              {parsedExchangeRate && !parsedExchangeRate.ok
                                ? parsedExchangeRate.error
                                : convertedBaseAmount && !convertedBaseAmount.ok
                                  ? convertedBaseAmount.error
                                  : '输入原币金额后自动折算'}
                            </Text>
                          )}
                        </LabeledContent>
                      </>
                    ) : null}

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
                            modifiers={[multilineTextAlignment('trailing')]}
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
                    <ConfirmationDialog
                      title="放弃未保存的更改？"
                      titleVisibility="visible"
                      isPresented={discardDialogOpen}
                      onIsPresentedChange={setDiscardDialogOpen}>
                      <ConfirmationDialog.Trigger>
                        <Button
                          label="取消"
                          role="cancel"
                          onPress={handleCancelPress}
                          modifiers={[disabled(submitting)]}
                        />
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
