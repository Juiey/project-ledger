import {
  Button,
  HStack,
  Image,
  LabeledContent,
  Menu,
  ProgressView,
  Spacer,
  Text,
  VStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  labelStyle,
  lineLimit,
  menuIndicator,
  menuStyle,
  monospacedDigit,
  padding,
  progressViewStyle,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

const supportsLiquidGlass = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

import { type CurrencyCode, DEFAULT_CURRENCY } from '../../ledger/currencies';
import { formatChineseDate, formatRoomSessionRange } from '../../ledger/dates';
import {
  formatCashDelta,
  formatCents,
  formatEntryAmount,
  formatUnitPrice,
} from '../../ledger/money';
import {
  entryKindLabel,
  formatBudgetStatusText,
  formatRoomDisplayLabel,
  paymentChannelLabel,
} from '../../ledger/rules';
import {
  type EntryListItem,
  type ImpactPreview,
  type ProjectSummary,
} from '../../ledger/types';
import { NON_PROJECT_SCOPE_COLOR, PROJECT_SCOPE_COLOR } from '../stats/chartColors.ios';
import { useTimeFormat } from './timePreferences';
import { useIsLargeText } from './useLedgerData';

export function ProjectProgressRow({
  project,
  currency = DEFAULT_CURRENCY,
}: {
  project: ProjectSummary;
  currency?: CurrencyCode;
}) {
  const isLargeText = useIsLargeText();
  const isOverBudget = project.overBudgetCents > 0;
  const isNearLimit = !isOverBudget && project.usagePercent >= 85;
  const isArchived = project.archivedAt !== null;

  const progressTint = isArchived
    ? 'gray'
    : isOverBudget
      ? 'red'
      : isNearLimit
        ? 'orange'
        : 'blue';

  const statusText = formatBudgetStatusText(project, currency);
  const ratioText = `${formatCents(project.costCents, currency)} / ${formatCents(project.budgetCents, currency)}`;
  const hasIncome = project.incomeCents > 0 || project.incomeCount > 0;
  const incomeText = `已收 ${formatCents(project.incomeCents, currency)}`;
  const netProfitText = `净盈亏 ${formatCashDelta(project.netProfitCents, currency)}`;
  const isProfitPositive = project.netProfitCents >= 0;

  const voiceOverSummary = [
    project.name,
    isArchived ? '已归档' : '进行中',
    isOverBudget
      ? `超出预算 ${formatCents(project.overBudgetCents, currency)}，已用 ${project.usagePercent}%`
      : `预算剩余 ${formatCents(project.remainingCents, currency)}，已用 ${project.usagePercent}%`,
    `净成本 ${formatCents(project.costCents, currency)}，预算 ${formatCents(project.budgetCents, currency)}`,
    hasIncome ? `${incomeText}，${netProfitText}` : '',
  ]
    .filter(Boolean)
    .join('，');

  return (
    <VStack
      alignment="leading"
      spacing={8}
      modifiers={[
        padding({ vertical: 5 }),
        accessibilityElement('ignore'),
        accessibilityLabel(voiceOverSummary),
      ]}>
      {isLargeText ? (
        <VStack alignment="leading" spacing={4}>
          <HStack spacing={6}>
            <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(2)]}>
              {project.name}
            </Text>
            {isArchived ? (
              <Text
                modifiers={[
                  font({ textStyle: 'caption', weight: 'medium' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                已归档
              </Text>
            ) : null}
          </HStack>
          <HStack spacing={4}>
            {isOverBudget ? (
              <Image
                systemName="exclamationmark.triangle.fill"
                modifiers={[font({ textStyle: 'caption' }), foregroundStyle('red')]}
              />
            ) : null}
            <Text
              modifiers={[
                font({ textStyle: 'subheadline', weight: isOverBudget ? 'semibold' : 'regular' }),
                monospacedDigit(),
                foregroundStyle(
                  isOverBudget ? 'red' : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {statusText}
            </Text>
          </HStack>
        </VStack>
      ) : (
        <HStack alignment="firstTextBaseline" spacing={8}>
          <HStack spacing={6}>
            <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(2)]}>
              {project.name}
            </Text>
            {isArchived ? (
              <Text
                modifiers={[
                  font({ textStyle: 'caption', weight: 'medium' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}>
                已归档
              </Text>
            ) : null}
          </HStack>
          <Spacer />
          <HStack spacing={4}>
            {isOverBudget ? (
              <Image
                systemName="exclamationmark.triangle.fill"
                modifiers={[font({ textStyle: 'caption' }), foregroundStyle('red')]}
              />
            ) : null}
            <Text
              modifiers={[
                font({ textStyle: 'subheadline', weight: isOverBudget ? 'semibold' : 'regular' }),
                monospacedDigit(),
                foregroundStyle(
                  isOverBudget ? 'red' : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {statusText}
            </Text>
          </HStack>
        </HStack>
      )}

      <ProgressView
        value={project.progressValue}
        modifiers={[progressViewStyle('linear'), tint(progressTint)]}
      />

      <HStack spacing={8}>
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {ratioText}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'tertiary' }),
          ]}>
          {project.expenseCount} 笔购买
        </Text>
      </HStack>

      {hasIncome ? (
        isLargeText ? (
          <VStack alignment="leading" spacing={2}>
            <Text
              modifiers={[
                font({ textStyle: 'footnote' }),
                monospacedDigit(),
                foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
              ]}>
              {incomeText}
            </Text>
            <Text
              modifiers={[
                font({ textStyle: 'footnote', weight: 'medium' }),
                monospacedDigit(),
                foregroundStyle(
                  isProfitPositive ? 'green' : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {netProfitText}
            </Text>
          </VStack>
        ) : (
          <HStack spacing={8}>
            <Text
              modifiers={[
                font({ textStyle: 'footnote' }),
                monospacedDigit(),
                foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
              ]}>
              {incomeText}
            </Text>
            <Spacer />
            <Text
              modifiers={[
                font({ textStyle: 'footnote', weight: 'medium' }),
                monospacedDigit(),
                foregroundStyle(
                  isProfitPositive ? 'green' : { type: 'hierarchical', style: 'secondary' },
                ),
              ]}>
              {netProfitText}
            </Text>
          </HStack>
        )
      ) : null}
    </VStack>
  );
}

export function EntryRow({
  entry,
  currency = DEFAULT_CURRENCY,
  mode = 'timeline',
  todayStr,
  hideProjectName = false,
}: {
  entry: EntryListItem;
  currency?: CurrencyCode;
  mode?: 'timeline' | 'purchase';
  todayStr?: string;
  hideProjectName?: boolean;
}) {
  const isLargeText = useIsLargeText();
  const [timeFormat] = useTimeFormat();
  const isPositive = entry.kind === 'income' || entry.kind === 'refund';
  const kindText = entryKindLabel(entry.kind);

  const primaryAmount =
    mode === 'purchase'
      ? formatCents(entry.netCostCents, currency)
      : formatEntryAmount(entry.amountCents, entry.kind, currency);

  const amountStyle =
    mode === 'purchase'
      ? entry.isFullyRefunded
        ? ({ type: 'hierarchical', style: 'secondary' } as const)
        : ('primary' as const)
      : isPositive
        ? ('green' as const)
        : ('primary' as const);

  const scopeLabel = entry.effectiveProjectName
    ? entry.effectiveProjectArchived
      ? `${entry.effectiveProjectName}（已归档）`
      : entry.effectiveProjectName
    : entry.kind === 'income'
      ? '共享资金'
      : '非项目';

  const foreignTag =
    entry.originalCurrency && entry.originalAmountCents !== null
      ? `原币 ${formatCents(entry.originalAmountCents, entry.originalCurrency)}`
      : null;

  const refundSecondaryLine =
    entry.kind === 'expense' && entry.refundedCents > 0
      ? mode === 'purchase'
        ? `实付 ${formatCents(entry.amountCents, currency)} · 已退 ${formatCents(entry.refundedCents, currency)}`
        : entry.isFullyRefunded
          ? '已全退'
          : `净成本 ${formatCents(entry.netCostCents, currency)}`
      : null;

  const showScopeBadge = mode === 'timeline' && !hideProjectName;
  const isProjectEntry = entry.effectiveProjectId !== null;
  const isNonProjectExpenseOrRefund = entry.kind !== 'income' && entry.effectiveProjectId === null;

  const channelText =
    entry.kind === 'income' && entry.paymentChannel
      ? paymentChannelLabel(entry.paymentChannel)
      : null;
  const roomText =
    entry.kind === 'income' && entry.roomName
      ? formatRoomDisplayLabel(entry.roomName)
      : null;
  const sessionText =
    entry.kind === 'income' && entry.checkInTime && entry.checkOutTime
      ? formatRoomSessionRange(
          entry.checkInTime,
          entry.checkOutTime,
          entry.durationMinutes,
          timeFormat,
        )
      : null;

  const subtitleParts: string[] = [];
  if (mode === 'purchase') {
    subtitleParts.push(formatChineseDate(entry.occurredOn, todayStr));
    if (entry.quantity > 1) {
      const avg = formatUnitPrice(entry.amountCents, entry.quantity, currency);
      subtitleParts.push(avg ? `${entry.quantity} 件 · ${avg}` : `${entry.quantity} 件`);
    }
    if (entry.merchant) {
      subtitleParts.push(entry.merchant);
    }
    if (foreignTag && refundSecondaryLine) {
      subtitleParts.push(foreignTag);
    }
  } else if (entry.kind === 'income') {
    if (channelText) {
      subtitleParts.push(channelText);
    } else {
      subtitleParts.push(kindText);
    }
    if (roomText) {
      subtitleParts.push(roomText);
    }
    if (sessionText) {
      subtitleParts.push(sessionText);
    }
    if (entry.merchant) {
      subtitleParts.push(entry.merchant);
    }
    subtitleParts.push(formatChineseDate(entry.occurredOn, todayStr));
  } else {
    subtitleParts.push(kindText);
    if (entry.kind === 'refund' && entry.originalTitle) {
      subtitleParts.push(`原单：${entry.originalTitle}`);
    } else if (entry.merchant) {
      subtitleParts.push(entry.merchant);
    }
    if (foreignTag && refundSecondaryLine) {
      subtitleParts.push(foreignTag);
    }
    subtitleParts.push(formatChineseDate(entry.occurredOn, todayStr));
  }

  const secondaryAmountLine = refundSecondaryLine ?? foreignTag;

  const subtitleNode = showScopeBadge ? (
    <HStack spacing={4} alignment="center">
      {isProjectEntry ? (
        <Image
          systemName="folder.fill"
          modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(PROJECT_SCOPE_COLOR)]}
        />
      ) : isNonProjectExpenseOrRefund ? (
        <Image
          systemName="circle.fill"
          modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(NON_PROJECT_SCOPE_COLOR)]}
        />
      ) : (
        <Image
          systemName="arrow.down.circle.fill"
          modifiers={[font({ textStyle: 'caption2' }), foregroundStyle('green')]}
        />
      )}
      <Text
        modifiers={[
          font({ textStyle: 'footnote' }),
          foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          lineLimit(2),
        ]}>
        {`${scopeLabel} · ${subtitleParts.join(' · ')}`}
      </Text>
    </HStack>
  ) : (
    <Text
      modifiers={[
        font({ textStyle: 'footnote' }),
        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
        lineLimit(2),
      ]}>
      {subtitleParts.join(' · ')}
    </Text>
  );

  const voiceOverText = [
    entry.title,
    kindText,
    scopeLabel,
    channelText ?? '',
    roomText ?? '',
    sessionText ?? '',
    entry.merchant ?? '',
    primaryAmount,
    foreignTag ?? '',
    entry.isFullyRefunded ? '已全退' : refundSecondaryLine ?? '',
    formatChineseDate(entry.occurredOn, todayStr),
  ]
    .filter(Boolean)
    .join('，');

  const titleLine = (
    <HStack spacing={6}>
      <Text modifiers={[font({ textStyle: 'body', weight: 'medium' }), lineLimit(2)]}>
        {entry.title}
      </Text>
      {entry.isFullyRefunded ? (
        <Text
          modifiers={[
            font({ textStyle: 'caption', weight: 'medium' }),
            foregroundStyle('green'),
          ]}>
          已全退
        </Text>
      ) : null}
    </HStack>
  );

  const amountBlock = (
    <VStack alignment={isLargeText ? 'leading' : 'trailing'} spacing={2}>
      <Text
        modifiers={[
          font({ textStyle: 'body', weight: 'semibold' }),
          monospacedDigit(),
          foregroundStyle(amountStyle),
        ]}>
        {primaryAmount}
      </Text>
      {secondaryAmountLine ? (
        <Text
          modifiers={[
            font({ textStyle: 'caption' }),
            monospacedDigit(),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          {secondaryAmountLine}
        </Text>
      ) : null}
    </VStack>
  );

  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[
        padding({ vertical: 3 }),
        accessibilityElement('ignore'),
        accessibilityLabel(voiceOverText),
      ]}>
      {isLargeText ? (
        <>
          {titleLine}
          {amountBlock}
          {subtitleNode}
        </>
      ) : (
        <HStack alignment="top" spacing={10}>
          <VStack alignment="leading" spacing={3}>
            {titleLine}
            {subtitleNode}
          </VStack>
          <Spacer />
          {amountBlock}
        </HStack>
      )}
    </VStack>
  );
}

export function ImpactSummaryRows({ preview }: { preview: ImpactPreview }) {
  const isNegative = preview.projectedBalanceCents < 0;
  const currency = preview.currency;

  return (
    <>
      <LabeledContent label="记后资金余额">
        <VStack alignment="trailing" spacing={2}>
          <Text
            modifiers={[
              font({ textStyle: 'body', weight: 'semibold' }),
              monospacedDigit(),
              foregroundStyle(isNegative ? 'red' : 'primary'),
            ]}>
            {formatCents(preview.projectedBalanceCents, currency)}
          </Text>
          {isNegative ? (
            <Text
              modifiers={[
                font({ textStyle: 'caption' }),
                monospacedDigit(),
                foregroundStyle('red'),
              ]}>
              资金缺口 {formatCents(preview.cashShortfallCents, currency)}
            </Text>
          ) : null}
        </VStack>
      </LabeledContent>

      {preview.affectedProjects.map(proj => {
        const over = proj.overBudgetCents > 0;
        const costDeltaCents = proj.projectedCostCents - proj.currentCostCents;
        const showBudget = costDeltaCents !== 0 || proj.incomeDeltaCents === 0;
        const showIncome = proj.incomeDeltaCents !== 0;
        const netProfitPositive = proj.projectedNetProfitCents >= 0;
        return (
          <GroupRowsFragment key={proj.projectId}>
            {showBudget ? (
              <LabeledContent label={`${proj.projectName} · 预算剩余`}>
                <VStack alignment="trailing" spacing={2}>
                  <Text
                    modifiers={[
                      font({ textStyle: 'body', weight: 'semibold' }),
                      monospacedDigit(),
                      foregroundStyle(over ? 'red' : 'primary'),
                    ]}>
                    {over
                      ? `超出 ${formatCents(proj.overBudgetCents, currency)}`
                      : formatCents(proj.projectedRemainingCents, currency)}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: 'caption' }),
                      monospacedDigit(),
                      foregroundStyle(over ? 'red' : { type: 'hierarchical', style: 'secondary' }),
                    ]}>
                    预计已用 {proj.usagePercent}%
                  </Text>
                </VStack>
              </LabeledContent>
            ) : null}

            {showIncome ? (
              <>
                <LabeledContent label={`${proj.projectName} · 预计累计收入`}>
                  <Text
                    modifiers={[
                      font({ textStyle: 'body', weight: 'semibold' }),
                      monospacedDigit(),
                      foregroundStyle('green'),
                    ]}>
                    {formatCents(proj.projectedIncomeCents, currency)}
                  </Text>
                </LabeledContent>
                <LabeledContent label={`${proj.projectName} · 预计净盈亏`}>
                  <VStack alignment="trailing" spacing={2}>
                    <Text
                      modifiers={[
                        font({ textStyle: 'body', weight: 'semibold' }),
                        monospacedDigit(),
                        foregroundStyle(
                          netProfitPositive ? 'green' : { type: 'hierarchical', style: 'secondary' },
                        ),
                      ]}>
                      {formatCashDelta(proj.projectedNetProfitCents, currency)}
                    </Text>
                    <Text
                      modifiers={[
                        font({ textStyle: 'caption' }),
                        foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                      ]}>
                      {netProfitPositive ? '已回本盈利' : '尚未回本'}
                    </Text>
                  </VStack>
                </LabeledContent>
              </>
            ) : null}
          </GroupRowsFragment>
        );
      })}
    </>
  );
}

function GroupRowsFragment({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/**
 * Native SwiftUI floating quick-add menu anchored at bottomTrailing above the system tab bar.
 * Presents "记收入" and "记支出" choices via native UIMenu.
 */
export function FloatingAddMenu({
  label = '记一笔',
  accessibilityText = label,
  isDisabled = false,
  onPressIncome,
  onPressExpense,
}: {
  label?: string;
  accessibilityText?: string;
  isDisabled?: boolean;
  onPressIncome: () => void;
  onPressExpense: () => void;
}) {
  return (
    <VStack modifiers={[padding({ trailing: 20, bottom: 16 })]}>
      <Menu
        label={label}
        systemImage="plus"
        modifiers={[
          font({ textStyle: 'title3', weight: 'semibold' }),
          buttonStyle(supportsLiquidGlass ? 'glassProminent' : 'borderedProminent'),
          buttonBorderShape('circle'),
          controlSize('extraLarge'),
          labelStyle('iconOnly'),
          tint('blue'),
          menuStyle('button'),
          menuIndicator('hidden'),
          accessibilityLabel(accessibilityText),
          disabled(isDisabled),
        ]}>
        <Button label="记收入" systemImage="plus.circle" onPress={onPressIncome} />
        <Button label="记支出" systemImage="minus.circle" onPress={onPressExpense} />
      </Menu>
    </VStack>
  );
}

/**
 * Native SwiftUI floating quick-add button anchored at bottomTrailing above the system tab bar.
 * Uses iOS 26 Liquid Glass (`glassProminent`) when available and `borderedProminent` otherwise.
 */
export function FloatingAddButton({
  label = '记一笔',
  accessibilityText = label,
  isDisabled = false,
  onPress,
}: {
  label?: string;
  accessibilityText?: string;
  isDisabled?: boolean;
  onPress: () => void;
}) {
  return (
    <VStack modifiers={[padding({ trailing: 20, bottom: 16 })]}>
      <Button
        label={label}
        systemImage="plus"
        onPress={onPress}
        modifiers={[
          font({ textStyle: 'title3', weight: 'semibold' }),
          buttonStyle(supportsLiquidGlass ? 'glassProminent' : 'borderedProminent'),
          buttonBorderShape('circle'),
          controlSize('extraLarge'),
          labelStyle('iconOnly'),
          tint('blue'),
          accessibilityLabel(accessibilityText),
          disabled(isDisabled),
        ]}
      />
    </VStack>
  );
}
