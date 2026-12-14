import assert from 'node:assert/strict';
import test from 'node:test';

import { createTestStore, loadModule } from './helpers.mjs';

test('getExpenseAnalytics aggregates period breakdowns, refunds, non-project, and 6-month trend', async () => {
  const { store } = await createTestStore({ getToday: () => '2026-12-14' });
  try {
    await store.initializeLedger({ openingCents: 2_000_000, openedOn: '2026-10-01' });
    const studio = await store.createProject({ id: 'p-studio', name: '工作室改造', budgetCents: 600_000 });
    const podcast = await store.createProject({ id: 'p-podcast', name: '播客录制', budgetCents: 300_000 });

    // October spending (studio)
    await store.saveExpense({
      id: 'e-oct-1',
      title: '桌面灯',
      amountCents: 50_000,
      projectId: studio.id,
      occurredOn: '2026-10-15',
    });

    // November spending (studio + podcast)
    await store.saveExpense({
      id: 'e-nov-studio',
      title: '显示器',
      amountCents: 200_000,
      projectId: studio.id,
      occurredOn: '2026-11-10',
    });
    await store.saveExpense({
      id: 'e-nov-pod',
      title: '麦克风',
      amountCents: 100_000,
      projectId: podcast.id,
      occurredOn: '2026-11-18',
    });

    // December: studio gets a refund on November monitor (cross-period net refund!),
    // podcast gets new expense, and non-project gets expense + income
    await store.saveRefund({
      id: 'r-dec-studio',
      refundOf: 'e-nov-studio',
      title: '显示器价保退款',
      amountCents: 30_000,
      occurredOn: '2026-12-03',
    });
    await store.saveExpense({
      id: 'e-dec-pod',
      title: '声卡',
      amountCents: 80_000,
      projectId: podcast.id,
      occurredOn: '2026-12-05',
    });
    await store.saveExpense({
      id: 'e-dec-misc',
      title: '日常快递',
      amountCents: 20_000,
      projectId: null,
      occurredOn: '2026-12-08',
    });
    await store.saveIncome({
      id: 'i-dec',
      title: '外包回款',
      amountCents: 150_000,
      occurredOn: '2026-12-10',
    });

    // 1. This month (Dec 2026):
    // podcast = +80,000, non-project = +20,000, studio = -30,000 (cross-period refund offset)
    // total expense = 100,000, refund = 30,000, net = 70,000, income = 150,000
    const thisMonth = await store.getExpenseAnalytics('thisMonth');
    assert.equal(thisMonth.expenseCents, 100_000);
    assert.equal(thisMonth.refundCents, 30_000);
    assert.equal(thisMonth.netExpenseCents, 70_000);
    assert.equal(thisMonth.incomeCents, 150_000);
    assert.equal(thisMonth.projectsNetExpenseCents, 50_000); // 80k podcast - 30k studio refund
    assert.equal(thisMonth.projectsExpenseCount, 1);
    assert.equal(thisMonth.nonProjectNetExpenseCents, 20_000);
    assert.equal(thisMonth.nonProjectExpenseCount, 1);
    assert.equal(thisMonth.topNonProjectExpenses.length, 1);
    assert.equal(thisMonth.topNonProjectExpenses[0].title, '日常快递');
    assert.equal(thisMonth.positiveSlicesTotalCents, 100_000);
    assert.equal(thisMonth.crossPeriodRefundOffsetCents, 30_000);
    assert.equal(thisMonth.slices.length, 2);
    assert.equal(thisMonth.slices[0].projectId, podcast.id);
    assert.equal(thisMonth.slices[0].netExpenseCents, 80_000);
    assert.equal(thisMonth.slices[0].sharePercent, 80);
    assert.equal(thisMonth.slices[1].projectId, null);
    assert.equal(thisMonth.slices[1].name, '非项目');
    assert.equal(thisMonth.slices[1].sharePercent, 20);

    // 2. 6-month trend: Jul..Dec 2026, opened Oct -> averageMonthCount = 3 (Oct=50k, Nov=300k, Dec=70k -> avg 140k)
    assert.equal(thisMonth.monthlyTrend.length, 6);
    assert.deepEqual(
      thisMonth.monthlyTrend.map(m => m.monthKey),
      ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
    );
    assert.deepEqual(
      thisMonth.monthlyTrend.map(m => m.netExpenseCents),
      [0, 0, 0, 50_000, 300_000, 70_000],
    );
    assert.deepEqual(
      thisMonth.monthlyTrend.map(m => m.projectNetExpenseCents),
      [0, 0, 0, 50_000, 300_000, 50_000],
    );
    assert.deepEqual(
      thisMonth.monthlyTrend.map(m => m.nonProjectNetExpenseCents),
      [0, 0, 0, 0, 0, 20_000],
    );
    assert.equal(thisMonth.averageMonthCount, 3);
    assert.equal(thisMonth.averageMonthlyNetExpenseCents, 140_000);
    assert.equal(thisMonth.averageProjectMonthlyNetExpenseCents, 133_333);
    assert.equal(thisMonth.averageNonProjectMonthlyNetExpenseCents, 6_667);

    // 3. Entry scope filters: project vs nonProject
    const projectEntries = await store.queryEntries({ scope: 'project' });
    assert.equal(projectEntries.totalCount, 5); // 4 project expenses + 1 studio refund
    assert.equal(projectEntries.filteredIncomeCents, 0);
    assert.equal(projectEntries.filteredExpenseCents - projectEntries.filteredRefundCents, 400_000);

    const nonProjectEntries = await store.queryEntries({ scope: 'nonProject', kind: 'expense' });
    assert.equal(nonProjectEntries.totalCount, 1);
    assert.equal(nonProjectEntries.items[0].title, '日常快递');

    // 3. All-time: studio = 50k + 200k - 30k = 220k, podcast = 180k, non-project = 20k, total = 420k
    const all = await store.getExpenseAnalytics('all');
    assert.equal(all.netExpenseCents, 420_000);
    assert.equal(all.crossPeriodRefundOffsetCents, 0);
    assert.deepEqual(
      all.slices.map(s => [s.name, s.netExpenseCents]),
      [
        ['工作室改造', 220_000],
        ['播客录制', 180_000],
        ['非项目', 20_000],
      ],
    );
  } finally {
    await store.close();
  }
});

