import assert from 'node:assert/strict';
import test from 'node:test';

import { createTestStore, loadModule } from './helpers.mjs';

const { parseBackupJson, validateBackupDocument } = loadModule('backup/validate.js');

test('export backup v3 and restore into empty ledger matches balance, projects, rooms, project incomes, and refund relations exactly', async () => {
  const { store: source } = await createTestStore();
  const { store: target } = await createTestStore();
  try {
    await source.initializeLedger({ openingCents: 2_000_000, openedOn: '2026-11-01' });
    const p1 = await source.createProject({ id: 'p1', name: '工作室改造', budgetCents: 600_000 });
    const p2 = await source.createProject({ id: 'p2', name: '已归档项目', budgetCents: 100_000 });
    await source.createRoom({ id: 'r-888', name: '888' });
    await source.createRoom({ id: 'r-vip', name: 'VIP包' });

    await source.saveIncome({
      id: 'i1',
      title: '',
      amountCents: 300_000,
      projectId: p1.id,
      paymentChannel: 'wechat',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      occurredOn: '2026-11-05',
    });
    await source.saveIncome({
      id: 'i2',
      title: '美团团购核销',
      amountCents: 45_000,
      projectId: null,
      paymentChannel: 'meituan',
      roomName: 'VIP包',
      checkInTime: '14:00',
      checkOutTime: '18:30',
      occurredOn: '2026-11-06',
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
      title: '海外软件订阅',
      amountCents: 36_250,
      projectId: null,
      occurredOn: '2026-12-06',
      originalCurrency: 'USD',
      originalAmountCents: 5_000,
      exchangeRate: '7.25',
    });
    await source.setProjectArchived(p2.id, true);

    const sourceOverview = await source.getOverview();
    const doc = await source.exportBackupDocument();
    assert.equal(doc.version, 3);
    assert.equal(doc.currency, 'CNY');
    assert.equal(doc.rooms.length, 2);
    const json = JSON.stringify(doc);

    const validated = parseBackupJson(json, { todayStr: '2026-12-14' });
    assert.equal(validated.currency, 'CNY');
    assert.equal(validated.projectCount, 2);
    assert.equal(validated.roomCount, 2);
    assert.equal(validated.entryCount, 5);
    assert.equal(validated.expectedBalanceCents, sourceOverview.balanceCents);

    const restoredOverview = await target.restoreFromBackup(validated.document);
    assert.equal(restoredOverview.balanceCents, sourceOverview.balanceCents);
    assert.equal(restoredOverview.totalIncomeCents, sourceOverview.totalIncomeCents);
    assert.equal(restoredOverview.netExpenseCents, sourceOverview.netExpenseCents);
    assert.equal(restoredOverview.activeProjectsCount, 1);
    assert.equal(restoredOverview.archivedProjectsCount, 1);

    const restoredRooms = await target.listRooms();
    assert.deepEqual(
      restoredRooms.map(r => [r.id, r.name, r.sortOrder]),
      [
        ['r-888', '888', 0],
        ['r-vip', 'VIP包', 1],
      ],
    );

    const restoredP1 = await target.getProject('p1');
    assert.equal(restoredP1.costCents, 30_000);
    assert.equal(restoredP1.incomeCents, 300_000);
    assert.equal(restoredP1.netProfitCents, 270_000);

    const restoredI1 = await target.getEntryDetail('i1');
    assert.equal(restoredI1.entry.title, '888房 · 房费');
    assert.equal(restoredI1.entry.projectId, 'p1');
    assert.equal(restoredI1.entry.paymentChannel, 'wechat');
    assert.equal(restoredI1.entry.roomName, '888');
    assert.equal(restoredI1.entry.checkInTime, '22:00');
    assert.equal(restoredI1.entry.checkOutTime, '02:30');
    assert.equal(restoredI1.entry.durationMinutes, 270);

    const restoredE1 = await target.getEntryDetail('e1');
    assert.equal(restoredE1.entry.refundedCents, 8_000);
    assert.equal(restoredE1.entry.netCostCents, 30_000);
    assert.equal(restoredE1.refunds.length, 1);

    const restoredE2 = await target.getEntryDetail('e2');
    assert.equal(restoredE2.entry.originalCurrency, 'USD');
    assert.equal(restoredE2.entry.originalAmountCents, 5_000);
    assert.equal(restoredE2.entry.exchangeRate, '7.25');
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

    // 3. Unsupported version (v99)
    const badVersion = { ...structuredClone(validDoc), version: 99 };
    assert.throws(() => validateBackupDocument(badVersion, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 4. Duplicate entry ID
    const dupId = structuredClone(validDoc);
    dupId.entries.push({ ...dupId.entries[0] });
    assert.throws(() => validateBackupDocument(dupId, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 5. Invalid JSON
    assert.throws(() => parseBackupJson('{ broken json'), err => err.code === 'INVALID_BACKUP');

    // 6. Invalid paymentChannel on income
    const badChannel = structuredClone(validDoc);
    badChannel.entries.push({
      id: 'bad-ch',
      kind: 'income',
      title: '非法渠道收入',
      amountCents: 10_000,
      projectId: null,
      refundOf: null,
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      paymentChannel: 'bank',
      roomName: null,
      checkInTime: null,
      checkOutTime: null,
      durationMinutes: null,
      createdAt: 101,
      updatedAt: 101,
    });
    assert.throws(() => validateBackupDocument(badChannel, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 7. Half-filled session times
    const halfSession = structuredClone(validDoc);
    halfSession.entries.push({
      id: 'half-sess',
      kind: 'income',
      title: '缺离场时间',
      amountCents: 10_000,
      projectId: null,
      refundOf: null,
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      paymentChannel: 'wechat',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: null,
      durationMinutes: null,
      createdAt: 102,
      updatedAt: 102,
    });
    assert.throws(() => validateBackupDocument(halfSession, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 8. durationMinutes present when session times are null
    const orphanDuration = structuredClone(validDoc);
    orphanDuration.entries.push({
      id: 'orphan-dur',
      kind: 'income',
      title: '无时段带时长',
      amountCents: 10_000,
      projectId: null,
      refundOf: null,
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      paymentChannel: 'cash',
      roomName: null,
      checkInTime: null,
      checkOutTime: null,
      durationMinutes: 120,
      createdAt: 103,
      updatedAt: 103,
    });
    assert.throws(() => validateBackupDocument(orphanDuration, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 9. Mismatched durationMinutes
    const mismatchedDuration = structuredClone(validDoc);
    mismatchedDuration.entries.push({
      id: 'bad-dur',
      kind: 'income',
      title: '时长不匹配',
      amountCents: 10_000,
      projectId: null,
      refundOf: null,
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      paymentChannel: 'alipay',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      durationMinutes: 100,
      createdAt: 104,
      updatedAt: 104,
    });
    assert.throws(() => validateBackupDocument(mismatchedDuration, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 10. Income referencing non-existent projectId
    const missingProjectIncome = structuredClone(validDoc);
    missingProjectIncome.entries.push({
      id: 'bad-proj-inc',
      kind: 'income',
      title: '未知项目收入',
      amountCents: 10_000,
      projectId: 'no-such-project',
      refundOf: null,
      quantity: 1,
      merchant: null,
      note: null,
      occurredOn: '2026-12-03',
      paymentChannel: 'wechat',
      roomName: null,
      checkInTime: null,
      checkOutTime: null,
      durationMinutes: null,
      createdAt: 105,
      updatedAt: 105,
    });
    assert.throws(() => validateBackupDocument(missingProjectIncome, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 11. Expense carrying income-only room/channel field
    const expenseWithChannel = structuredClone(validDoc);
    expenseWithChannel.entries[0].paymentChannel = 'cash';
    assert.throws(() => validateBackupDocument(expenseWithChannel, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 12. v3 missing rooms array or duplicate room name
    const missingRoomsV3 = structuredClone(validDoc);
    delete missingRoomsV3.rooms;
    assert.throws(() => validateBackupDocument(missingRoomsV3, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    const dupRoomNameV3 = structuredClone(validDoc);
    dupRoomNameV3.rooms = [
      { id: 'rm-1', name: '888', sortOrder: 0, createdAt: 100, updatedAt: 100 },
      { id: 'rm-2', name: '888', sortOrder: 1, createdAt: 101, updatedAt: 101 },
    ];
    assert.throws(() => validateBackupDocument(dupRoomNameV3, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // 13. Whitespace-differing duplicate room name (" 888 " vs "888") and negative sortOrder rejected
    const trimmedDupRoomV3 = structuredClone(validDoc);
    trimmedDupRoomV3.rooms = [
      { id: 'rm-1', name: '888', sortOrder: 0, createdAt: 100, updatedAt: 100 },
      { id: 'rm-2', name: ' 888 ', sortOrder: 1, createdAt: 101, updatedAt: 101 },
    ];
    assert.throws(() => validateBackupDocument(trimmedDupRoomV3, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    const negativeSortRoomV3 = structuredClone(validDoc);
    negativeSortRoomV3.rooms = [
      { id: 'rm-1', name: '888', sortOrder: -1, createdAt: 100, updatedAt: 100 },
    ];
    assert.throws(() => validateBackupDocument(negativeSortRoomV3, { todayStr: '2026-12-14' }), err => err.code === 'INVALID_BACKUP');

    // Verify existing ledger is completely untouched after all failed restores!
    const afterOverview = await store.getOverview();
    assert.equal(afterOverview.balanceCents, 480_000);
    assert.equal(afterOverview.activeProjectsCount, 1);
    assert.equal(afterOverview.entryCount, 1);
  } finally {
    await store.close();
  }
});

test('restores legacy v1 CNY backup and non-CNY v2 backup accurately', async () => {
  const { store } = await createTestStore();
  try {
    const legacyV1Json = JSON.stringify({
      format: 'project-ledger-backup',
      version: 1,
      exportedAt: '2026-12-10T10:00:00.000Z',
      currency: 'CNY',
      ledger: { openingCents: 200_000, openedOn: '2026-12-01', currency: 'CNY' },
      projects: [
        {
          id: 'legacy-p1',
          name: '棋牌室',
          budgetCents: 200_000,
          archivedAt: null,
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      entries: [
        {
          id: 'legacy-e1',
          kind: 'expense',
          title: '招牌',
          amountCents: 27_800,
          projectId: 'legacy-p1',
          refundOf: null,
          quantity: 1,
          merchant: null,
          note: null,
          occurredOn: '2026-12-10',
          createdAt: 1001,
          updatedAt: 1001,
        },
      ],
    });

    const parsedV1 = parseBackupJson(legacyV1Json, { todayStr: '2026-12-14' });
    assert.equal(parsedV1.currency, 'CNY');
    assert.equal(parsedV1.roomCount, 0);
    assert.equal(parsedV1.expectedBalanceCents, 172_200);
    const restoredV1 = await store.restoreFromBackup(parsedV1.document);
    assert.equal(restoredV1.ledger.currency, 'CNY');
    assert.equal(restoredV1.balanceCents, 172_200);
    assert.deepEqual(await store.listRooms(), []);
    const legacyDetail = await store.getEntryDetail('legacy-e1');
    assert.equal(legacyDetail.entry.originalCurrency, null);
    assert.equal(legacyDetail.entry.paymentChannel, null);
    assert.equal(legacyDetail.entry.roomName, null);

    // Now test non-CNY v2 backup (USD base currency with JPY expense + legacy income)
    const usdV2Json = JSON.stringify({
      format: 'project-ledger-backup',
      version: 2,
      exportedAt: '2026-12-12T10:00:00.000Z',
      currency: 'USD',
      ledger: { openingCents: 100_000, openedOn: '2026-12-01', currency: 'USD' },
      projects: [],
      entries: [
        {
          id: 'usd-e1',
          kind: 'expense',
          title: 'Tokyo Hotel',
          amountCents: 13_400,
          projectId: null,
          refundOf: null,
          quantity: 1,
          merchant: null,
          note: null,
          occurredOn: '2026-12-11',
          originalCurrency: 'JPY',
          originalAmountCents: 2_000_000,
          exchangeRate: '0.0067',
          createdAt: 2001,
          updatedAt: 2001,
        },
        {
          id: 'usd-i1',
          kind: 'income',
          title: 'Freelance Fee',
          amountCents: 50_000,
          projectId: null,
          refundOf: null,
          quantity: 1,
          merchant: null,
          note: null,
          occurredOn: '2026-12-12',
          originalCurrency: null,
          originalAmountCents: null,
          exchangeRate: null,
          createdAt: 2002,
          updatedAt: 2002,
        },
      ],
    });

    const parsedV2 = parseBackupJson(usdV2Json, { todayStr: '2026-12-14' });
    assert.equal(parsedV2.currency, 'USD');
    assert.equal(parsedV2.roomCount, 0);
    const restoredV2 = await store.restoreFromBackup(parsedV2.document);
    assert.equal(restoredV2.ledger.currency, 'USD');
    assert.equal(restoredV2.balanceCents, 136_600);
    assert.deepEqual(await store.listRooms(), []);
    const detail = await store.getEntryDetail('usd-e1');
    assert.equal(detail.entry.originalCurrency, 'JPY');
    assert.equal(detail.entry.originalAmountCents, 2_000_000);
    assert.equal(detail.entry.exchangeRate, '0.0067');
    const incomeDetail = await store.getEntryDetail('usd-i1');
    assert.equal(incomeDetail.entry.paymentChannel, null);
    assert.equal(incomeDetail.entry.roomName, null);
    assert.equal(incomeDetail.entry.checkInTime, null);
    assert.equal(incomeDetail.entry.checkOutTime, null);
    assert.equal(incomeDetail.entry.durationMinutes, null);
  } finally {
    await store.close();
  }
});

test('backup handles sparse room sortOrders, omitted durationMinutes recomputation, __proto__ safety, and FX project income', async () => {
  const { store: source } = await createTestStore();
  const { store: target } = await createTestStore();
  try {
    await source.initializeLedger({ openingCents: 100_000, openedOn: '2026-12-01', currency: 'CNY' });
    const proj = await source.createProject({ id: 'p-fx', name: '境外营收', budgetCents: 200_000 });
    await source.saveIncome({
      id: 'inc-fx-proj',
      title: '',
      amountCents: 72_500,
      projectId: proj.id,
      paymentChannel: 'alipay',
      roomName: 'VIP包',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      occurredOn: '2026-12-10',
      originalCurrency: 'USD',
      originalAmountCents: 10_000,
      exchangeRate: '7.2500',
    });

    const exported = await source.exportBackupDocument();
    // Inject sparse sortOrder rooms, omit durationMinutes on a cloned income, and include __proto__ key in JSON
    const rawJson = JSON.stringify({
      ...exported,
      __proto__: { polluted: true },
      rooms: [
        { id: 'r-a', name: '101', sortOrder: 5, createdAt: 100, updatedAt: 100 },
        { id: 'r-b', name: '202', sortOrder: 10, createdAt: 101, updatedAt: 101 },
      ],
      entries: exported.entries.map(e => {
        const copy = { ...e };
        delete copy.durationMinutes;
        return copy;
      }),
    });

    const validated = parseBackupJson(rawJson, { todayStr: '2026-12-14' });
    assert.equal(({}).polluted, undefined);
    assert.equal(validated.document.entries[0].durationMinutes, 270);

    await target.restoreFromBackup(validated.document);
    const fxEntry = await target.getEntryDetail('inc-fx-proj');
    assert.equal(fxEntry.entry.title, 'VIP包 · 房费');
    assert.equal(fxEntry.entry.projectId, proj.id);
    assert.equal(fxEntry.entry.originalCurrency, 'USD');
    assert.equal(fxEntry.entry.originalAmountCents, 10_000);
    assert.equal(fxEntry.entry.exchangeRate, '7.25');
    assert.equal(fxEntry.entry.durationMinutes, 270);
    assert.equal((await target.getProject(proj.id)).incomeCents, 72_500);

    // Sparse sortOrder -> createRoom picks MAX(10)+1 = 11, deleteRoom compacts to 0..n-1
    const rC = await target.createRoom({ id: 'r-c', name: '303' });
    assert.equal(rC.sortOrder, 11);
    await target.deleteRoom('r-a');
    assert.deepEqual(
      (await target.listRooms()).map(r => [r.id, r.sortOrder]),
      [
        ['r-b', 0],
        ['r-c', 1],
      ],
    );
  } finally {
    await source.close();
    await target.close();
  }
});
