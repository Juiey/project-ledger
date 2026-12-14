import {
  Alert,
  BottomSheet,
  Button,
  DatePicker,
  Form,
  Group,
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
  VStack,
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
  padding,
  pickerStyle,
  presentationDetents,
  presentationDragIndicator,
  submitLabel,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useMemo, useState } from 'react';

import { pickAndValidateBackupFile, restoreBackupWithSnapshot } from '../../backup/backup';
import { type LedgerStore } from '../../db/ledger-store';
import { generateDraftId } from '../../db/runtime';
import {
  CURRENCIES,
  type CurrencyCode,
  DEFAULT_CURRENCY,
  formatCurrencyPickerLabel,
  formatCurrencyShortLabel,
  isSupportedCurrency,
} from '../../ledger/currencies';
import {
  dateStringToEndOfDay,
  dateStringToLocalDate,
  formatTimestampLocal,
  getTodayDateString,
  localDateToDateString,
} from '../../ledger/dates';
import { formatCents, parseMoneyToCents } from '../../ledger/money';
import { type LedgerConfig, type ValidatedBackupSummary } from '../../ledger/types';
import { getErrorMessage } from '../shared/useLedgerData';

type OnboardingFlowProps = {
  store: LedgerStore;
  onComplete: (options?: { initialProjectId?: string }) => void;
};