test('buildExpenseChartSlices preserves <=6 slices and groups >6 into top 5 + other', () => {
  const { buildExpenseChartSlices, formatSliceSharePercent } = loadModule('ledger/rules.js');

  const sixSlices = [
    { projectId: 'p1', name: '项目1', isArchived: false, netExpenseCents: 600, expenseCount: 1, sharePercent: 30 },
    { projectId: 'p2', name: '项目2', isArchived: false, netExpenseCents: 500, expenseCount: 1, sharePercent: 25 },
    { projectId: 'p3', name: '项目3', isArchived: false, netExpenseCents: 400, expenseCount: 1, sharePercent: 20 },
    { projectId: 'p4', name: '项目4', isArchived: false, netExpenseCents: 300, expenseCount: 1, sharePercent: 15 },
    { projectId: 'p5', name: '项目5', isArchived: false, netExpenseCents: 150, expenseCount: 1, sharePercent: 8 },
    { projectId: null, name: '非项目', isArchived: false, netExpenseCents: 50, expenseCount: 1, sharePercent: 2 },
  ];
  const mappedSix = buildExpenseChartSlices(sixSlices);
  assert.equal(mappedSix.length, 6);
  assert.equal(mappedSix[5].isOther, false);
  assert.equal(mappedSix[5].colorToken, 'purple');

  const sevenSlices = [
    ...sixSlices,
    { projectId: 'p6', name: '项目6', isArchived: false, netExpenseCents: 5, expenseCount: 2, sharePercent: 0 },
  ];
  const mappedSeven = buildExpenseChartSlices(sevenSlices);
  assert.equal(mappedSeven.length, 6);
  assert.equal(mappedSeven[5].isOther, true);
  assert.equal(mappedSeven[5].otherCount, 2);
  assert.equal(mappedSeven[5].name, '其余 2 项');
  assert.equal(mappedSeven[5].netExpenseCents, 55);
  assert.equal(mappedSeven[5].expenseCount, 3);
  assert.equal(mappedSeven[5].colorToken, 'gray');

  assert.equal(formatSliceSharePercent(0, 5), '<1%');
  assert.equal(formatSliceSharePercent(0, 0), '0%');
  assert.equal(formatSliceSharePercent(42, 420), '42%');
});

