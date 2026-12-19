import assert from 'node:assert/strict';
import test from 'node:test';

import { createTestStore } from './helpers.mjs';

async function seedSpecScenario(store) {
  await store.initializeLedger({ openingCents: 2_000_000, openedOn: '2026-11-01' });

  const studio = await store.createProject({
    id: 'p-studio',
    name: '工作室改造',
    budgetCents: 600_000,
  });
  const podcast = await store.createProject({
    id: 'p-podcast',
    name: '播客录制',
    budgetCents: 300_000,
  });

  await store.saveIncome({
    id: 'inc-1',
    title: '项目回款',
    amountCents: 300_000,
    occurredOn: '2026-11-05',
  });

  // Studio expenses: 3280 + 1600 = 4880; refund 160 -> net 4720
  await store.saveExpense({
    id: 'exp-monitor',
    title: '显示器',
    amountCents: 328_000,
    projectId: studio.id,
    occurredOn: '2026-11-10',
  });
  await store.saveExpense({
    id: 'exp-desk',
    title: '升降桌',
    amountCents: 160_000,
    projectId: studio.id,
    occurredOn: '2026-12-01',
  });
  await store.saveRefund({
    id: 'ref-monitor',
    refundOf: 'exp-monitor',
    title: '显示器退款',
    amountCents: 16_000,
    occurredOn: '2026-12-05',
  });

  // Podcast expenses: 860 + 740 = 1600
  await store.saveExpense({
    id: 'exp-mic',
    title: '麦克风',
    amountCents: 86_000,
    projectId: podcast.id,
    occurredOn: '2026-11-20',
  });
  await store.saveExpense({
    id: 'exp-sound',
    title: '声卡',
    amountCents: 74_000,
    projectId: podcast.id,
    occurredOn: '2026-12-03',
  });

  return { studio, podcast };
}

test('empty ledger with opening 0 and project budget has 0 balance, 0 cost, full remaining budget', async () => {
  const { store } = await createTestStore();
  try {
    assert.equal(await store.getLedgerConfig(), null);
    assert.equal(await store.getOverview(), null);

    await store.initializeLedger({ openingCents: 0, openedOn: '2026-12-14' });
    const proj = await store.createProject({ name: '书房整理', budgetCents: 150_000 });

    const overview = await store.getOverview();
    assert.equal(overview.balanceCents, 0);
    assert.equal(overview.netExpenseCents, 0);
    assert.equal(proj.costCents, 0);
    assert.equal(proj.remainingCents, 150_000);
    assert.equal(proj.usagePercent, 0);
  } finally {
    await store.close();
  }
});

test('design spec monitor arm flow: buy 380 -> refund 80 -> raise budget 6500 -> refund 300 -> reject 0.01', async () => {
  const { store } = await createTestStore();
  try {
    const { studio } = await seedSpecScenario(store);

    // Baseline check
    let overview = await store.getOverview();
    assert.equal(overview.balanceCents, 1_668_000); // ¥16,680.00
    assert.equal(overview.totalIncomeCents, 300_000);
    assert.equal(overview.netExpenseCents, 632_000);
    // Studio remaining 1280 + Podcast remaining 1400 = 2680; unallocated = 16680 - 2680 = 14000
    assert.equal(overview.activeProjectsRemainingCents, 268_000);
    assert.equal(overview.unallocatedCashCents, 1_400_000);
    let st = await store.getProject(studio.id);
    assert.equal(st.costCents, 472_000);
    assert.equal(st.remainingCents, 128_000);

    // Buy ¥380 monitor arm
    const previewBuy = await store.previewSaveExpense({
      title: '显示器支架',
      amountCents: 38_000,
      projectId: studio.id,
      occurredOn: '2026-12-10',
    });
    assert.equal(previewBuy.projectedBalanceCents, 1_630_000);
    assert.equal(previewBuy.affectedProjects[0].projectedRemainingCents, 90_000);
    assert.equal(previewBuy.requiresConfirmation, false);

    await store.saveExpense({
      id: 'exp-arm',
      title: '显示器支架',
      amountCents: 38_000,
      projectId: studio.id,
      quantity: 2,
      occurredOn: '2026-12-10',
    });

    overview = await store.getOverview();
    st = await store.getProject(studio.id);
    assert.equal(overview.balanceCents, 1_630_000); // ¥16,300
    assert.equal(st.costCents, 510_000); // ¥5,100
    assert.equal(st.remainingCents, 90_000); // ¥900

    // Refund ¥80
    await store.saveRefund({
      id: 'ref-arm-1',
      refundOf: 'exp-arm',
      title: '支架差价退款',
      amountCents: 8_000,
      occurredOn: '2026-12-11',
    });

    overview = await store.getOverview();
    st = await store.getProject(studio.id);
    assert.equal(overview.balanceCents, 1_638_000); // ¥16,380
    assert.equal(st.costCents, 502_000); // ¥5,020
    assert.equal(st.remainingCents, 98_000); // ¥980

    // Raise budget to ¥6,500 -> cash balance and cost unchanged!
    await store.updateProject({
      id: studio.id,
      name: '工作室改造',
      budgetCents: 650_000,
    });
    overview = await store.getOverview();
    st = await store.getProject(studio.id);
    assert.equal(overview.balanceCents, 1_638_000);
    assert.equal(st.costCents, 502_000);
    assert.equal(st.remainingCents, 148_000); // ¥1,480

    // Second refund ¥300 -> full refund; arm preserved and marked fully refunded
    await store.saveRefund({
      id: 'ref-arm-2',
      refundOf: 'exp-arm',
      title: '支架退货退款',
      amountCents: 30_000,
      occurredOn: '2026-12-12',
    });

    overview = await store.getOverview();
    assert.equal(overview.balanceCents, 1_668_000);
    const armDetail = await store.getEntryDetail('exp-arm');
    assert.equal(armDetail.entry.isFullyRefunded, true);
    assert.equal(armDetail.entry.netCostCents, 0);
    assert.equal(armDetail.refundableRemainingCents, 0);

    // Extra ¥0.01 refund rejected
    await assert.rejects(
      () =>
        store.saveRefund({
          id: 'ref-arm-3',
          refundOf: 'exp-arm',
          title: '超额退款',
          amountCents: 1,
          occurredOn: '2026-12-13',
        }),
      err => err.code === 'REFUND_EXCEEDS_ORIGINAL',
    );
  } finally {
    await store.close();
  }
});

