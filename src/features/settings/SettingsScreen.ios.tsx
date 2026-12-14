import {
  Alert,
  Button,
  ContentUnavailableView,
  Group,
  LabeledContent,
  List,
  ProgressView,
  Section,
  Text,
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
  refreshable,
  textSelection,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  exportBackupToShareSheet,
  pickAndValidateBackupFile,
  readBackupMeta,
} from '../../backup/backup';
import { type LedgerStore } from '../../db/ledger-store';
import { formatCurrencyPickerLabel } from '../../ledger/currencies';
import { formatTimestampLocal } from '../../ledger/dates';
import { formatCents } from '../../ledger/money';
import { evaluateBackupReminder } from '../../ledger/rules';
import { type BackupMeta, type LedgerOverview } from '../../ledger/types';
import {
  getErrorMessage,
  type LedgerUiActions,
  useStoreRevision,
} from '../shared/useLedgerData';

type SettingsScreenProps = {
  store: LedgerStore;
  actions: LedgerUiActions;
  isActive?: boolean;
};

export function SettingsScreen({ store, actions, isActive = true }: SettingsScreenProps) {
  const revision = useStoreRevision(store);
  const [overview, setOverview] = useState<LedgerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [backupMeta, setBackupMeta] = useState<BackupMeta | null>(null);
  const [lastExportNote, setLastExportNote] = useState<string | null>(null);
  const [alertState, setAlertState] = useState<{ title: string; message: string } | null>(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const [next, meta] = await Promise.all([store.getOverview(), readBackupMeta()]);
      if (reqId !== reqIdRef.current) return;
      setOverview(next);
      setBackupMeta(meta);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取账本设置失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [store]);

  useEffect(() => {
    if (!isActive) return;
    void load();
  }, [isActive, load, revision]);

  const backupReminder = useMemo(
    () => evaluateBackupReminder(backupMeta, overview?.entryCount ?? 0),
    [backupMeta, overview?.entryCount],
  );

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportBackupToShareSheet(store);
      const refreshedMeta = await readBackupMeta();
      setBackupMeta(refreshedMeta);
      setLastExportNote(
        `已在 ${formatTimestampLocal(res.exportedAt)} 生成 ${res.fileName}（${res.projectCount} 个项目、${res.entryCount} 笔流水）。请确认已在分享面板中保存到“文件”或 iCloud 云盘。`,
      );
    } catch (err) {
      setAlertState({
        title: '导出失败',
        message: getErrorMessage(err, '无法导出备份文件，请稍后重试'),
      });
    } finally {
      setExporting(false);
    }
  }, [exporting, store]);

  const handleImportPick = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    try {
      const res = await pickAndValidateBackupFile();
      if (!res.canceled) {
        actions.openRestorePreview(res.fileName, res.summary);
      }
    } catch (err) {
      setAlertState({
        title: '无法读取备份文件',
        message: getErrorMessage(err, '所选文件校验未通过，原有账本未被修改'),
      });
    } finally {
      setPicking(false);
    }
  }, [actions, picking]);

  const body =
    loading && !overview && !error ? (
      <VStack alignment="center" spacing={12}>
        <ProgressView />
        <Text
          modifiers={[
            font({ textStyle: 'subheadline' }),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          正在加载设置…
        </Text>
      </VStack>
    ) : error || !overview ? (
      <ContentUnavailableView
        title="无法读取设置"
        systemImage="exclamationmark.triangle"
        description={error ?? '未找到账本配置。'}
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
        <Section
          title="账本基础"
          footer={<Text>深浅色外观自动跟随 iPhone 系统设置，无需在应用内单独切换。</Text>}>
          <LabeledContent label="初始资金">
            <Text modifiers={[monospacedDigit(), textSelection(true)]}>
              {formatCents(overview.ledger.openingCents, overview.ledger.currency)}
            </Text>
          </LabeledContent>
          <LabeledContent label="开户日期">
            <Text modifiers={[monospacedDigit()]}>{overview.ledger.openedOn}</Text>
          </LabeledContent>
          <LabeledContent label="记账主币种">
            <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
              {formatCurrencyPickerLabel(overview.ledger.currency)}
            </Text>
          </LabeledContent>
          <Button
            label="修改初始资金、开户日与主币种"
            systemImage="pencil.line"
            onPress={() => actions.openEditOpening(overview.ledger)}
          />
          <LabeledContent label="界面外观">
            <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
              跟随系统
            </Text>
          </LabeledContent>
        </Section>

        <Section
          title="备份与恢复"
          footer={<Text>{lastExportNote ?? backupReminder.detailText}</Text>}>
          <LabeledContent label="上次备份">
            <Text
              modifiers={[
                monospacedDigit(),
                foregroundStyle(
                  backupReminder.shouldRemind
                    ? 'orange'
                    : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {backupReminder.statusText}
            </Text>
          </LabeledContent>
          <Button
            label={exporting ? '正在准备备份…' : '导出 JSON 备份'}
            systemImage="square.and.arrow.up"
            onPress={() => void handleExport()}
            modifiers={[disabled(exporting)]}
          />
          <Button
            label={picking ? '正在校验文件…' : '从备份文件恢复'}
            systemImage="square.and.arrow.down"
            onPress={() => void handleImportPick()}
            modifiers={[disabled(picking)]}
          />
        </Section>

        <Section
          title="账本核对"
          footer={
            <Text>
              所有账目仅保存在本机 SQLite 数据库中，不会上传云端。导出的 JSON 备份为明文文件，请妥善保管。Expo Go 预览与未来独立安装包的数据目录互相独立，切换前请先导出备份。
            </Text>
          }>
          <LabeledContent label="当前资金余额">
            <Text
              modifiers={[
                font({ textStyle: 'body', weight: 'semibold' }),
                monospacedDigit(),
                foregroundStyle(overview.balanceCents < 0 ? 'red' : 'primary'),
              ]}>
              {formatCents(overview.balanceCents, overview.ledger.currency)}
            </Text>
          </LabeledContent>
          <LabeledContent label="项目数量">
            <Text modifiers={[monospacedDigit()]}>
              进行中 {overview.activeProjectsCount} 个 · 已归档 {overview.archivedProjectsCount} 个
            </Text>
          </LabeledContent>
          <LabeledContent label="流水总数">
            <Text modifiers={[monospacedDigit()]}>{overview.entryCount} 笔</Text>
          </LabeledContent>
        </Section>
      </List>
    );

  return (
    <Group
      modifiers={[
        navigationTitle('设置'),
        navigationBarTitleDisplayMode('inline'),
      ]}>
      <Alert
        title={alertState?.title ?? '提示'}
        isPresented={alertState !== null}
        onIsPresentedChange={open => {
          if (!open) setAlertState(null);
        }}>
        <Alert.Trigger>{body}</Alert.Trigger>
        <Alert.Actions>
          <Button label="知道了" role="cancel" onPress={() => setAlertState(null)} />
        </Alert.Actions>
        <Alert.Message>
          <Text>{alertState?.message ?? ''}</Text>
        </Alert.Message>
      </Alert>
    </Group>
  );
}
