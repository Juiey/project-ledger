import assert from 'node:assert/strict';
import test from 'node:test';

import { createTestStore, loadModule } from './helpers.mjs';

const { parseBackupJson, validateBackupDocument } = loadModule('backup/validate.js');

test('export backup and restore into empty ledger matches balance, projects, and refund relations exactly', async () => {
  const { store: source } = await createTestStore();
  const { store: target } = await createTestStore();
  try {
    await source.initializeLedger({ openingCents: 2_000_000, openedOn: '2026-11-01' });
    const p1 = await source.createProject({ id: 'p1', name: '工作室改造', budgetCents: 600_000 });
    const p2 = await source.createProject({ id: 'p2', name: '已归档项目', budgetCents: 100_000 });
    await source.saveIncome({
      id: 'i1',
      title: '副业收入',
      amountCents: 300_000,
      occurredOn: '2026-11-05',
    });
    await source.saveExpense({
      id: 'e1',
      title: '显示器支架',
      amountCents: 38_000,
      projectId: p1.id,
      quantity: 2,
      merchant: '京东自营',
      note: '双屏用',
      occurredOn: '2026-12-01',
    });
    await source.saveRefund({
      id: 'r1',
      refundOf: 'e1',
      title: '支架价保退款',
      amountCents: 8_000,
      occurredOn: '2026-12-05',
    });
    await source.saveExpense({
      id: 'e2',
      title: '快递费',
      amountCents: 1_500,
      projectId: null,
      occurredOn: '2026-12-06',
    });
    await source.setProjectArchived(p2.id, true);

    const sourceOverview = await source.getOverview();
    const doc = await source.exportBackupDocument();
    const json = JSON.stringify(doc);

    const validated = parseBackupJson(json, { todayStr: '2026-12-14' });
    assert.equal(validated.projectCount, 2);
    assert.equal(validated.entryCount, 4);
    assert.equal(validated.expectedBalanceCents, sourceOverview.balanceCents);

    const restoredOverview = await target.restoreFromBackup(validated.document);
    assert.equal(restoredOverview.balanceCents, sourceOverview.balanceCents);
    assert.equal(restoredOverview.totalIncomeCents, sourceOverview.totalIncomeCents);
    assert.equal(restoredOverview.netExpenseCents, sourceOverview.netExpenseCents);
    assert.equal(restoredOverview.activeProjectsCount, 1);
    assert.equal(restoredOverview.archivedProjectsCount, 1);

    const restoredP1 = await target.getProject('p1');
    assert.equal(restoredP1.costCents, 30_000);
    const restoredE1 = await target.getEntryDetail('e1');
    assert.equal(restoredE1.entry.refundedCents, 8_000);
    assert.equal(restoredE1.entry.netCostCents, 30_000);
    assert.equal(restoredE1.refunds.length, 1);
  } finally {
    await source.close();
    await target.close();
  }
});

test('corrupted backups (missing original expense, refund overflow, bad version, duplicate ID) fail and preserve old ledger', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 500_000, openedOn: '2026-12-01' });
    await store.createProject({ id: 'keep-p', name: '现有项目', budgetCents: 100_000 });
    await store.saveExpense({
      id: 'keep-e',
      title: '保留支出',
      amountCents: 20_000,
      projectId: 'keep-p',
      occurredOn: '2026-12-02',
    });

    const validDoc = await store.exportBackupDocument();

    // 1. Missing original expense referenced by refund
    const missingOrigin = structuredClone(validDoc);
    missingOrigin.entries.push({
      id: 'orphan-ref',
      kind: 'refund',
      title: '孤立退款',
      amountCents: 5_000,
      projectId: null,
      refundOf: 'non-existent-expense',
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      createdAt: 100,
      updatedAt: 100,
    });
    await assert.rejects(() => store.restoreFromBackup(missingOrigin), err => err.code === 'INVALID_BACKUP');

    // 2. Refund exceeding original amount
    const refundOverflow = structuredClone(validDoc);
    refundOverflow.entries.push({
      id: 'too-big-ref',
      kind: 'refund',
      title: '超额退款',
      amountCents: 25_000,
      projectId: null,
      refundOf: 'keep-e',
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      createdAt: 100,
      updatedAt: 100,
    });
    await assert.rejects(() => store.restoreFromBackup(refundOverflow), err => err.code === 'INVALID_BACKUP');

    // 3. Unsupported version
    const badVersion = { ...structuredClone(validDoc), version: 2 };
    assert.throws(() => validateBackupDocument(badVersion, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 4. Duplicate entry ID
    const dupId = structuredClone(validDoc);
    dupId.entries.push({ ...dupId.entries[0] });
    assert.throws(() => validateBackupDocument(dupId, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 5. Invalid JSON
    assert.throws(() => parseBackupJson('{ broken json'), err => err.code === 'INVALID_BACKUP');

    // Verify existing ledger is completely untouched after all failed restores!
    const afterOverview = await store.getOverview();
    assert.equal(afterOverview.balanceCents, 480_000);
    assert.equal(afterOverview.activeProjectsCount, 1);
    assert.equal(afterOverview.entryCount, 1);
  } finally {
    await store.close();
  }
});