test('moving partially refunded expense to another project moves linked refunds and keeps cash balance unchanged', async () => {
  const { store } = await createTestStore();
  try {
    const { studio, podcast } = await seedSpecScenario(store);
    await store.saveExpense({
      id: 'exp-arm',
      title: '显示器支架',
      amountCents: 38_000,
      projectId: studio.id,
      occurredOn: '2026-12-10',
    });
    await store.saveRefund({
      id: 'ref-arm-1',
      refundOf: 'exp-arm',
      title: '支架部分退款',
      amountCents: 8_000,
      occurredOn: '2026-12-11',
    });

    // Move arm from studio -> podcast
    await store.updateEntry({
      id: 'exp-arm',
      title: '显示器支架',
      amountCents: 38_000,
      projectId: podcast.id,
      occurredOn: '2026-12-10',
    });

    const overview = await store.getOverview();
    const st = await store.getProject(studio.id);
    const pd = await store.getProject(podcast.id);
    assert.equal(overview.balanceCents, 1_638_000); // ¥16,380 unchanged
    assert.equal(st.costCents, 472_000); // ¥4,720
    assert.equal(pd.costCents, 190_000); // ¥1,900 (1600 + 380 - 80)

    const refundDetail = await store.getEntryDetail('ref-arm-1');
    assert.equal(refundDetail.entry.effectiveProjectId, podcast.id);
  } finally {
    await store.close();
  }
});

test('archiving project preserves history and allows refunds, blocks new expenses until restored', async () => {
  const { store } = await createTestStore();
  try {
    const { studio } = await seedSpecScenario(store);
    const beforeOverview = await store.getOverview();

    await store.setProjectArchived(studio.id, true);
    const afterOverview = await store.getOverview();
    assert.equal(afterOverview.balanceCents, beforeOverview.balanceCents);
    assert.equal(afterOverview.archivedProjectsCount, 1);

    // New expense on archived project rejected
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'exp-blocked',
          title: '封存后支出',
          amountCents: 1_000,
          projectId: studio.id,
          occurredOn: '2026-12-12',
        }),
      err => err.code === 'PROJECT_ARCHIVED',
    );

    // Refund on existing expense of archived project IS allowed
    await store.saveRefund({
      id: 'ref-archived-ok',
      refundOf: 'exp-desk',
      title: '升降桌价保退款',
      amountCents: 10_000,
      occurredOn: '2026-12-12',
    });
    const st = await store.getProject(studio.id);
    assert.equal(st.costCents, 462_000);

    // Restore project allows new expense again
    await store.setProjectArchived(studio.id, false);
    await store.saveExpense({
      id: 'exp-restored-ok',
      title: '理线槽',
      amountCents: 5_000,
      projectId: studio.id,
      occurredOn: '2026-12-13',
    });
    assert.equal((await store.getProject(studio.id)).costCents, 467_000);
  } finally {
    await store.close();
  }
});