export function OnboardingFlow({ store, onComplete }: OnboardingFlowProps) {
  const todayStr = useMemo(() => getTodayDateString(), []);
  const openingDateRange = useMemo(
    () => ({ end: dateStringToEndOfDay(todayStr) }),
    [todayStr],
  );

  const [step, setStep] = useState<'opening' | 'firstProject'>('opening');
  const [createdLedger, setCreatedLedger] = useState<LedgerConfig | null>(null);

  // Step 1: opening funds
  const openingAmountState = useNativeState('');
  const [openingRaw, setOpeningRaw] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [openedOn, setOpenedOn] = useState(todayStr);
  const selectedOpenedDate = useMemo(() => dateStringToLocalDate(openedOn), [openedOn]);
  const [openingError, setOpeningError] = useState<string | null>(null);
  const [submittingOpening, setSubmittingOpening] = useState(false);

  // Step 2: optional first project
  const projectNameState = useNativeState('');
  const projectBudgetState = useNativeState('');
  const [projectName, setProjectName] = useState('');
  const [projectBudgetRaw, setProjectBudgetRaw] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [submittingProject, setSubmittingProject] = useState(false);
  const [projectDraftId] = useState(() => generateDraftId());

  // Restore from backup on empty device
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    summary: ValidatedBackupSummary;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  const activeCurrency = createdLedger?.currency ?? currency;

  const parsedOpening = useMemo(
    () =>
      openingRaw.trim().length > 0
        ? parseMoneyToCents(openingRaw, { allowZero: true, currency })
        : null,
    [currency, openingRaw],
  );

  const parsedBudget = useMemo(
    () =>
      projectBudgetRaw.trim().length > 0
        ? parseMoneyToCents(projectBudgetRaw, { allowZero: false, currency: activeCurrency })
        : null,
    [activeCurrency, projectBudgetRaw],
  );

  const handleSaveOpening = useCallback(async () => {
    if (submittingOpening) return;
    const parsed = parseMoneyToCents(openingRaw, { allowZero: true, currency });
    if (!parsed.ok) {
      setOpeningError(parsed.error);
      return;
    }

    setOpeningError(null);
    setSubmittingOpening(true);
    try {
      const ledger = await store.initializeLedger({
        openingCents: parsed.cents,
        openedOn,
        currency,
      });
      setCreatedLedger(ledger);
      setStep('firstProject');
    } catch (err) {
      setOpeningError(getErrorMessage(err, '保存初始资金失败，请重试'));
    } finally {
      setSubmittingOpening(false);
    }
  }, [currency, openedOn, openingRaw, store, submittingOpening]);

  const handleCreateFirstProject = useCallback(async () => {
    if (submittingProject) return;
    const trimmedName = projectName.trim();
    if (trimmedName.length === 0) {
      setProjectError('请填写项目名称');
      return;
    }
    const parsed = parseMoneyToCents(projectBudgetRaw, {
      allowZero: false,
      currency: activeCurrency,
    });
    if (!parsed.ok) {
      setProjectError(parsed.error);
      return;
    }

    setProjectError(null);
    setSubmittingProject(true);
    try {
      const created = await store.createProject({
        id: projectDraftId,
        name: trimmedName,
        budgetCents: parsed.cents,
      });
      onComplete({ initialProjectId: created.id });
    } catch (err) {
      setProjectError(getErrorMessage(err, '创建项目失败，请重试'));
    } finally {
      setSubmittingProject(false);
    }
  }, [activeCurrency, onComplete, projectBudgetRaw, projectDraftId, projectName, store, submittingProject]);

  const handlePickBackup = useCallback(async () => {
    try {
      const res = await pickAndValidateBackupFile();
      if (!res.canceled) {
        setPendingBackup({ fileName: res.fileName, summary: res.summary });
      }
    } catch (err) {
      setAlertMessage(getErrorMessage(err, '读取备份文件失败'));
    }
  }, []);

  const handleConfirmRestore = useCallback(async () => {
    if (!pendingBackup || restoring) return;
    setRestoring(true);
    try {
      await restoreBackupWithSnapshot(store, pendingBackup.summary);
      setPendingBackup(null);
      onComplete();
    } catch (err) {
      setAlertMessage(getErrorMessage(err, '恢复备份失败'));
    } finally {
      setRestoring(false);
    }
  }, [onComplete, pendingBackup, restoring, store]);

  const mainContent = (
    <NavigationStack>
      {step === 'opening' ? (
        <Form
          modifiers={[
            navigationTitle('项目账本'),
            navigationBarTitleDisplayMode('large'),
          ]}>
          <Section
            title="开始时手里有多少钱？"
            footer={
              <Text>
                只填开始记账前现在可用的钱，默认人民币（可换主币种），允许输入 0。以后到账的钱请记作收入；单笔记账也支持选择外币并按汇率折算入账。
              </Text>
            }>
            <Picker
              label="记账主币种"
              selection={currency}
              onSelectionChange={val => {
                if (isSupportedCurrency(val)) {
                  setCurrency(val);
                  if (openingError) setOpeningError(null);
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
                text={openingAmountState}
                placeholder="例如 20000 或 0"
                autoFocus
                onTextChange={val => {
                  setOpeningRaw(val);
                  if (openingError) setOpeningError(null);
                }}
                modifiers={[keyboardType('decimal-pad'), submitLabel('done')]}
              />
            </LabeledContent>

            <DatePicker
              title="开户日期"
              selection={selectedOpenedDate}
              range={openingDateRange}
              displayedComponents={['date']}
              onDateChange={d => setOpenedOn(localDateToDateString(d))}
            />

            {openingError ? (
              <HStack spacing={6}>
                <Image
                  systemName="exclamationmark.circle.fill"
                  modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                />
                <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                  {openingError}
                </Text>
              </HStack>
            ) : parsedOpening?.ok ? (
              <LabeledContent label="确认金额">
                <Text
                  modifiers={[
                    font({ textStyle: 'body', weight: 'semibold' }),
                    monospacedDigit(),
                  ]}>
                  {formatCents(parsedOpening.cents, currency)}
                </Text>
              </LabeledContent>
            ) : null}
          </Section>

          <Section>
            <Button
              label={submittingOpening ? '正在保存…' : '保存并继续'}
              onPress={handleSaveOpening}
              modifiers={[
                buttonStyle('borderedProminent'),
                controlSize('large'),
                disabled(submittingOpening),
              ]}
            />
          </Section>

          <Section
            title="已有备份？"
            footer={<Text>换机或重装后，可以直接导入之前导出的 JSON 备份文件恢复账本。</Text>}>
            <Button
              label="从备份文件恢复"
              systemImage="square.and.arrow.down"
              onPress={handlePickBackup}
            />
          </Section>
        </Form>
      ) : (
        <Form
          modifiers={[
            navigationTitle('新建第一个项目'),
            navigationBarTitleDisplayMode('large'),
          ]}>
          <Section
            title="当前资金余额"
            footer={<Text>项目预算用于规划和追踪成本，创建项目不会扣除手里的资金余额。</Text>}>
            <VStack alignment="leading" spacing={4} modifiers={[padding({ vertical: 4 })]}>
              <Text
                modifiers={[
                  font({ textStyle: 'largeTitle', weight: 'bold' }),
                  monospacedDigit(),
                ]}>
                {formatCents(createdLedger?.openingCents ?? 0, activeCurrency)}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                开户日期 {createdLedger?.openedOn ?? openedOn} ·{' '}
                {formatCurrencyShortLabel(activeCurrency)}
              </Text>
            </VStack>
          </Section>

          <Section
            title="新建项目（可选）"
            footer={<Text>创建后会直接进入该项目详情，点右上角加号即可记第一笔购买。</Text>}>
            <LabeledContent label="项目名称">
              <TextField
                text={projectNameState}
                placeholder="例如 工作室改造"
                onTextChange={val => {
                  setProjectName(val);
                  if (projectError) setProjectError(null);
                }}
                modifiers={[submitLabel('next')]}
              />
            </LabeledContent>
            <LabeledContent label="项目预算">
              <TextField
                text={projectBudgetState}
                placeholder="大于 0，例如 6000"
                onTextChange={val => {
                  setProjectBudgetRaw(val);
                  if (projectError) setProjectError(null);
                }}
                modifiers={[keyboardType('decimal-pad'), submitLabel('done')]}
              />
            </LabeledContent>

            {projectError ? (
              <HStack spacing={6}>
                <Image
                  systemName="exclamationmark.circle.fill"
                  modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                />
                <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                  {projectError}
                </Text>
              </HStack>
            ) : parsedBudget?.ok ? (
              <LabeledContent label="预算金额">
                <Text
                  modifiers={[
                    font({ textStyle: 'body', weight: 'semibold' }),
                    monospacedDigit(),
                  ]}>
                  {formatCents(parsedBudget.cents, activeCurrency)}
                </Text>
              </LabeledContent>
            ) : null}
          </Section>

          <Section>
            <Button
              label={submittingProject ? '正在创建…' : '创建项目并进入'}
              onPress={handleCreateFirstProject}
              modifiers={[
                buttonStyle('borderedProminent'),
                controlSize('large'),
                disabled(submittingProject),
              ]}
            />
            <Button
              label="先跳过，直接进入账本"
              onPress={() => onComplete()}
              modifiers={[disabled(submittingProject)]}
            />
          </Section>
        </Form>
      )}
    </NavigationStack>
  );

  return (
    <Alert
      title="无法导入备份"
      isPresented={alertMessage !== null}
      onIsPresentedChange={open => {
        if (!open) setAlertMessage(null);
      }}>
      <Alert.Trigger>
        <BottomSheet
          isPresented={pendingBackup !== null}
          onIsPresentedChange={open => {
            if (!open && !restoring) setPendingBackup(null);
          }}
          anchor={mainContent}>
          <Group
            modifiers={[
              presentationDetents(['medium', 'large']),
              presentationDragIndicator('visible'),
            ]}>
            {pendingBackup ? (
              <NavigationStack>
                <Toolbar
                  modifiers={[
                    navigationTitle('确认恢复备份'),
                    navigationBarTitleDisplayMode('inline'),
                  ]}>
                  <Form>
                    <Section title="备份概览">
                      <LabeledContent label="文件">
                        <Text>{pendingBackup.fileName}</Text>
                      </LabeledContent>
                      <LabeledContent label="备份时间">
                        <Text modifiers={[monospacedDigit()]}>
                          {formatTimestampLocal(pendingBackup.summary.exportedAt)}
                        </Text>
                      </LabeledContent>
                      <LabeledContent label="项目数量">
                        <Text modifiers={[monospacedDigit()]}>
                          {pendingBackup.summary.projectCount} 个
                        </Text>
                      </LabeledContent>
                      <LabeledContent label="流水笔数">
                        <Text modifiers={[monospacedDigit()]}>
                          {pendingBackup.summary.entryCount} 笔
                        </Text>
                      </LabeledContent>
                      <LabeledContent label="记账币种">
                        <Text>{formatCurrencyPickerLabel(pendingBackup.summary.currency)}</Text>
                      </LabeledContent>
                      <LabeledContent label="预计资金余额">
                        <Text
                          modifiers={[
                            font({ textStyle: 'body', weight: 'semibold' }),
                            monospacedDigit(),
                          ]}>
                          {formatCents(
                            pendingBackup.summary.expectedBalanceCents,
                            pendingBackup.summary.currency,
                          )}
                        </Text>
                      </LabeledContent>
                    </Section>
                    <Section>
                      <Button
                        label={restoring ? '正在恢复…' : '恢复此备份并进入账本'}
                        onPress={handleConfirmRestore}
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
                        onPress={() => setPendingBackup(null)}
                        modifiers={[disabled(restoring)]}
                      />
                    </ToolbarItem>
                  </Toolbar.Content>
                </Toolbar>
              </NavigationStack>
            ) : null}
          </Group>
        </BottomSheet>
      </Alert.Trigger>
      <Alert.Actions>
        <Button label="知道了" role="cancel" onPress={() => setAlertMessage(null)} />
      </Alert.Actions>
      <Alert.Message>
        <Text>{alertMessage ?? ''}</Text>
      </Alert.Message>
    </Alert>
  );
}