test('buildScopeComparisonSlices produces clean 2-slice project vs non-project shares', () => {
  const { buildScopeComparisonSlices } = loadModule('ledger/rules.js');

  const both = buildScopeComparisonSlices({
    projectsNetExpenseCents: 75_000,
    projectsExpenseCount: 4,
    nonProjectNetExpenseCents: 25_000,
    nonProjectExpenseCount: 2,
  });
  assert.equal(both.length, 2);
  assert.equal(both[0].name, '项目支出');
  assert.equal(both[0].colorToken, 'blue');
  assert.equal(both[0].sharePercent, 75);
  assert.equal(both[1].name, '非项目支出');
  assert.equal(both[1].colorToken, 'purple');
  assert.equal(both[1].sharePercent, 25);

  const projOnly = buildScopeComparisonSlices({
    projectsNetExpenseCents: 50_000,
    projectsExpenseCount: 2,
    nonProjectNetExpenseCents: 0,
    nonProjectExpenseCount: 0,
  });
  assert.equal(projOnly.length, 1);
  assert.equal(projOnly[0].sharePercent, 100);

  const empty = buildScopeComparisonSlices({
    projectsNetExpenseCents: -100,
    projectsExpenseCount: 0,
    nonProjectNetExpenseCents: 0,
    nonProjectExpenseCount: 0,
  });
  assert.equal(empty.length, 0);
});

test('resolveDatePresetRange handles thisWeek (Monday to Sunday) including month boundaries', () => {
  const { resolveDatePresetRange } = loadModule('ledger/dates.js');

  // 2026-12-14 is Monday -> Mon 2026-12-14 .. Sun 2026-12-20
  assert.deepEqual(resolveDatePresetRange('thisWeek', '2026-12-14'), {
    startDate: '2026-12-14',
    endDate: '2026-12-20',
  });
  // 2026-12-20 is Sunday -> same week Mon 2026-12-14 .. Sun 2026-12-20
  assert.deepEqual(resolveDatePresetRange('thisWeek', '2026-12-20'), {
    startDate: '2026-12-14',
    endDate: '2026-12-20',
  });
  // 2026-12-02 is Wednesday -> crosses month boundary Mon 2026-11-30 .. Sun 2026-12-06
  assert.deepEqual(resolveDatePresetRange('thisWeek', '2026-12-02'), {
    startDate: '2026-11-30',
    endDate: '2026-12-06',
  });
});

test('getRecentMonthBuckets crosses year boundary accurately', () => {
  const { getRecentMonthBuckets } = loadModule('ledger/dates.js');
  const buckets = getRecentMonthBuckets('2026-02-15', 6);
  assert.deepEqual(
    buckets.map(b => [b.monthKey, b.label]),
    [
      ['2025-09', '9月'],
      ['2025-10', '10月'],
      ['2025-11', '11月'],
      ['2025-12', '12月'],
      ['2026-01', '1月'],
      ['2026-02', '2月'],
    ],
  );
});

test('evaluateBackupReminder handles empty, unbacked, recent, overdue, and high-activity states', () => {
  const { evaluateBackupReminder } = loadModule('ledger/rules.js');
  const now = new Date(2026, 11, 14, 18, 0, 0).getTime();

  // Empty ledger -> never reminds
  const empty = evaluateBackupReminder(null, 0, now);
  assert.equal(empty.shouldRemind, false);

  // < 3 entries with no backup -> not naggy
  const tiny = evaluateBackupReminder(null, 2, now);
  assert.equal(tiny.shouldRemind, false);

  // >= 3 entries with no backup -> reminds
  const unbacked = evaluateBackupReminder(null, 5, now);
  assert.equal(unbacked.shouldRemind, true);
  assert.equal(unbacked.statusText, '尚未备份');

  // Backed up 2 days ago with 2 new entries -> calm
  const recentMeta = {
    lastExportedAt: new Date(2026, 11, 12, 10, 30, 0).toISOString(),
    lastExportedFileName: 'backup.json',
    lastExportedEntryCount: 10,
    lastExportedProjectCount: 2,
  };
  const recent = evaluateBackupReminder(recentMeta, 12, now);
  assert.equal(recent.shouldRemind, false);
  assert.equal(recent.daysSinceLastExport, 2);
  assert.equal(recent.newEntriesSinceLastExport, 2);

  // Backed up 8 days ago -> reminds
  const oldMeta = {
    ...recentMeta,
    lastExportedAt: new Date(2026, 11, 6, 10, 30, 0).toISOString(),
  };
  const overdue = evaluateBackupReminder(oldMeta, 10, now);
  assert.equal(overdue.shouldRemind, true);
  assert.equal(overdue.daysSinceLastExport, 8);

  // Backed up today but +15 new entries -> reminds
  const todayMeta = {
    ...recentMeta,
    lastExportedAt: new Date(2026, 11, 14, 9, 0, 0).toISOString(),
  };
  const busy = evaluateBackupReminder(todayMeta, 25, now);
  assert.equal(busy.shouldRemind, true);
  assert.equal(busy.newEntriesSinceLastExport, 15);
});