test('idempotent duplicate submit, conflict detection, date guards, delete protection, and over-budget rules', async () => {
  const { store } = await createTestStore();
  try {
    const { studio } = await seedSpecScenario(store);

    // Duplicate identical UUID submit is idempotent
    const first = await store.saveExpense({
      id: 'dup-1',
      title: '插线板',
      amountCents: 9_900,
      projectId: studio.id,
      occurredOn: '2026-12-10',
    });
    const second = await store.saveExpense({
      id: 'dup-1',
      title: '插线板',
      amountCents: 9_900,
      projectId: studio.id,
      occurredOn: '2026-12-10',
    });
    assert.equal(first.id, second.id);
    const list = await store.queryEntries({ search: '插线板' });
    assert.equal(list.totalCount, 1);

    // Conflicting payload with same UUID throws CONFLICT
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'dup-1',
          title: '插线板改价',
          amountCents: 12_000,
          projectId: studio.id,
          occurredOn: '2026-12-10',
        }),
      err => err.code === 'CONFLICT',
    );

    // Invalid date / before openedOn / future date / refund before original
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'bad-date-1',
          title: '早于开户日',
          amountCents: 100,
          projectId: null,
          occurredOn: '2026-10-31',
        }),
      err => err.code === 'INVALID_DATE',
    );
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'bad-date-2',
          title: '未来日期',
          amountCents: 100,
          projectId: null,
          occurredOn: '2026-12-15',
        }),
      err => err.code === 'INVALID_DATE',
    );
    await assert.rejects(
      () =>
        store.saveRefund({
          id: 'bad-ref-date',
          refundOf: 'exp-desk',
          title: '早于原单退款',
          amountCents: 100,
          occurredOn: '2026-11-30',
        }),
      err => err.code === 'REFUND_BEFORE_ORIGINAL',
    );

    // Cannot delete expense with linked refunds
    await assert.rejects(
      () => store.deleteEntry('exp-monitor'),
      err => err.code === 'HAS_LINKED_REFUNDS',
    );

    // Cannot reduce expense below refunded amount or move date after earliest refund
    await assert.rejects(
      () =>
        store.updateEntry({
          id: 'exp-monitor',
          title: '显示器',
          amountCents: 10_000, // < 16_000 refunded
          projectId: studio.id,
          occurredOn: '2026-11-10',
        }),
      err => err.code === 'REFUND_EXCEEDS_ORIGINAL',
    );
    await assert.rejects(
      () =>
        store.updateEntry({
          id: 'exp-monitor',
          title: '显示器',
          amountCents: 328_000,
          projectId: studio.id,
          occurredOn: '2026-12-06', // > 2026-12-05 refund
        }),
      err => err.code === 'REFUND_BEFORE_ORIGINAL',
    );

    // Cannot move openedOn after earliest entry
    await assert.rejects(
      () => store.updateOpeningLedger({ openingCents: 2_000_000, openedOn: '2026-11-06' }),
      err => err.code === 'INVALID_DATE',
    );

    // Over-budget AND negative cash combined warning, then refund on over-budget project does NOT warn
    const bigPreview = await store.previewSaveExpense({
      title: '工作站主机',
      amountCents: 2_000_000, // ¥20,000 -> exceeds both studio budget and cash balance
      projectId: studio.id,
      occurredOn: '2026-12-12',
    });
    assert.equal(bigPreview.requiresConfirmation, true);
    assert.equal(bigPreview.warnings.length, 2);
    assert.ok(bigPreview.warnings.some(w => w.kind === 'over_budget'));
    assert.ok(bigPreview.warnings.some(w => w.kind === 'negative_balance'));

    await store.saveExpense({
      id: 'exp-workstation',
      title: '工作站主机',
      amountCents: 2_000_000,
      projectId: studio.id,
      occurredOn: '2026-12-12',
    });

    // Overview puts over-budget project first!
    const ov = await store.getOverview();
    assert.equal(ov.topProjects[0].id, studio.id);
    assert.ok(ov.topProjects[0].overBudgetCents > 0);

    // Refund on already over-budget project is NOT blocked or warned
    const refundPreview = await store.previewSaveRefund({
      refundOf: 'exp-workstation',
      title: '工作站补贴退款',
      amountCents: 50_000,
      occurredOn: '2026-12-13',
    });
    assert.equal(refundPreview.requiresConfirmation, false);
    assert.equal(refundPreview.warnings.length, 0);
  } finally {
    await store.close();
  }
});

