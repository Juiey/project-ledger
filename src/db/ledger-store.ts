import { validateBackupDocument } from '../backup/validate';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../ledger/currencies';
import { compareDateStrings, type DatePreset, getTodayDateString } from '../ledger/dates';
import { assertValidCents, formatCents } from '../ledger/money';
import {
  buildImpactPreview,
  normalizeCurrencyCode,
  normalizeForeignCurrencyFields,
  normalizeOptionalText,
  normalizePaymentChannel,
  normalizeQuantity,
  normalizeRequiredRoomName,
  normalizeRequiredText,
  normalizeRoomName,
  normalizeRoomSessionFields,
  resolveIncomeTitle,
  validateOccurredOn,
  validateOpeningDate,
  validateProjectFields,
} from '../ledger/rules';
import {
  type BackupDocumentV3,
  type CreateProjectInput,
  type CreateRoomInput,
  type EntryDetail,
  type EntryFilter,
  type EntryKind,
  type EntryListItem,
  type EntryPageCursor,
  type ExpenseAnalytics,
  type FilteredEntriesResult,
  type ForeignCurrencyFields,
  type ImpactPreview,
  type LedgerConfig,
  LedgerError,
  type LedgerOverview,
  type PaymentChannel,
  type ProjectSummary,
  type RevenueAnalytics,
  type RoomRecord,
  type SaveExpenseInput,
  type SaveIncomeInput,
  type SaveRefundInput,
  type UpdateEntryInput,
  type UpdateProjectInput,
  type UpdateRoomInput,
} from '../ledger/types';
import { migrateDatabase } from './migrate';
import {
  exportRawLedgerData,
  getCashSummary,
  getEarliestEntryDate,
  getEntryDetail,
  getEntryListItem,
  getExpenseAnalytics,
  getLedgerConfig,
  getLedgerOverview,
  getProjectSummary,
  getRevenueAnalytics,
  listProjectExpenses,
  listProjectSummaries,
  listProjectTimelineEntries,
  listRooms,
  listUsedRoomNames,
  queryFilteredEntries,
} from './queries';
import { type SqlConnection } from './sqlite';

export type LedgerStoreOptions = {
  nowMs?: () => number;
  getToday?: () => string;
  generateId?: () => string;
};

type RawEntryRow = {
  id: string;
  kind: EntryKind;
  title: string;
  amount_cents: number;
  project_id: string | null;
  refund_of: string | null;
  quantity: number;
  merchant: string | null;
  note: string | null;
  occurred_on: string;
  original_currency: string | null;
  original_amount_cents: number | null;
  exchange_rate: string | null;
  payment_channel: string | null;
  room_name: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  duration_minutes: number | null;
  created_at: number;
  updated_at: number;
};

