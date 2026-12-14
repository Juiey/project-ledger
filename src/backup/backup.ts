import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { type LedgerStore } from '../db/ledger-store';
import {
  type BackupMeta,
  LedgerError,
  type LedgerOverview,
  type ValidatedBackupSummary,
} from '../ledger/types';
import { MAX_BACKUP_BYTES, parseBackupJson } from './validate';

const SNAPSHOT_FILENAME = 'project-ledger-pre-restore-snapshot.json';
const BACKUP_META_FILENAME = 'project-ledger-backup-meta.json';

export async function readBackupMeta(): Promise<BackupMeta | null> {
  try {
    const file = new File(Paths.document, BACKUP_META_FILENAME);
    if (!file.exists) return null;
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.lastExportedAt !== 'string' ||
      typeof obj.lastExportedFileName !== 'string' ||
      typeof obj.lastExportedEntryCount !== 'number' ||
      typeof obj.lastExportedProjectCount !== 'number'
    ) {
      return null;
    }
    return {
      lastExportedAt: obj.lastExportedAt,
      lastExportedFileName: obj.lastExportedFileName,
      lastExportedEntryCount: obj.lastExportedEntryCount,
      lastExportedProjectCount: obj.lastExportedProjectCount,
    };
  } catch {
    return null;
  }
}

export async function saveBackupMeta(meta: BackupMeta): Promise<void> {
  try {
    const file = new File(Paths.document, BACKUP_META_FILENAME);
    file.create({ overwrite: true });
    await file.write(JSON.stringify(meta));
  } catch {
    // Non-fatal: never break export flow if local metadata write fails
  }
}

function makeExportFilename(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = Number.isNaN(date.getTime())
    ? String(Date.now())
    : `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `project-ledger-backup-${stamp}.json`;
}

export type ExportBackupResult = {
  fileName: string;
  exportedAt: string;
  projectCount: number;
  entryCount: number;
};

export async function exportBackupToShareSheet(store: LedgerStore): Promise<ExportBackupResult> {
  const sharingAvailable = await Sharing.isAvailableAsync();
  if (!sharingAvailable) {
    throw new LedgerError('INVALID_BACKUP', '当前设备不支持系统分享面板，无法导出备份文件');
  }

  const doc = await store.exportBackupDocument();
  const fileName = makeExportFilename(doc.exportedAt);
  const tempFile = new File(Paths.cache, fileName);

  try {
    tempFile.create({ overwrite: true });
    await tempFile.write(JSON.stringify(doc, null, 2));
    await Sharing.shareAsync(tempFile.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: '导出项目账本备份',
    });
    const meta: BackupMeta = {
      lastExportedAt: doc.exportedAt,
      lastExportedFileName: fileName,
      lastExportedEntryCount: doc.entries.length,
      lastExportedProjectCount: doc.projects.length,
    };
    await saveBackupMeta(meta);
    return {
      fileName,
      exportedAt: doc.exportedAt,
      projectCount: doc.projects.length,
      entryCount: doc.entries.length,
    };
  } finally {
    try {
      if (tempFile.exists) {
        tempFile.delete();
      }
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

export type PickBackupResult =
  | { canceled: true }
  | { canceled: false; fileName: string; summary: ValidatedBackupSummary };

export async function pickAndValidateBackupFile(): Promise<PickBackupResult> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'public.json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled || !picked.assets || picked.assets.length === 0) {
    return { canceled: true };
  }

  const asset = picked.assets[0];
  if (typeof asset.size === 'number' && asset.size > MAX_BACKUP_BYTES) {
    throw new LedgerError('INVALID_BACKUP', '所选文件超过 10 MB 上限，无法导入');
  }

  const cachedFile = new File(asset.uri);
  let rawText: string;
  try {
    if (!cachedFile.exists) {
      throw new LedgerError('INVALID_BACKUP', '未能读取所选文件，请重试');
    }
    if (cachedFile.size > MAX_BACKUP_BYTES) {
      throw new LedgerError('INVALID_BACKUP', '所选文件超过 10 MB 上限，无法导入');
    }
    rawText = await cachedFile.text();
  } finally {
    try {
      if (cachedFile.exists) {
        cachedFile.delete();
      }
    } catch {
      // Ignore cache cleanup errors
    }
  }

  const summary = parseBackupJson(rawText);
  return {
    canceled: false,
    fileName: asset.name,
    summary,
  };
}

export type RestoreWithSnapshotResult = {
  overview: LedgerOverview;
  snapshotSaved: boolean;
  snapshotFileName: string | null;
};

export async function restoreBackupWithSnapshot(
  store: LedgerStore,
  summary: ValidatedBackupSummary,
): Promise<RestoreWithSnapshotResult> {
  let snapshotSaved = false;
  let snapshotFileName: string | null = null;

  const currentLedger = await store.getLedgerConfig();
  if (currentLedger) {
    const oldDoc = await store.exportBackupDocument();
    const snapshotFile = new File(Paths.document, SNAPSHOT_FILENAME);
    snapshotFile.create({ overwrite: true });
    await snapshotFile.write(JSON.stringify(oldDoc, null, 2));
    snapshotSaved = true;
    snapshotFileName = SNAPSHOT_FILENAME;
  }

  const overview = await store.restoreFromBackup(summary.document);
  return {
    overview,
    snapshotSaved,
    snapshotFileName,
  };
}