test('cross-month filter, wildcard-escaped search, and cursor pagination work accurately', async () => {
  const { store } = await createTestStore();
  try {
    await seedSpecScenario(store);

    // Cross-month: monitor bought in Nov, refunded in Dec
    const nov = await store.queryEntries({ startDate: '2026-11-01', endDate: '2026-11-30' });
    const dec = await store.queryEntries({ startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.ok(nov.items.some(i => i.id === 'exp-monitor'));
    assert.ok(!nov.items.some(i => i.id === 'ref-monitor'));
    assert.ok(dec.items.some(i => i.id === 'ref-monitor'));
    assert.ok(!dec.items.some(i => i.id === 'exp-monitor'));

    // Wildcard search escaping: "%" should NOT match everything
    await store.saveExpense({
      id: 'exp-pct',
      title: '100%纯棉桌布',
      amountCents: 5_000,
      projectId: null,
      occurredOn: '2026-12-14',
    });
    const pctRes = await store.queryEntries({ search: '100%' });
    assert.equal(pctRes.totalCount, 1);
    assert.equal(pctRes.items[0].id, 'exp-pct');

    // Cursor pagination with pageSize = 2 covers all items with zero duplicates
    const seen = [];
    let cursor = null;
    while (true) {
      const page = await store.queryEntries({}, cursor, 2);
      seen.push(...page.items.map(i => i.id));
      if (!page.hasMore) break;
      cursor = page.nextCursor;
    }
    assert.equal(seen.length, new Set(seen).size);
    assert.equal(seen.length, 7);
  } finally {
    await store.close();
  }
});

test('autoExtendOpenedOn lets users back-date new or edited expenses/incomes seamlessly', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 200_000, openedOn: '2026-12-14' });
    const proj = await store.createProject({ id: 'p-chess', name: '棋牌室', budgetCents: 200_000 });

    // Adding an expense dated earlier than today's openedOn succeeds and pulls openedOn back
    const saved = await store.saveExpense({
      id: 'exp-sign',
      title: '招牌',
      amountCents: 27_800,
      projectId: proj.id,
      occurredOn: '2026-12-10',
      autoExtendOpenedOn: true,
    });
    assert.equal(saved.occurredOn, '2026-12-10');
    assert.equal((await store.getLedgerConfig()).openedOn, '2026-12-10');

    // Editing that expense to an even earlier date also updates openedOn atomically
    const updated = await store.updateEntry({
      id: 'exp-sign',
      title: '招牌',
      amountCents: 27_800,
      projectId: proj.id,
      occurredOn: '2026-12-01',
      autoExtendOpenedOn: true,
    });
    assert.equal(updated.occurredOn, '2026-12-01');
    assert.equal((await store.getLedgerConfig()).openedOn, '2026-12-01');

    // Future dates are still strictly rejected
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'exp-future',
          title: '未来消费',
          amountCents: 1_000,
          projectId: proj.id,
          occurredOn: '2026-12-15',
          autoExtendOpenedOn: true,
        }),
      err => err.code === 'INVALID_DATE',
    );
  } finally {
    await store.close();
  }
});

test('multi-currency base currency and foreign-currency entries persist, convert, edit, and refund cleanly', async () => {
  const { store } = await createTestStore();
  try {
    const config = await store.initializeLedger({ openingCents: 1_000_000, openedOn: '2026-12-01' });
    assert.equal(config.currency, 'CNY');

    const proj = await store.createProject({ id: 'p-intl', name: '海外采购', budgetCents: 200_000 });

    // Record a USD expense: $50.00 * 7.25 = ¥362.50
    const saved = await store.saveExpense({
      id: 'exp-usd',
      title: '云服务订阅',
      amountCents: 36_250,
      projectId: proj.id,
      occurredOn: '2026-12-05',
      originalCurrency: 'USD',
      originalAmountCents: 5_000,
      exchangeRate: '7.2500',
    });
    assert.equal(saved.amountCents, 36_250);
    assert.equal(saved.originalCurrency, 'USD');
    assert.equal(saved.originalAmountCents, 5_000);
    assert.equal(saved.exchangeRate, '7.25');

    // Duplicate identical submit is idempotent; conflicting exchange rate throws CONFLICT
    const dup = await store.saveExpense({
      id: 'exp-usd',
      title: '云服务订阅',
      amountCents: 36_250,
      projectId: proj.id,
      occurredOn: '2026-12-05',
      originalCurrency: 'USD',
      originalAmountCents: 5_000,
      exchangeRate: '7.25',
    });
    assert.equal(dup.id, saved.id);
    await assert.rejects(
      () =>
        store.saveExpense({
          id: 'exp-usd',
          title: '云服务订阅',
          amountCents: 36_250,
          projectId: proj.id,
          occurredOn: '2026-12-05',
          originalCurrency: 'USD',
          originalAmountCents: 5_000,
          exchangeRate: '7.3',
        }),
      err => err.code === 'CONFLICT',
    );

    // Updating title without foreign fields preserves existing foreign metadata when amount is unchanged
    const renamed = await store.updateEntry({
      id: 'exp-usd',
      title: '云服务器年费',
      amountCents: 36_250,
      projectId: proj.id,
      occurredOn: '2026-12-05',
    });
    assert.equal(renamed.originalCurrency, 'USD');
    assert.equal(renamed.originalAmountCents, 5_000);
    assert.equal(renamed.exchangeRate, '7.25');

    // Record a USD refund: $10.00 * 7.20 = ¥72.00
    const refund = await store.saveRefund({
      id: 'ref-usd',
      refundOf: 'exp-usd',
      title: '云服务退款',
      amountCents: 7_200,
      occurredOn: '2026-12-08',
      originalCurrency: 'USD',
      originalAmountCents: 1_000,
      exchangeRate: '7.20',
    });
    assert.equal(refund.originalCurrency, 'USD');
    assert.equal(refund.originalAmountCents, 1_000);
    assert.equal(refund.exchangeRate, '7.2');

    // Project net cost = 362.50 - 72.00 = 290.50; balance = 10000 - 290.50 = 9709.50
    const updatedProj = await store.getProject(proj.id);
    assert.equal(updatedProj.costCents, 29_050);
    const overview = await store.getOverview();
    assert.equal(overview.balanceCents, 970_950);

    // Clearing foreign currency back to base currency clears all 3 columns
    const cleared = await store.updateEntry({
      id: 'ref-usd',
      title: '云服务人民币退款',
      amountCents: 7_200,
      occurredOn: '2026-12-08',
      originalCurrency: null,
      originalAmountCents: null,
      exchangeRate: null,
    });
    assert.equal(cleared.originalCurrency, null);
    assert.equal(cleared.originalAmountCents, null);
    assert.equal(cleared.exchangeRate, null);

    // Switching ledger base currency updates config & preview currency
    const openPreview = await store.previewUpdateOpeningLedger({
      openingCents: 1_000_000,
      currency: 'HKD',
    });
    assert.equal(openPreview.currency, 'HKD');
    const updatedLedger = await store.updateOpeningLedger({
      openingCents: 1_000_000,
      currency: 'HKD',
    });
    assert.equal(updatedLedger.currency, 'HKD');
    assert.equal((await store.getOverview()).ledger.currency, 'HKD');
  } finally {
    await store.close();
  }
});