type RawRoomRow = {
  id: string;
  name: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type RawProjectRow = {
  id: string;
  name: string;
  budget_cents: number;
  archived_at: number | null;
  created_at: number;
  updated_at: number;
};

function defaultGenerateId(): string {
  const cryptoObj = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const part = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${part()}${part()}-${part()}-4${part().slice(1)}-8${part().slice(1)}-${part()}${part()}${part()}`;
}

export class LedgerStore {
  private readonly conn: SqlConnection;
  private readonly nowMs: () => number;
  private readonly getToday: () => string;
  private readonly generateId: () => string;
  private queue: Promise<unknown> = Promise.resolve();
  private revision = 0;
  private initialized = false;
  private readonly listeners = new Set<(revision: number) => void>();

  constructor(conn: SqlConnection, options: LedgerStoreOptions = {}) {
    this.conn = conn;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.getToday = options.getToday ?? (() => getTodayDateString());
    this.generateId = options.generateId ?? defaultGenerateId;
  }

  getRevision(): number {
    return this.revision;
  }

  subscribe(listener: (revision: number) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private bumpRevision(): void {
    this.revision += 1;
    for (const listener of this.listeners) {
      listener(this.revision);
    }
  }

  /**
   * Serializes all reads and writes on the single SQLite connection so no
   * concurrent query can interleave with a running transaction.
   */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async init(): Promise<void> {
    await this.enqueue(async () => {
      if (this.initialized) return;
      await migrateDatabase(this.conn);
      this.initialized = true;
    });
  }

  async close(): Promise<void> {
    await this.enqueue(async () => {
      await this.conn.closeAsync();
      this.initialized = false;
    });
  }

  private async requireLedger(): Promise<LedgerConfig> {
    const config = await getLedgerConfig(this.conn);
    if (!config) {
      throw new LedgerError('NOT_INITIALIZED', '账本尚未完成初始资金设置');
    }
    return config;
  }

  private async verifyConsistency(): Promise<void> {
    const fkIssues = await this.conn.getAllAsync<Record<string, unknown>>('PRAGMA foreign_key_check;');
    if (fkIssues.length > 0) {
      throw new LedgerError('CONSISTENCY_ERROR', '数据库外键完整性校验失败，本次修改已回滚');
    }
    const summary = await getCashSummary(this.conn);
    if (!summary) {
      throw new LedgerError('CONSISTENCY_ERROR', '缺少账本配置记录，本次修改已回滚');
    }
  }

  // ---- Reads ----

  async getLedgerConfig(): Promise<LedgerConfig | null> {
    return this.enqueue(() => getLedgerConfig(this.conn));
  }

  async getOverview(): Promise<LedgerOverview | null> {
    return this.enqueue(() => getLedgerOverview(this.conn));
  }

  async listProjects(status: 'all' | 'active' | 'archived' = 'all'): Promise<ProjectSummary[]> {
    return this.enqueue(() => listProjectSummaries(this.conn, status));
  }

  async getProject(projectId: string): Promise<ProjectSummary | null> {
    return this.enqueue(() => getProjectSummary(this.conn, projectId));
  }

  async listProjectExpenses(projectId: string): Promise<EntryListItem[]> {
    return this.enqueue(() => listProjectExpenses(this.conn, projectId));
  }

  async listProjectTimeline(projectId: string): Promise<EntryListItem[]> {
    return this.enqueue(() => listProjectTimelineEntries(this.conn, projectId));
  }

  async queryEntries(
    filter: EntryFilter = {},
    cursor: EntryPageCursor | null = null,
    pageSize = 50,
  ): Promise<FilteredEntriesResult> {
    return this.enqueue(() => queryFilteredEntries(this.conn, filter, cursor, pageSize));
  }

  async getEntryDetail(entryId: string): Promise<EntryDetail | null> {
    return this.enqueue(() => getEntryDetail(this.conn, entryId));
  }

  async getEarliestEntryDate(): Promise<string | null> {
    return this.enqueue(() => getEarliestEntryDate(this.conn));
  }

  async getExpenseAnalytics(period: DatePreset = 'thisMonth'): Promise<ExpenseAnalytics | null> {
    return this.enqueue(() => getExpenseAnalytics(this.conn, period, this.getToday()));
  }

  async getRevenueAnalytics(period: DatePreset = 'thisMonth'): Promise<RevenueAnalytics | null> {
    return this.enqueue(() => getRevenueAnalytics(this.conn, period, this.getToday()));
  }

  async listRooms(): Promise<RoomRecord[]> {
    return this.enqueue(() => listRooms(this.conn));
  }

  async listUsedRoomNames(): Promise<string[]> {
    return this.enqueue(() => listUsedRoomNames(this.conn));
  }

  async exportBackupDocument(): Promise<BackupDocumentV3> {
    return this.enqueue(async () => {
      const raw = await exportRawLedgerData(this.conn);
      if (!raw.ledger) {
        throw new LedgerError('NOT_INITIALIZED', '账本尚未完成开户，无法导出备份');
      }
      return {
        format: 'project-ledger-backup',
        version: 3,
        exportedAt: new Date(this.nowMs()).toISOString(),
        currency: raw.ledger.currency,
        ledger: raw.ledger,
        projects: raw.projects,
        rooms: raw.rooms,
        entries: raw.entries,
      };
    });
  }

  // ---- Ledger Opening ----

  async initializeLedger(input: {
    openingCents: number;
    openedOn?: string;
    currency?: CurrencyCode;
  }): Promise<LedgerConfig> {
    const result = await this.enqueue(async () => {
      const currency =
        input.currency === undefined
          ? DEFAULT_CURRENCY
          : normalizeCurrencyCode(input.currency, '主币种');
      assertValidCents(input.openingCents, { allowZero: true, label: '初始资金', currency });
      const today = this.getToday();
      const openedOn = input.openedOn ?? today;
      validateOpeningDate(openedOn, null, today);

      await this.conn.withTransactionAsync(async () => {
        const existing = await getLedgerConfig(this.conn);
        if (existing) {
          throw new LedgerError('ALREADY_INITIALIZED', '账本已完成初始设置，请在设置页修改初始资金');
        }
        await this.conn.runAsync(
          `INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, ?, ?, ?);`,
          [input.openingCents, openedOn, currency],
        );
        await this.verifyConsistency();
      });

      const created = await getLedgerConfig(this.conn);
      if (!created) {
        throw new LedgerError('CONSISTENCY_ERROR', '初始化账本失败');
      }
      return created;
    });
    this.bumpRevision();
    return result;
  }

  async previewUpdateOpeningLedger(input: {
    openingCents: number;
    openedOn?: string;
    currency?: CurrencyCode;
  }): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const summary = await getCashSummary(this.conn);
      if (!summary) {
        throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
      }
      const nextCurrency =
        input.currency === undefined
          ? summary.ledger.currency
          : normalizeCurrencyCode(input.currency, '主币种');
      assertValidCents(input.openingCents, {
        allowZero: true,
        label: '初始资金',
        currency: nextCurrency,
      });
      const earliest = await getEarliestEntryDate(this.conn);
      const openedOn = input.openedOn ?? summary.ledger.openedOn;
      validateOpeningDate(openedOn, earliest, this.getToday());

      const delta = input.openingCents - summary.ledger.openingCents;
      return buildImpactPreview({
        currency: nextCurrency,
        currentBalanceCents: summary.balanceCents,
        balanceDeltaCents: delta,
        projectChanges: [],
      });
    });
  }

  async updateOpeningLedger(input: {
    openingCents: number;
    openedOn?: string;
    currency?: CurrencyCode;
  }): Promise<LedgerConfig> {
    const result = await this.enqueue(async () => {
      const today = this.getToday();

      await this.conn.withTransactionAsync(async () => {
        const existing = await this.requireLedger();
        const nextCurrency =
          input.currency === undefined
            ? existing.currency
            : normalizeCurrencyCode(input.currency, '主币种');
        assertValidCents(input.openingCents, {
          allowZero: true,
          label: '初始资金',
          currency: nextCurrency,
        });
        const earliest = await getEarliestEntryDate(this.conn);
        const nextOpenedOn = input.openedOn ?? existing.openedOn;
        validateOpeningDate(nextOpenedOn, earliest, today);

        await this.conn.runAsync(
          `UPDATE ledger SET opening_cents = ?, opened_on = ?, currency = ? WHERE id = 1;`,
          [input.openingCents, nextOpenedOn, nextCurrency],
        );
        await this.verifyConsistency();
      });

      return this.requireLedger();
    });
    this.bumpRevision();
    return result;
  }

  // ---- Projects ----

  async createProject(input: CreateProjectInput): Promise<ProjectSummary> {
    const { name, budgetCents } = validateProjectFields(input.name, input.budgetCents);
    const id = input.id?.trim() || this.generateId();

    const result = await this.enqueue(async () => {
      let createdNew = false;

      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existing = await this.conn.getFirstAsync<RawProjectRow>(
          'SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects WHERE id = ?;',
          [id],
        );
        if (existing) {
          if (existing.name === name && existing.budget_cents === budgetCents) {
            return;
          }
          throw new LedgerError('CONFLICT', '存在相同编号但内容不同的项目记录，请重试');
        }

        const now = this.nowMs();
        await this.conn.runAsync(
          `INSERT INTO projects (id, name, budget_cents, archived_at, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?);`,
          [id, name, budgetCents, now, now],
        );
        createdNew = true;
        await this.verifyConsistency();
      });

      const summary = await getProjectSummary(this.conn, id);
      if (!summary) {
        throw new LedgerError('CONSISTENCY_ERROR', '项目保存后读取失败');
      }
      return { summary, createdNew };
    });

    if (result.createdNew) {
      this.bumpRevision();
    }
    return result.summary;
  }

  async updateProject(input: UpdateProjectInput): Promise<ProjectSummary> {
    const { name, budgetCents } = validateProjectFields(input.name, input.budgetCents);

    const summary = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existing = await this.conn.getFirstAsync<RawProjectRow>(
          'SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects WHERE id = ?;',
          [input.id],
        );
        if (!existing) {
          throw new LedgerError('NOT_FOUND', '项目不存在或已被移除');
        }
        await this.conn.runAsync(
          'UPDATE projects SET name = ?, budget_cents = ?, updated_at = ? WHERE id = ?;',
          [name, budgetCents, this.nowMs(), input.id],
        );
        await this.verifyConsistency();
      });

      const updated = await getProjectSummary(this.conn, input.id);
      if (!updated) {
        throw new LedgerError('CONSISTENCY_ERROR', '项目更新后读取失败');
      }
      return updated;
    });

    this.bumpRevision();
    return summary;
  }

  async setProjectArchived(projectId: string, archived: boolean): Promise<ProjectSummary> {
    const summary = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existing = await this.conn.getFirstAsync<RawProjectRow>(
          'SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects WHERE id = ?;',
          [projectId],
        );
        if (!existing) {
          throw new LedgerError('NOT_FOUND', '项目不存在');
        }
        const now = this.nowMs();
        await this.conn.runAsync(
          'UPDATE projects SET archived_at = ?, updated_at = ? WHERE id = ?;',
          [archived ? now : null, now, projectId],
        );
        await this.verifyConsistency();
      });

      const updated = await getProjectSummary(this.conn, projectId);
      if (!updated) {
        throw new LedgerError('CONSISTENCY_ERROR', '项目状态更新后读取失败');
      }
      return updated;
    });

    this.bumpRevision();
    return summary;
  }

  // ---- Rooms ----

  async createRoom(input: CreateRoomInput): Promise<RoomRecord> {
    const name = normalizeRequiredRoomName(input.name);
    const id = input.id?.trim() || this.generateId();

    const result = await this.enqueue(async () => {
      let createdNew = false;

      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existingById = await this.conn.getFirstAsync<RawRoomRow>(
          'SELECT id, name, sort_order, created_at, updated_at FROM rooms WHERE id = ?;',
          [id],
        );
        if (existingById) {
          if (existingById.name === name) {
            return;
          }
          throw new LedgerError('CONFLICT', '存在相同编号但名称不同的房间记录，请重试');
        }

        const existingByName = await this.conn.getFirstAsync<{ id: string }>(
          'SELECT id FROM rooms WHERE name = ?;',
          [name],
        );
        if (existingByName) {
          throw new LedgerError('CONFLICT', `房间“${name}”已存在`);
        }

        const orderRow = await this.conn.getFirstAsync<{ next_order: number }>(
          'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM rooms;',
        );
        const sortOrder = orderRow?.next_order ?? 0;
        const now = this.nowMs();
        await this.conn.runAsync(
          `INSERT INTO rooms (id, name, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?);`,
          [id, name, sortOrder, now, now],
        );
        createdNew = true;
        await this.verifyConsistency();
      });

      const saved = await this.conn.getFirstAsync<RawRoomRow>(
        'SELECT id, name, sort_order, created_at, updated_at FROM rooms WHERE id = ?;',
        [id],
      );
      if (!saved) {
        throw new LedgerError('CONSISTENCY_ERROR', '房间保存后读取失败');
      }
      const room: RoomRecord = {
        id: saved.id,
        name: saved.name,
        sortOrder: saved.sort_order,
        createdAt: saved.created_at,
        updatedAt: saved.updated_at,
      };
      return { room, createdNew };
    });

    if (result.createdNew) {
      this.bumpRevision();
    }
    return result.room;
  }

  async updateRoom(input: UpdateRoomInput): Promise<RoomRecord> {
    const id = normalizeRequiredText(input.id, '房间编号', 64);
    const name = normalizeRequiredRoomName(input.name);

    const room = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existing = await this.conn.getFirstAsync<RawRoomRow>(
          'SELECT id, name, sort_order, created_at, updated_at FROM rooms WHERE id = ?;',
          [id],
        );
        if (!existing) {
          throw new LedgerError('NOT_FOUND', '房间不存在或已被移除');
        }
        const duplicate = await this.conn.getFirstAsync<{ id: string }>(
          'SELECT id FROM rooms WHERE name = ? AND id <> ?;',
          [name, id],
        );
        if (duplicate) {
          throw new LedgerError('CONFLICT', `房间“${name}”已存在`);
        }

        await this.conn.runAsync(
          'UPDATE rooms SET name = ?, updated_at = ? WHERE id = ?;',
          [name, this.nowMs(), id],
        );
        await this.verifyConsistency();
      });

      const updated = await this.conn.getFirstAsync<RawRoomRow>(
        'SELECT id, name, sort_order, created_at, updated_at FROM rooms WHERE id = ?;',
        [id],
      );
      if (!updated) {
        throw new LedgerError('CONSISTENCY_ERROR', '房间更新后读取失败');
      }
      return {
        id: updated.id,
        name: updated.name,
        sortOrder: updated.sort_order,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      };
    });

    this.bumpRevision();
    return room;
  }

  async deleteRoom(roomId: string): Promise<void> {
    await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existing = await this.conn.getFirstAsync<{ id: string }>(
          'SELECT id FROM rooms WHERE id = ?;',
          [roomId],
        );
        if (!existing) {
          throw new LedgerError('NOT_FOUND', '房间不存在或已被移除');
        }
        await this.conn.runAsync('DELETE FROM rooms WHERE id = ?;', [roomId]);

        const remaining = await listRooms(this.conn);
        const now = this.nowMs();
        for (let i = 0; i < remaining.length; i += 1) {
          if (remaining[i].sortOrder !== i) {
            await this.conn.runAsync(
              'UPDATE rooms SET sort_order = ?, updated_at = ? WHERE id = ?;',
              [i, now, remaining[i].id],
            );
          }
        }
        await this.verifyConsistency();
      });
    });
    this.bumpRevision();
  }

  async reorderRooms(orderedIds: string[]): Promise<RoomRecord[]> {
    const rooms = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.requireLedger();
        const existingRooms = await listRooms(this.conn);
        const uniqueIds = new Set(orderedIds);
        if (uniqueIds.size !== orderedIds.length) {
          throw new LedgerError('INVALID_INPUT', '房间排序列表包含重复编号');
        }
        if (orderedIds.length !== existingRooms.length) {
          throw new LedgerError('INVALID_INPUT', '房间排序列表与当前房间数量不一致');
        }
        const existingIdSet = new Set(existingRooms.map(r => r.id));
        for (const roomId of orderedIds) {
          if (!existingIdSet.has(roomId)) {
            throw new LedgerError('INVALID_INPUT', '房间排序列表包含不存在的房间编号');
          }
        }

        const now = this.nowMs();
        for (let i = 0; i < orderedIds.length; i += 1) {
          await this.conn.runAsync(
            'UPDATE rooms SET sort_order = ?, updated_at = ? WHERE id = ?;',
            [i, now, orderedIds[i]],
          );
        }
        await this.verifyConsistency();
      });

      return listRooms(this.conn);
    });

    this.bumpRevision();
    return rooms;
  }

  // ---- Expense / Income / Refund Previews & Saves ----

  private resolveEffectiveOpenedOn(
    currentOpenedOn: string,
    occurredOn: string,
    autoExtendOpenedOn: boolean | undefined,
  ): string {
    if (
      autoExtendOpenedOn &&
      compareDateStrings(occurredOn, currentOpenedOn) < 0
    ) {
      return occurredOn;
    }
    return currentOpenedOn;
  }

  async previewSaveExpense(input: Omit<SaveExpenseInput, 'id'>): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const summary = await getCashSummary(this.conn);
      if (!summary) {
        throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
      }
      assertValidCents(input.amountCents, {
        allowZero: false,
        label: '实付总额',
        currency: summary.ledger.currency,
      });
      normalizeForeignCurrencyFields(summary.ledger.currency, input);
      const effectiveOpenedOn = this.resolveEffectiveOpenedOn(
        summary.ledger.openedOn,
        input.occurredOn,
        input.autoExtendOpenedOn,
      );
      validateOccurredOn(input.occurredOn, effectiveOpenedOn, this.getToday());

      const projectChanges = [];
      if (input.projectId !== null) {
        const project = await getProjectSummary(this.conn, input.projectId);
        if (!project) {
          throw new LedgerError('NOT_FOUND', '所选项目不存在');
        }
        if (project.archivedAt !== null) {
          throw new LedgerError('PROJECT_ARCHIVED', '已归档项目不能新增支出，请先恢复该项目');
        }
        projectChanges.push({
          projectId: project.id,
          projectName: project.name,
          budgetCents: project.budgetCents,
          currentCostCents: project.costCents,
          costDeltaCents: input.amountCents,
          currentIncomeCents: project.incomeCents,
          incomeDeltaCents: 0,
        });
      }

      return buildImpactPreview({
        currency: summary.ledger.currency,
        currentBalanceCents: summary.balanceCents,
        balanceDeltaCents: -input.amountCents,
        projectChanges,
      });
    });
  }

  async saveExpense(input: SaveExpenseInput): Promise<EntryListItem> {
    const id = normalizeRequiredText(input.id, '记录编号', 64);
    const title = normalizeRequiredText(input.title, '物品或费用名称', 80);
    assertValidCents(input.amountCents, { allowZero: false, label: '实付总额' });
    const quantity = normalizeQuantity(input.quantity);
    const merchant = normalizeOptionalText(input.merchant, '商家', 60);
    const note = normalizeOptionalText(input.note, '备注', 200);
    const projectId = input.projectId ?? null;

    const result = await this.enqueue(async () => {
      let inserted = false;

      await this.conn.withTransactionAsync(async () => {
        const ledger = await this.requireLedger();
        assertValidCents(input.amountCents, {
          allowZero: false,
          label: '实付总额',
          currency: ledger.currency,
        });
        const foreign = normalizeForeignCurrencyFields(ledger.currency, input);
        const effectiveOpenedOn = this.resolveEffectiveOpenedOn(
          ledger.openedOn,
          input.occurredOn,
          input.autoExtendOpenedOn,
        );
        validateOccurredOn(input.occurredOn, effectiveOpenedOn, this.getToday());
        if (effectiveOpenedOn !== ledger.openedOn) {
          await this.conn.runAsync('UPDATE ledger SET opened_on = ? WHERE id = 1;', [
            effectiveOpenedOn,
          ]);
        }

        const existing = await this.conn.getFirstAsync<RawEntryRow>(
          'SELECT * FROM entries WHERE id = ?;',
          [id],
        );
        if (existing) {
          if (
            existing.kind === 'expense' &&
            existing.title === title &&
            existing.amount_cents === input.amountCents &&
            existing.project_id === projectId &&
            existing.quantity === quantity &&
            existing.merchant === merchant &&
            existing.note === note &&
            existing.occurred_on === input.occurredOn &&
            existing.original_currency === foreign.originalCurrency &&
            existing.original_amount_cents === foreign.originalAmountCents &&
            existing.exchange_rate === foreign.exchangeRate
          ) {
            return;
          }
          throw new LedgerError('CONFLICT', '该记账请求已存在但内容不一致，请刷新后重试');
        }

        if (projectId !== null) {
          const project = await this.conn.getFirstAsync<RawProjectRow>(
            'SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects WHERE id = ?;',
            [projectId],
          );
          if (!project) {
            throw new LedgerError('NOT_FOUND', '所选项目不存在');
          }
          if (project.archived_at !== null) {
            throw new LedgerError('PROJECT_ARCHIVED', '已归档项目不能新增支出，请先恢复该项目');
          }
        }

        const now = this.nowMs();
        await this.conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of,
             quantity, merchant, note, occurred_on,
             original_currency, original_amount_cents, exchange_rate,
             created_at, updated_at
           ) VALUES (?, 'expense', ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            id,
            title,
            input.amountCents,
            projectId,
            quantity,
            merchant,
            note,
            input.occurredOn,
            foreign.originalCurrency,
            foreign.originalAmountCents,
            foreign.exchangeRate,
            now,
            now,
          ],
        );
        inserted = true;
        await this.verifyConsistency();
      });

      const saved = await getEntryListItem(this.conn, id);
      if (!saved) {
        throw new LedgerError('CONSISTENCY_ERROR', '支出保存后读取失败');
      }
      return { saved, inserted };
    });

    if (result.inserted) {
      this.bumpRevision();
    }
    return result.saved;
  }

  async previewSaveIncome(input: Omit<SaveIncomeInput, 'id'>): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const summary = await getCashSummary(this.conn);
      if (!summary) {
        throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
      }
      assertValidCents(input.amountCents, {
        allowZero: false,
        label: '实收金额',
        currency: summary.ledger.currency,
      });
      normalizeForeignCurrencyFields(summary.ledger.currency, input);
      normalizePaymentChannel(input.paymentChannel);
      normalizeRoomName(input.roomName);
      normalizeRoomSessionFields(input);
      const effectiveOpenedOn = this.resolveEffectiveOpenedOn(
        summary.ledger.openedOn,
        input.occurredOn,
        input.autoExtendOpenedOn,
      );
      validateOccurredOn(input.occurredOn, effectiveOpenedOn, this.getToday());

      const projectChanges = [];
      const projectId = input.projectId ?? null;
      if (projectId !== null) {
        const project = await getProjectSummary(this.conn, projectId);
        if (!project) {
          throw new LedgerError('NOT_FOUND', '所选项目不存在');
        }
        if (project.archivedAt !== null) {
          throw new LedgerError('PROJECT_ARCHIVED', '已归档项目不能新增收入，请先恢复该项目');
        }
        projectChanges.push({
          projectId: project.id,
          projectName: project.name,
          budgetCents: project.budgetCents,
          currentCostCents: project.costCents,
          costDeltaCents: 0,
          currentIncomeCents: project.incomeCents,
          incomeDeltaCents: input.amountCents,
        });
      }

      return buildImpactPreview({
        currency: summary.ledger.currency,
        currentBalanceCents: summary.balanceCents,
        balanceDeltaCents: input.amountCents,
        projectChanges,
      });
    });
  }

  async saveIncome(input: SaveIncomeInput): Promise<EntryListItem> {
    const id = normalizeRequiredText(input.id, '记录编号', 64);
    const projectId = input.projectId ?? null;
    const paymentChannel = normalizePaymentChannel(input.paymentChannel);
    const roomName = normalizeRoomName(input.roomName);
    const session = normalizeRoomSessionFields(input);
    const title = resolveIncomeTitle(input.title, roomName);
    assertValidCents(input.amountCents, { allowZero: false, label: '实收金额' });
    const merchant = normalizeOptionalText(input.merchant, '付款方', 60);
    const note = normalizeOptionalText(input.note, '备注', 200);

    const result = await this.enqueue(async () => {
      let inserted = false;

      await this.conn.withTransactionAsync(async () => {
        const ledger = await this.requireLedger();
        assertValidCents(input.amountCents, {
          allowZero: false,
          label: '实收金额',
          currency: ledger.currency,
        });
        const foreign = normalizeForeignCurrencyFields(ledger.currency, input);
        const effectiveOpenedOn = this.resolveEffectiveOpenedOn(
          ledger.openedOn,
          input.occurredOn,
          input.autoExtendOpenedOn,
        );
        validateOccurredOn(input.occurredOn, effectiveOpenedOn, this.getToday());
        if (effectiveOpenedOn !== ledger.openedOn) {
          await this.conn.runAsync('UPDATE ledger SET opened_on = ? WHERE id = 1;', [
            effectiveOpenedOn,
          ]);
        }

        const existing = await this.conn.getFirstAsync<RawEntryRow>(
          'SELECT * FROM entries WHERE id = ?;',
          [id],
        );
        if (existing) {
          if (
            existing.kind === 'income' &&
            existing.title === title &&
            existing.amount_cents === input.amountCents &&
            existing.project_id === projectId &&
            existing.merchant === merchant &&
            existing.note === note &&
            existing.occurred_on === input.occurredOn &&
            existing.original_currency === foreign.originalCurrency &&
            existing.original_amount_cents === foreign.originalAmountCents &&
            existing.exchange_rate === foreign.exchangeRate &&
            existing.payment_channel === paymentChannel &&
            existing.room_name === roomName &&
            existing.check_in_time === session.checkInTime &&
            existing.check_out_time === session.checkOutTime &&
            existing.duration_minutes === session.durationMinutes
          ) {
            return;
          }
          throw new LedgerError('CONFLICT', '该收入请求已存在但内容不一致，请刷新后重试');
        }

        if (projectId !== null) {
          const project = await this.conn.getFirstAsync<RawProjectRow>(
            'SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects WHERE id = ?;',
            [projectId],
          );
          if (!project) {
            throw new LedgerError('NOT_FOUND', '所选项目不存在');
          }
          if (project.archived_at !== null) {
            throw new LedgerError('PROJECT_ARCHIVED', '已归档项目不能新增收入，请先恢复该项目');
          }
        }

        const now = this.nowMs();
        await this.conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of,
             quantity, merchant, note, occurred_on,
             original_currency, original_amount_cents, exchange_rate,
             payment_channel, room_name, check_in_time, check_out_time, duration_minutes,
             created_at, updated_at
           ) VALUES (?, 'income', ?, ?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            id,
            title,
            input.amountCents,
            projectId,
            merchant,
            note,
            input.occurredOn,
            foreign.originalCurrency,
            foreign.originalAmountCents,
            foreign.exchangeRate,
            paymentChannel,
            roomName,
            session.checkInTime,
            session.checkOutTime,
            session.durationMinutes,
            now,
            now,
          ],
        );
        inserted = true;
        await this.verifyConsistency();
      });

      const saved = await getEntryListItem(this.conn, id);
      if (!saved) {
        throw new LedgerError('CONSISTENCY_ERROR', '收入保存后读取失败');
      }
      return { saved, inserted };
    });

    if (result.inserted) {
      this.bumpRevision();
    }
    return result.saved;
  }

  async previewSaveRefund(input: Omit<SaveRefundInput, 'id'>): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const summary = await getCashSummary(this.conn);
      if (!summary) {
        throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
      }
      assertValidCents(input.amountCents, {
        allowZero: false,
        label: '退款金额',
        currency: summary.ledger.currency,
      });
      normalizeForeignCurrencyFields(summary.ledger.currency, input);
      validateOccurredOn(input.occurredOn, summary.ledger.openedOn, this.getToday());

      const orig = await getEntryDetail(this.conn, input.refundOf);
      if (!orig || orig.entry.kind !== 'expense') {
        throw new LedgerError('NOT_FOUND', '未找到对应的原支出记录');
      }
      if (compareDateStrings(input.occurredOn, orig.entry.occurredOn) < 0) {
        throw new LedgerError(
          'REFUND_BEFORE_ORIGINAL',
          `退款日期不能早于原支出日期（${orig.entry.occurredOn}）`,
        );
      }
      if (input.amountCents > orig.refundableRemainingCents) {
        throw new LedgerError(
          'REFUND_EXCEEDS_ORIGINAL',
          `退款金额超过剩余可退额度（最多可退 ${formatCents(orig.refundableRemainingCents, summary.ledger.currency)}）`,
        );
      }

      const projectChanges = [];
      if (orig.entry.projectId) {
        const project = await getProjectSummary(this.conn, orig.entry.projectId);
        if (project) {
          projectChanges.push({
            projectId: project.id,
            projectName: project.name,
            budgetCents: project.budgetCents,
            currentCostCents: project.costCents,
            costDeltaCents: -input.amountCents,
            currentIncomeCents: project.incomeCents,
            incomeDeltaCents: 0,
          });
        }
      }

      return buildImpactPreview({
        currency: summary.ledger.currency,
        currentBalanceCents: summary.balanceCents,
        balanceDeltaCents: input.amountCents,
        projectChanges,
      });
    });
  }

  async saveRefund(input: SaveRefundInput): Promise<EntryListItem> {
    const id = normalizeRequiredText(input.id, '记录编号', 64);
    const title = normalizeRequiredText(input.title, '退款说明', 80);
    assertValidCents(input.amountCents, { allowZero: false, label: '退款金额' });
    const note = normalizeOptionalText(input.note, '备注', 200);

    const result = await this.enqueue(async () => {
      let inserted = false;

      await this.conn.withTransactionAsync(async () => {
        const ledger = await this.requireLedger();
        assertValidCents(input.amountCents, {
          allowZero: false,
          label: '退款金额',
          currency: ledger.currency,
        });
        const foreign = normalizeForeignCurrencyFields(ledger.currency, input);
        validateOccurredOn(input.occurredOn, ledger.openedOn, this.getToday());

        const existing = await this.conn.getFirstAsync<RawEntryRow>(
          'SELECT * FROM entries WHERE id = ?;',
          [id],
        );
        if (existing) {
          if (
            existing.kind === 'refund' &&
            existing.refund_of === input.refundOf &&
            existing.title === title &&
            existing.amount_cents === input.amountCents &&
            existing.note === note &&
            existing.occurred_on === input.occurredOn &&
            existing.original_currency === foreign.originalCurrency &&
            existing.original_amount_cents === foreign.originalAmountCents &&
            existing.exchange_rate === foreign.exchangeRate
          ) {
            return;
          }
          throw new LedgerError('CONFLICT', '该退款请求已存在但内容不一致，请刷新后重试');
        }

        const original = await this.conn.getFirstAsync<RawEntryRow>(
          'SELECT * FROM entries WHERE id = ?;',
          [input.refundOf],
        );
        if (!original || original.kind !== 'expense') {
          throw new LedgerError('NOT_FOUND', '未找到可关联的原支出记录');
        }
        if (compareDateStrings(input.occurredOn, original.occurred_on) < 0) {
          throw new LedgerError(
            'REFUND_BEFORE_ORIGINAL',
            `退款日期不能早于原支出日期（${original.occurred_on}）`,
          );
        }

        const agg = await this.conn.getFirstAsync<{ total_refunded: number }>(
          `SELECT COALESCE(SUM(amount_cents), 0) AS total_refunded
           FROM entries WHERE kind = 'refund' AND refund_of = ?;`,
          [original.id],
        );
        const alreadyRefunded = agg?.total_refunded ?? 0;
        const remainingRefundable = original.amount_cents - alreadyRefunded;
        if (input.amountCents > remainingRefundable) {
          throw new LedgerError(
            'REFUND_EXCEEDS_ORIGINAL',
            `累计退款不能超过原支出实付金额（当前最多可退 ${formatCents(Math.max(0, remainingRefundable), ledger.currency)}）`,
          );
        }

        const now = this.nowMs();
        await this.conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of,
             quantity, merchant, note, occurred_on,
             original_currency, original_amount_cents, exchange_rate,
             created_at, updated_at
           ) VALUES (?, 'refund', ?, ?, NULL, ?, 1, NULL, ?, ?, ?, ?, ?, ?, ?);`,
          [
            id,
            title,
            input.amountCents,
            original.id,
            note,
            input.occurredOn,
            foreign.originalCurrency,
            foreign.originalAmountCents,
            foreign.exchangeRate,
            now,
            now,
          ],
        );
        inserted = true;
        await this.verifyConsistency();
      });

      const saved = await getEntryListItem(this.conn, id);
      if (!saved) {
        throw new LedgerError('CONSISTENCY_ERROR', '退款保存后读取失败');
      }
      return { saved, inserted };
    });

    if (result.inserted) {
      this.bumpRevision();
    }
    return result.saved;
  }

  // ---- Update & Delete ----

  private async computeUpdatePreviewLocked(input: UpdateEntryInput): Promise<{
    existing: RawEntryRow;
    preview: ImpactPreview;
    resolvedProjectId: string | null;
    resolvedQuantity: number;
    resolvedMerchant: string | null;
    resolvedNote: string | null;
    resolvedTitle: string;
    resolvedForeign: ForeignCurrencyFields;
    resolvedPaymentChannel: PaymentChannel | null;
    resolvedRoomName: string | null;
    resolvedCheckInTime: string | null;
    resolvedCheckOutTime: string | null;
    resolvedDurationMinutes: number | null;
    nextOpenedOn: string | null;
  }> {
    const summary = await getCashSummary(this.conn);
    if (!summary) {
      throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
    }

    const existing = await this.conn.getFirstAsync<RawEntryRow>(
      'SELECT * FROM entries WHERE id = ?;',
      [input.id],
    );
    if (!existing) {
      throw new LedgerError('NOT_FOUND', '流水记录不存在或已被删除');
    }

    assertValidCents(input.amountCents, {
      allowZero: false,
      label: '金额',
      currency: summary.ledger.currency,
    });
    const hasExplicitForeignInput =
      input.originalCurrency !== undefined ||
      input.originalAmountCents !== undefined ||
      input.exchangeRate !== undefined;
    const resolvedForeign: ForeignCurrencyFields = hasExplicitForeignInput
      ? normalizeForeignCurrencyFields(summary.ledger.currency, input)
      : input.amountCents === existing.amount_cents && existing.original_currency !== null
        ? {
            originalCurrency: existing.original_currency as CurrencyCode,
            originalAmountCents: existing.original_amount_cents,
            exchangeRate: existing.exchange_rate,
          }
        : {
            originalCurrency: null,
            originalAmountCents: null,
            exchangeRate: null,
          };
    const allowAutoExtend = existing.kind !== 'refund' && input.autoExtendOpenedOn;
    const effectiveOpenedOn = this.resolveEffectiveOpenedOn(
      summary.ledger.openedOn,
      input.occurredOn,
      allowAutoExtend,
    );
    validateOccurredOn(input.occurredOn, effectiveOpenedOn, this.getToday());

    const resolvedNote = normalizeOptionalText(input.note, '备注', 200);
    const resolvedMerchant =
      existing.kind === 'refund'
        ? null
        : normalizeOptionalText(input.merchant, existing.kind === 'income' ? '付款方' : '商家', 60);
    const resolvedQuantity =
      existing.kind === 'expense' ? normalizeQuantity(input.quantity) : 1;

    let resolvedTitle = '';
    let resolvedProjectId: string | null = null;
    let resolvedPaymentChannel: PaymentChannel | null = null;
    let resolvedRoomName: string | null = null;
    let resolvedCheckInTime: string | null = null;
    let resolvedCheckOutTime: string | null = null;
    let resolvedDurationMinutes: number | null = null;
    let balanceDeltaCents = 0;
    const projectChanges: Array<{
      projectId: string;
      projectName: string;
      budgetCents: number;
      currentCostCents: number;
      costDeltaCents: number;
      currentIncomeCents?: number;
      incomeDeltaCents?: number;
    }> = [];

    if (existing.kind === 'expense') {
      resolvedTitle = normalizeRequiredText(input.title, '物品或费用名称', 80);
      resolvedProjectId = input.projectId !== undefined ? input.projectId : existing.project_id;

      const refundStats = await this.conn.getFirstAsync<{
        total_refunded: number;
        earliest_refund: string | null;
      }>(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total_refunded,
                MIN(occurred_on) AS earliest_refund
         FROM entries WHERE kind = 'refund' AND refund_of = ?;`,
        [existing.id],
      );
      const totalRefunded = refundStats?.total_refunded ?? 0;
      const earliestRefund = refundStats?.earliest_refund ?? null;

      if (input.amountCents < totalRefunded) {
        throw new LedgerError(
          'REFUND_EXCEEDS_ORIGINAL',
          `实付金额不能低于已退金额（已退 ${formatCents(totalRefunded, summary.ledger.currency)}）`,
        );
      }
      if (earliestRefund && compareDateStrings(input.occurredOn, earliestRefund) > 0) {
        throw new LedgerError(
          'REFUND_BEFORE_ORIGINAL',
          `原支出日期不能晚于最早退款日期（${earliestRefund}）`,
        );
      }

      if (resolvedProjectId !== null) {
        const targetProject = await getProjectSummary(this.conn, resolvedProjectId);
        if (!targetProject) {
          throw new LedgerError('NOT_FOUND', '目标项目不存在');
        }
        if (targetProject.archivedAt !== null && resolvedProjectId !== existing.project_id) {
          throw new LedgerError('PROJECT_ARCHIVED', '不能将支出移入已归档项目，请先恢复该项目');
        }
      }

      // Old cash impact: -existing.amount_cents; New cash impact: -input.amountCents
      balanceDeltaCents = existing.amount_cents - input.amountCents;

      const oldProjectId = existing.project_id;
      const newProjectId = resolvedProjectId;

      if (oldProjectId === newProjectId) {
        if (newProjectId !== null) {
          const p = await getProjectSummary(this.conn, newProjectId);
          if (p) {
            projectChanges.push({
              projectId: p.id,
              projectName: p.name,
              budgetCents: p.budgetCents,
              currentCostCents: p.costCents,
              costDeltaCents: input.amountCents - existing.amount_cents,
              currentIncomeCents: p.incomeCents,
              incomeDeltaCents: 0,
            });
          }
        }
      } else {
        // Moving expense from oldProjectId -> newProjectId moves BOTH expense and its linked refunds.
        const oldNetCost = existing.amount_cents - totalRefunded;
        const newNetCost = input.amountCents - totalRefunded;

        if (oldProjectId !== null) {
          const oldProj = await getProjectSummary(this.conn, oldProjectId);
          if (oldProj) {
            projectChanges.push({
              projectId: oldProj.id,
              projectName: oldProj.name,
              budgetCents: oldProj.budgetCents,
              currentCostCents: oldProj.costCents,
              costDeltaCents: -oldNetCost,
              currentIncomeCents: oldProj.incomeCents,
              incomeDeltaCents: 0,
            });
          }
        }
        if (newProjectId !== null) {
          const newProj = await getProjectSummary(this.conn, newProjectId);
          if (newProj) {
            projectChanges.push({
              projectId: newProj.id,
              projectName: newProj.name,
              budgetCents: newProj.budgetCents,
              currentCostCents: newProj.costCents,
              costDeltaCents: newNetCost,
              currentIncomeCents: newProj.incomeCents,
              incomeDeltaCents: 0,
            });
          }
        }
      }
    } else if (existing.kind === 'income') {
      resolvedProjectId = input.projectId !== undefined ? input.projectId : existing.project_id;
      resolvedPaymentChannel =
        input.paymentChannel !== undefined
          ? normalizePaymentChannel(input.paymentChannel)
          : (existing.payment_channel as PaymentChannel | null);
      resolvedRoomName =
        input.roomName !== undefined
          ? normalizeRoomName(input.roomName)
          : existing.room_name;
      const rawCheckIn =
        input.checkInTime !== undefined ? input.checkInTime : existing.check_in_time;
      const rawCheckOut =
        input.checkOutTime !== undefined ? input.checkOutTime : existing.check_out_time;
      const session = normalizeRoomSessionFields({
        checkInTime: rawCheckIn,
        checkOutTime: rawCheckOut,
      });
      resolvedCheckInTime = session.checkInTime;
      resolvedCheckOutTime = session.checkOutTime;
      resolvedDurationMinutes = session.durationMinutes;
      resolvedTitle = resolveIncomeTitle(input.title, resolvedRoomName);

      if (resolvedProjectId !== null) {
        const targetProject = await getProjectSummary(this.conn, resolvedProjectId);
        if (!targetProject) {
          throw new LedgerError('NOT_FOUND', '目标项目不存在');
        }
        if (targetProject.archivedAt !== null && resolvedProjectId !== existing.project_id) {
          throw new LedgerError('PROJECT_ARCHIVED', '不能将收入移入已归档项目，请先恢复该项目');
        }
      }

      balanceDeltaCents = input.amountCents - existing.amount_cents;

      const oldProjectId = existing.project_id;
      const newProjectId = resolvedProjectId;

      if (oldProjectId === newProjectId) {
        if (newProjectId !== null) {
          const p = await getProjectSummary(this.conn, newProjectId);
          if (p) {
            projectChanges.push({
              projectId: p.id,
              projectName: p.name,
              budgetCents: p.budgetCents,
              currentCostCents: p.costCents,
              costDeltaCents: 0,
              currentIncomeCents: p.incomeCents,
              incomeDeltaCents: input.amountCents - existing.amount_cents,
            });
          }
        }
      } else {
        if (oldProjectId !== null) {
          const oldProj = await getProjectSummary(this.conn, oldProjectId);
          if (oldProj) {
            projectChanges.push({
              projectId: oldProj.id,
              projectName: oldProj.name,
              budgetCents: oldProj.budgetCents,
              currentCostCents: oldProj.costCents,
              costDeltaCents: 0,
              currentIncomeCents: oldProj.incomeCents,
              incomeDeltaCents: -existing.amount_cents,
            });
          }
        }
        if (newProjectId !== null) {
          const newProj = await getProjectSummary(this.conn, newProjectId);
          if (newProj) {
            projectChanges.push({
              projectId: newProj.id,
              projectName: newProj.name,
              budgetCents: newProj.budgetCents,
              currentCostCents: newProj.costCents,
              costDeltaCents: 0,
              currentIncomeCents: newProj.incomeCents,
              incomeDeltaCents: input.amountCents,
            });
          }
        }
      }
    } else {
      // refund
      resolvedTitle = normalizeRequiredText(input.title, '退款说明', 80);
      const original = existing.refund_of
        ? await this.conn.getFirstAsync<RawEntryRow>('SELECT * FROM entries WHERE id = ?;', [
            existing.refund_of,
          ])
        : null;
      if (!original || original.kind !== 'expense') {
        throw new LedgerError('NOT_FOUND', '关联的原支出记录不存在');
      }
      if (compareDateStrings(input.occurredOn, original.occurred_on) < 0) {
        throw new LedgerError(
          'REFUND_BEFORE_ORIGINAL',
          `退款日期不能早于原支出日期（${original.occurred_on}）`,
        );
      }

      const otherRefundsRow = await this.conn.getFirstAsync<{ other_refunds: number }>(
        `SELECT COALESCE(SUM(amount_cents), 0) AS other_refunds
         FROM entries WHERE kind = 'refund' AND refund_of = ? AND id <> ?;`,
        [original.id, existing.id],
      );
      const otherRefunds = otherRefundsRow?.other_refunds ?? 0;
      const maxForThisRefund = original.amount_cents - otherRefunds;
      if (input.amountCents > maxForThisRefund) {
        throw new LedgerError(
          'REFUND_EXCEEDS_ORIGINAL',
          `累计退款不能超过原支出实付金额（本笔最多可填 ${formatCents(Math.max(0, maxForThisRefund), summary.ledger.currency)}）`,
        );
      }

      balanceDeltaCents = input.amountCents - existing.amount_cents;
      if (original.project_id !== null) {
        const proj = await getProjectSummary(this.conn, original.project_id);
        if (proj) {
          // Reducing a refund INCREASES project cost; increasing a refund DECREASES project cost.
          projectChanges.push({
            projectId: proj.id,
            projectName: proj.name,
            budgetCents: proj.budgetCents,
            currentCostCents: proj.costCents,
            costDeltaCents: existing.amount_cents - input.amountCents,
            currentIncomeCents: proj.incomeCents,
            incomeDeltaCents: 0,
          });
        }
      }
    }

    const preview = buildImpactPreview({
      currency: summary.ledger.currency,
      currentBalanceCents: summary.balanceCents,
      balanceDeltaCents,
      projectChanges,
    });

    return {
      existing,
      preview,
      resolvedProjectId,
      resolvedQuantity,
      resolvedMerchant,
      resolvedNote,
      resolvedTitle,
      resolvedForeign,
      resolvedPaymentChannel,
      resolvedRoomName,
      resolvedCheckInTime,
      resolvedCheckOutTime,
      resolvedDurationMinutes,
      nextOpenedOn:
        effectiveOpenedOn !== summary.ledger.openedOn ? effectiveOpenedOn : null,
    };
  }

  async previewUpdateEntry(input: UpdateEntryInput): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const computed = await this.computeUpdatePreviewLocked(input);
      return computed.preview;
    });
  }

  async updateEntry(input: UpdateEntryInput): Promise<EntryListItem> {
    const saved = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        const computed = await this.computeUpdatePreviewLocked(input);
        if (computed.nextOpenedOn) {
          await this.conn.runAsync('UPDATE ledger SET opened_on = ? WHERE id = 1;', [
            computed.nextOpenedOn,
          ]);
        }
        const now = this.nowMs();
        await this.conn.runAsync(
          `UPDATE entries
           SET title = ?, amount_cents = ?, project_id = ?, quantity = ?,
               merchant = ?, note = ?, occurred_on = ?,
               original_currency = ?, original_amount_cents = ?, exchange_rate = ?,
               payment_channel = ?, room_name = ?, check_in_time = ?, check_out_time = ?, duration_minutes = ?,
               updated_at = ?
           WHERE id = ?;`,
          [
            computed.resolvedTitle,
            input.amountCents,
            computed.resolvedProjectId,
            computed.resolvedQuantity,
            computed.resolvedMerchant,
            computed.resolvedNote,
            input.occurredOn,
            computed.resolvedForeign.originalCurrency,
            computed.resolvedForeign.originalAmountCents,
            computed.resolvedForeign.exchangeRate,
            computed.resolvedPaymentChannel,
            computed.resolvedRoomName,
            computed.resolvedCheckInTime,
            computed.resolvedCheckOutTime,
            computed.resolvedDurationMinutes,
            now,
            input.id,
          ],
        );
        await this.verifyConsistency();
      });

      const updated = await getEntryListItem(this.conn, input.id);
      if (!updated) {
        throw new LedgerError('CONSISTENCY_ERROR', '修改保存后读取失败');
      }
      return updated;
    });

    this.bumpRevision();
    return saved;
  }

  private async computeDeletePreviewLocked(entryId: string): Promise<{
    existing: EntryListItem;
    preview: ImpactPreview;
  }> {
    const summary = await getCashSummary(this.conn);
    if (!summary) {
      throw new LedgerError('NOT_INITIALIZED', '账本尚未初始化');
    }
    const existing = await getEntryListItem(this.conn, entryId);
    if (!existing) {
      throw new LedgerError('NOT_FOUND', '流水记录不存在或已被删除');
    }

    if (existing.kind === 'expense' && existing.refundCount > 0) {
      throw new LedgerError(
        'HAS_LINKED_REFUNDS',
        `该支出已有 ${existing.refundCount} 笔关联退款，不能直接删除，请先更正或删除关联退款`,
      );
    }

    const balanceDeltaCents = -existing.cashDeltaCents;
    const projectChanges = [];
    if (
      existing.effectiveProjectId !== null &&
      (existing.costDeltaCents !== 0 || existing.incomeDeltaCents !== 0)
    ) {
      const proj = await getProjectSummary(this.conn, existing.effectiveProjectId);
      if (proj) {
        projectChanges.push({
          projectId: proj.id,
          projectName: proj.name,
          budgetCents: proj.budgetCents,
          currentCostCents: proj.costCents,
          costDeltaCents: -existing.costDeltaCents,
          currentIncomeCents: proj.incomeCents,
          incomeDeltaCents: -existing.incomeDeltaCents,
        });
      }
    }

    const preview = buildImpactPreview({
      currency: summary.ledger.currency,
      currentBalanceCents: summary.balanceCents,
      balanceDeltaCents,
      projectChanges,
    });
    return { existing, preview };
  }

  async previewDeleteEntry(entryId: string): Promise<ImpactPreview> {
    return this.enqueue(async () => {
      const computed = await this.computeDeletePreviewLocked(entryId);
      return computed.preview;
    });
  }

  async deleteEntry(entryId: string): Promise<void> {
    await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        await this.computeDeletePreviewLocked(entryId);
        await this.conn.runAsync('DELETE FROM entries WHERE id = ?;', [entryId]);
        await this.verifyConsistency();
      });
    });
    this.bumpRevision();
  }

  // ---- Backup Restore ----

  async restoreFromBackup(rawDoc: unknown): Promise<LedgerOverview> {
    const validated = validateBackupDocument(rawDoc, { todayStr: this.getToday() });
    const doc = validated.document;

    const overview = await this.enqueue(async () => {
      await this.conn.withTransactionAsync(async () => {
        // Delete in FK-safe order: refunds -> remaining entries -> projects -> rooms -> ledger
        await this.conn.runAsync("DELETE FROM entries WHERE kind = 'refund';");
        await this.conn.runAsync('DELETE FROM entries;');
        await this.conn.runAsync('DELETE FROM projects;');
        await this.conn.runAsync('DELETE FROM rooms;');
        await this.conn.runAsync('DELETE FROM ledger;');

        await this.conn.runAsync(
          `INSERT INTO ledger (id, opening_cents, opened_on, currency)
           VALUES (1, ?, ?, ?);`,
          [doc.ledger.openingCents, doc.ledger.openedOn, doc.ledger.currency],
        );

        for (const p of doc.projects) {
          await this.conn.runAsync(
            `INSERT INTO projects (id, name, budget_cents, archived_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?);`,
            [p.id, p.name, p.budgetCents, p.archivedAt, p.createdAt, p.updatedAt],
          );
        }

        for (const r of doc.rooms) {
          await this.conn.runAsync(
            `INSERT INTO rooms (id, name, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?);`,
            [r.id, r.name, r.sortOrder, r.createdAt, r.updatedAt],
          );
        }

        // Insert non-refund entries first so refund foreign keys always resolve
        const nonRefunds = doc.entries.filter(e => e.kind !== 'refund');
        const refunds = doc.entries.filter(e => e.kind === 'refund');

        for (const e of [...nonRefunds, ...refunds]) {
          await this.conn.runAsync(
            `INSERT INTO entries (
               id, kind, title, amount_cents, project_id, refund_of,
               quantity, merchant, note, occurred_on,
               original_currency, original_amount_cents, exchange_rate,
               payment_channel, room_name, check_in_time, check_out_time, duration_minutes,
               created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              e.id,
              e.kind,
              e.title,
              e.amountCents,
              e.projectId,
              e.refundOf,
              e.quantity,
              e.merchant,
              e.note,
              e.occurredOn,
              e.originalCurrency,
              e.originalAmountCents,
              e.exchangeRate,
              e.paymentChannel,
              e.roomName,
              e.checkInTime,
              e.checkOutTime,
              e.durationMinutes,
              e.createdAt,
              e.updatedAt,
            ],
          );
        }

        await this.verifyConsistency();

        const restoredSummary = await getCashSummary(this.conn);
        if (!restoredSummary || restoredSummary.balanceCents !== validated.expectedBalanceCents) {
          throw new LedgerError(
            'CONSISTENCY_ERROR',
            '恢复后余额核对不一致，已回滚并保留原账本',
          );
        }
      });

      const restored = await getLedgerOverview(this.conn);
      if (!restored) {
        throw new LedgerError('CONSISTENCY_ERROR', '恢复后读取账本失败');
      }
      return restored;
    });

    this.bumpRevision();
    return overview;
  }
}