test('project-linked income preserves accounting identity, keeps cost/budget isolated, and tracks net profit & payback', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 1_000_000, openedOn: '2026-12-01' });
    const chess = await store.createProject({
      id: 'p-chess',
      name: '棋牌室分店',
      budgetCents: 500_000,
    });

    await store.saveExpense({
      id: 'exp-tables',
      title: '自动麻将机',
      amountCents: 300_000,
      projectId: chess.id,
      occurredOn: '2026-12-02',
    });

    // Preview project-linked income with empty title + roomName + cross-midnight session
    const preview1 = await store.previewSaveIncome({
      title: '',
      amountCents: 180_000,
      projectId: chess.id,
      paymentChannel: 'wechat',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      occurredOn: '2026-12-10',
    });
    assert.equal(preview1.projectedBalanceCents, 880_000);
    assert.equal(preview1.warnings.length, 0);
    assert.equal(preview1.requiresConfirmation, false);
    assert.equal(preview1.affectedProjects.length, 1);
    assert.equal(preview1.affectedProjects[0].projectedCostCents, 300_000);
    assert.equal(preview1.affectedProjects[0].projectedRemainingCents, 200_000);
    assert.equal(preview1.affectedProjects[0].currentIncomeCents, 0);
    assert.equal(preview1.affectedProjects[0].incomeDeltaCents, 180_000);
    assert.equal(preview1.affectedProjects[0].projectedIncomeCents, 180_000);
    assert.equal(preview1.affectedProjects[0].currentNetProfitCents, -300_000);
    assert.equal(preview1.affectedProjects[0].projectedNetProfitCents, -120_000);

    const saved1 = await store.saveIncome({
      id: 'inc-888',
      title: '',
      amountCents: 180_000,
      projectId: chess.id,
      paymentChannel: 'wechat',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      occurredOn: '2026-12-10',
    });
    assert.equal(saved1.title, '888房 · 房费');
    assert.equal(saved1.paymentChannel, 'wechat');
    assert.equal(saved1.roomName, '888');
    assert.equal(saved1.checkInTime, '22:00');
    assert.equal(saved1.checkOutTime, '02:30');
    assert.equal(saved1.durationMinutes, 270);
    assert.equal(saved1.effectiveProjectId, chess.id);
    assert.equal(saved1.incomeDeltaCents, 180_000);

    // Budget and net cost remain strictly untouched by project income
    let proj = await store.getProject(chess.id);
    assert.equal(proj.costCents, 300_000);
    assert.equal(proj.remainingCents, 200_000);
    assert.equal(proj.incomeCents, 180_000);
    assert.equal(proj.incomeCount, 1);
    assert.equal(proj.netProfitCents, -120_000);
    assert.equal(proj.paybackPercent, 60);
    assert.equal(proj.paybackProgressValue, 0.6);

    // Second income pushes project into positive profit (380k income - 300k cost = +80k)
    const saved2 = await store.saveIncome({
      id: 'inc-vip',
      title: '   ',
      amountCents: 200_000,
      projectId: chess.id,
      paymentChannel: 'douyin',
      roomName: 'VIP包',
      occurredOn: '2026-12-11',
    });
    assert.equal(saved2.title, 'VIP包 · 房费');
    assert.equal(saved2.durationMinutes, null);

    proj = await store.getProject(chess.id);
    assert.equal(proj.costCents, 300_000);
    assert.equal(proj.remainingCents, 200_000);
    assert.equal(proj.incomeCents, 380_000);
    assert.equal(proj.incomeCount, 2);
    assert.equal(proj.netProfitCents, 80_000);
    assert.equal(proj.paybackPercent, 127);
    assert.equal(proj.paybackProgressValue, 1);

    // Global accounting identity holds
    const overview = await store.getOverview();
    assert.equal(overview.balanceCents, 1_080_000);
    assert.equal(overview.totalIncomeCents, 380_000);
    assert.equal(overview.allProjectsNetCostCents, 300_000);
    assert.equal(overview.nonProjectNetExpenseCents, 0);

    // Project timeline includes incomes, while listProjectExpenses excludes incomes
    const timeline = await store.listProjectTimeline(chess.id);
    const expensesOnly = await store.listProjectExpenses(chess.id);
    assert.equal(timeline.length, 3);
    assert.equal(expensesOnly.length, 1);

    // Idempotent duplicate income submit vs CONFLICT on changed channel/room/session
    const dupInc = await store.saveIncome({
      id: 'inc-888',
      title: '',
      amountCents: 180_000,
      projectId: chess.id,
      paymentChannel: 'wechat',
      roomName: '888',
      checkInTime: '22:00',
      checkOutTime: '02:30',
      occurredOn: '2026-12-10',
    });
    assert.equal(dupInc.id, saved1.id);
    await assert.rejects(
      () =>
        store.saveIncome({
          id: 'inc-888',
          title: '',
          amountCents: 180_000,
          projectId: chess.id,
          paymentChannel: 'alipay',
          roomName: '888',
          checkInTime: '22:00',
          checkOutTime: '02:30',
          occurredOn: '2026-12-10',
        }),
      err => err.code === 'CONFLICT',
    );

    // Unselected room with empty title still throws INVALID_INPUT
    await assert.rejects(
      () =>
        store.saveIncome({
          id: 'inc-empty-title',
          title: '   ',
          amountCents: 5_000,
          paymentChannel: 'cash',
          occurredOn: '2026-12-11',
        }),
      err => err.code === 'INVALID_INPUT',
    );
  } finally {
    await store.close();
  }
});

test('updateEntry and delete previews handle project income moves, undefined-preserve vs null-clear, and archived guards', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 1_000_000, openedOn: '2026-12-01' });
    const projA = await store.createProject({ id: 'p-a', name: 'A店', budgetCents: 400_000 });
    const projB = await store.createProject({ id: 'p-b', name: 'B店', budgetCents: 400_000 });
    const archivedProj = await store.createProject({
      id: 'p-arch',
      name: '已停业店',
      budgetCents: 100_000,
    });

    await store.saveExpense({
      id: 'exp-a',
      title: 'A店成本',
      amountCents: 100_000,
      projectId: projA.id,
      occurredOn: '2026-12-01',
    });

    await store.saveIncome({
      id: 'inc-move',
      title: '888包场',
      amountCents: 20_000,
      projectId: projA.id,
      paymentChannel: 'alipay',
      roomName: '888',
      checkInTime: '14:00',
      checkOutTime: '18:30',
      occurredOn: '2026-12-05',
    });

    // Omitting optional income fields (undefined) preserves existing metadata; empty title auto-generates from roomName
    const preserved = await store.updateEntry({
      id: 'inc-move',
      title: '',
      amountCents: 20_000,
      occurredOn: '2026-12-05',
    });
    assert.equal(preserved.title, '888房 · 房费');
    assert.equal(preserved.projectId, projA.id);
    assert.equal(preserved.paymentChannel, 'alipay');
    assert.equal(preserved.roomName, '888');
    assert.equal(preserved.checkInTime, '14:00');
    assert.equal(preserved.checkOutTime, '18:30');
    assert.equal(preserved.durationMinutes, 270);

    // Preview moving income from projA -> projB with updated amount 35_000
    const movePreview = await store.previewUpdateEntry({
      id: 'inc-move',
      title: '888房 · 房费',
      amountCents: 35_000,
      projectId: projB.id,
      occurredOn: '2026-12-05',
    });
    assert.equal(movePreview.balanceDeltaCents, 15_000);
    const impactA = movePreview.affectedProjects.find(p => p.projectId === projA.id);
    const impactB = movePreview.affectedProjects.find(p => p.projectId === projB.id);
    assert.equal(impactA.incomeDeltaCents, -20_000);
    assert.equal(impactA.projectedIncomeCents, 0);
    assert.equal(impactA.projectedNetProfitCents, -100_000);
    assert.equal(impactB.incomeDeltaCents, 35_000);
    assert.equal(impactB.projectedIncomeCents, 35_000);
    assert.equal(impactB.projectedNetProfitCents, 35_000);

    await store.updateEntry({
      id: 'inc-move',
      title: '888房 · 房费',
      amountCents: 35_000,
      projectId: projB.id,
      occurredOn: '2026-12-05',
    });
    assert.equal((await store.getProject(projA.id)).incomeCents, 0);
    assert.equal((await store.getProject(projA.id)).netProfitCents, -100_000);
    const projBAfter = await store.getProject(projB.id);
    assert.equal(projBAfter.incomeCents, 35_000);
    assert.equal(projBAfter.netProfitCents, 35_000);
    assert.equal(projBAfter.paybackPercent, 100);
    assert.equal(projBAfter.paybackProgressValue, 1);

    // Preview delete project-linked income predicts project income & net profit drop
    const delPreview = await store.previewDeleteEntry('inc-move');
    assert.equal(delPreview.balanceDeltaCents, -35_000);
    assert.equal(delPreview.affectedProjects[0].projectId, projB.id);
    assert.equal(delPreview.affectedProjects[0].incomeDeltaCents, -35_000);
    assert.equal(delPreview.affectedProjects[0].projectedIncomeCents, 0);
    assert.equal(delPreview.affectedProjects[0].projectedNetProfitCents, 0);

    // Explicit null clears channel, room, session, and projectId
    const cleared = await store.updateEntry({
      id: 'inc-move',
      title: '共享杂项收入',
      amountCents: 35_000,
      projectId: null,
      paymentChannel: null,
      roomName: null,
      checkInTime: null,
      checkOutTime: null,
      occurredOn: '2026-12-05',
    });
    assert.equal(cleared.projectId, null);
    assert.equal(cleared.paymentChannel, null);
    assert.equal(cleared.roomName, null);
    assert.equal(cleared.checkInTime, null);
    assert.equal(cleared.checkOutTime, null);
    assert.equal(cleared.durationMinutes, null);
    assert.equal((await store.getProject(projB.id)).incomeCents, 0);

    // Archived project blocks new income and moving income into it, but allows editing existing income on it
    await store.saveIncome({
      id: 'inc-arch-existing',
      title: '停业前房费',
      amountCents: 10_000,
      projectId: archivedProj.id,
      paymentChannel: 'cash',
      occurredOn: '2026-12-02',
    });
    await store.setProjectArchived(archivedProj.id, true);

    await assert.rejects(
      () =>
        store.previewSaveIncome({
          title: '封存后预览',
          amountCents: 10_000,
          projectId: archivedProj.id,
          paymentChannel: 'wechat',
          occurredOn: '2026-12-10',
        }),
      err => err.code === 'PROJECT_ARCHIVED',
    );
    await assert.rejects(
      () =>
        store.saveIncome({
          id: 'inc-arch-blocked',
          title: '封存后收入',
          amountCents: 10_000,
          projectId: archivedProj.id,
          paymentChannel: 'wechat',
          occurredOn: '2026-12-10',
        }),
      err => err.code === 'PROJECT_ARCHIVED',
    );
    await assert.rejects(
      () =>
        store.updateEntry({
          id: 'inc-move',
          title: '强行移入已归档项目',
          amountCents: 35_000,
          projectId: archivedProj.id,
          occurredOn: '2026-12-05',
        }),
      err => err.code === 'PROJECT_ARCHIVED',
    );

    const editedOnArchived = await store.updateEntry({
      id: 'inc-arch-existing',
      title: '停业前房费（已核对）',
      amountCents: 12_000,
      occurredOn: '2026-12-02',
    });
    assert.equal(editedOnArchived.projectId, archivedProj.id);
    assert.equal(editedOnArchived.amountCents, 12_000);
  } finally {
    await store.close();
  }
});

test('room CRUD, duplicate name conflict, reorder validation, delete compaction, and used room names', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 0, openedOn: '2026-12-01' });
    assert.deepEqual(await store.listRooms(), []);

    const r1 = await store.createRoom({ id: 'room-1', name: '888' });
    const r2 = await store.createRoom({ id: 'room-2', name: 'VIP1' });
    const r3 = await store.createRoom({ id: 'room-3', name: '大包' });
    assert.deepEqual(
      [r1, r2, r3].map(r => [r.name, r.sortOrder]),
      [
        ['888', 0],
        ['VIP1', 1],
        ['大包', 2],
      ],
    );

    // Idempotent repeat create with same id & name
    const r1Again = await store.createRoom({ id: 'room-1', name: ' 888 ' });
    assert.equal(r1Again.id, 'room-1');

    // Duplicate room name with different id or conflicting id with different name throws CONFLICT
    await assert.rejects(
      () => store.createRoom({ id: 'room-dup', name: '888' }),
      err => err.code === 'CONFLICT',
    );
    await assert.rejects(
      () => store.createRoom({ id: 'room-1', name: '999' }),
      err => err.code === 'CONFLICT',
    );
    await assert.rejects(
      () => store.createRoom({ name: '   ' }),
      err => err.code === 'INVALID_INPUT',
    );

    // Update room name & duplicate guard
    const renamed = await store.updateRoom({ id: 'room-2', name: 'VIP包' });
    assert.equal(renamed.name, 'VIP包');
    await assert.rejects(
      () => store.updateRoom({ id: 'room-2', name: '888' }),
      err => err.code === 'CONFLICT',
    );
    await assert.rejects(
      () => store.updateRoom({ id: 'room-missing', name: '新包' }),
      err => err.code === 'NOT_FOUND',
    );

    // Reorder rooms & reject duplicate/mismatched IDs
    const reordered = await store.reorderRooms(['room-3', 'room-1', 'room-2']);
    assert.deepEqual(
      reordered.map(r => [r.id, r.name, r.sortOrder]),
      [
        ['room-3', '大包', 0],
        ['room-1', '888', 1],
        ['room-2', 'VIP包', 2],
      ],
    );
    await assert.rejects(
      () => store.reorderRooms(['room-3', 'room-3', 'room-2']),
      err => err.code === 'INVALID_INPUT',
    );
    await assert.rejects(
      () => store.reorderRooms(['room-3', 'room-1']),
      err => err.code === 'INVALID_INPUT',
    );

    // Delete missing room throws NOT_FOUND; deleting existing room compacts sortOrder 0..n-1
    await assert.rejects(
      () => store.deleteRoom('no-such-room'),
      err => err.code === 'NOT_FOUND',
    );
    await store.deleteRoom('room-1');
    const remaining = await store.listRooms();
    assert.deepEqual(
      remaining.map(r => [r.id, r.sortOrder]),
      [
        ['room-3', 0],
        ['room-2', 1],
      ],
    );

    // listUsedRoomNames reflects distinct room names recorded in entries
    await store.saveIncome({
      id: 'inc-used-1',
      title: '',
      amountCents: 10_000,
      paymentChannel: 'wechat',
      roomName: 'VIP包',
      occurredOn: '2026-12-10',
    });
    await store.saveIncome({
      id: 'inc-used-2',
      title: '',
      amountCents: 12_000,
      paymentChannel: 'cash',
      roomName: '临时889',
      occurredOn: '2026-12-11',
    });
    await store.saveIncome({
      id: 'inc-used-3',
      title: '',
      amountCents: 10_000,
      paymentChannel: 'wechat',
      roomName: 'VIP包',
      occurredOn: '2026-12-12',
    });
    assert.deepEqual(await store.listUsedRoomNames(), ['VIP包', '临时889']);
  } finally {
    await store.close();
  }
});

test('concurrent Promise.allSettled mix of failing and succeeding operations does not poison LedgerStore queue', async () => {
  const { store } = await createTestStore();
  try {
    await store.initializeLedger({ openingCents: 50_000, openedOn: '2026-12-01' });
    const r1 = await store.createRoom({ id: 'q-r1', name: '888' });
    const r2 = await store.createRoom({ id: 'q-r2', name: '999' });

    const settled = await Promise.allSettled([
      store.createRoom({ id: 'q-dup', name: '888' }), // CONFLICT
      store.saveIncome({
        id: 'q-inc-1',
        title: '',
        amountCents: 20_000,
        paymentChannel: 'wechat',
        roomName: r1.name,
        occurredOn: '2026-12-10',
      }),
      store.reorderRooms(['q-r1', 'q-r1']), // INVALID_INPUT
      store.saveIncome({
        id: 'q-inc-2',
        title: '',
        amountCents: 15_000,
        paymentChannel: 'alipay',
        roomName: r2.name,
        occurredOn: '2026-12-11',
      }),
      store.deleteRoom('q-missing'), // NOT_FOUND
    ]);

    assert.equal(settled[0].status, 'rejected');
    assert.equal(settled[0].reason.code, 'CONFLICT');
    assert.equal(settled[1].status, 'fulfilled');
    assert.equal(settled[2].status, 'rejected');
    assert.equal(settled[2].reason.code, 'INVALID_INPUT');
    assert.equal(settled[3].status, 'fulfilled');
    assert.equal(settled[4].status, 'rejected');
    assert.equal(settled[4].reason.code, 'NOT_FOUND');

    // Subsequent writes succeed normally
    const reordered = await store.reorderRooms(['q-r2', 'q-r1']);
    assert.deepEqual(
      reordered.map(r => [r.id, r.sortOrder]),
      [
        ['q-r2', 0],
        ['q-r1', 1],
      ],
    );
    const followUp = await store.saveIncome({
      id: 'q-inc-3',
      title: '茶水费',
      amountCents: 5_000,
      paymentChannel: 'cash',
      occurredOn: '2026-12-12',
    });
    assert.equal(followUp.amountCents, 5_000);
    assert.equal((await store.getOverview()).balanceCents, 90_000);
  } finally {
    await store.close();
  }
});
