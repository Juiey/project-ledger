import {
  Button,
  HStack,
  LabeledContent,
  Picker,
  Popover,
  Text,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  background,
  buttonStyle,
  clipped,
  contentShape,
  font,
  foregroundStyle,
  frame,
  labelsHidden,
  monospacedDigit,
  padding,
  pickerStyle,
  shapes,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useMemo } from 'react';
import { PlatformColor } from 'react-native';

import {
  buildTime24,
  formatTimeDisplay,
  type Meridiem,
  splitTime24,
  time12To24,
  time24To12,
  type TimeFormatPreference,
} from '../ledger/dates';

const HOURS_24: readonly string[] = Array.from({ length: 24 }, (_, idx) =>
  String(idx).padStart(2, '0'),
);
const HOURS_12: readonly string[] = Array.from({ length: 12 }, (_, idx) => String(idx + 1));
const MINUTES: readonly string[] = Array.from({ length: 60 }, (_, idx) =>
  String(idx).padStart(2, '0'),
);

const WHEEL_HEIGHT = 162;

function wheelColumnModifiers(width: number) {
  return [
    pickerStyle('wheel'),
    labelsHidden(),
    frame({ width, height: WHEEL_HEIGHT }),
    clipped(),
    contentShape(shapes.rectangle()),
  ];
}

const MODIFIERS_24_COL = wheelColumnModifiers(116);
const MODIFIERS_12_PERIOD = wheelColumnModifiers(88);
const MODIFIERS_12_NUM = wheelColumnModifiers(96);

const TIME_PILL_BG = PlatformColor('tertiarySystemFill');
const TIME_PILL_SHAPE = shapes.roundedRectangle({ cornerRadius: 8 });

type FiniteTimeWheelPickerProps = {
  value: string;
  timeFormat: TimeFormatPreference;
  labelPrefix: string;
  onChange: (nextHHmm: string) => void;
};

/**
 * Native SwiftUI finite wheel time picker (UIPickerView-backed).
 * Unlike UIDatePicker's infinite wrap-around wheel, each column has strict start and end bounds
 * (00-23 / 1-12, 00-59, 上午/下午) with native iOS bounce and haptics.
 */
export function FiniteTimeWheelPicker({
  value,
  timeFormat,
  labelPrefix,
  onChange,
}: FiniteTimeWheelPickerProps) {
  const parts24 = useMemo(() => splitTime24(value), [value]);
  const parts12 = useMemo(() => time24To12(value), [value]);

  const hour24Tag = String(parts24.hour24).padStart(2, '0');
  const hour12Tag = String(parts12.hour12);
  const minuteTag = String(parts24.minute).padStart(2, '0');

  const handleHour24Change = useCallback(
    (val: unknown) => {
      if (typeof val !== 'string') return;
      const nextHour = Number(val);
      if (!Number.isInteger(nextHour) || nextHour < 0 || nextHour > 23) return;
      onChange(buildTime24(nextHour, parts24.minute));
    },
    [onChange, parts24.minute],
  );

  const handlePeriodChange = useCallback(
    (val: unknown) => {
      if (val !== 'am' && val !== 'pm') return;
      const nextPeriod: Meridiem = val;
      onChange(time12To24(nextPeriod, parts12.hour12, parts12.minute));
    },
    [onChange, parts12.hour12, parts12.minute],
  );

  const handleHour12Change = useCallback(
    (val: unknown) => {
      if (typeof val !== 'string') return;
      const nextHour12 = Number(val);
      if (!Number.isInteger(nextHour12) || nextHour12 < 1 || nextHour12 > 12) return;
      onChange(time12To24(parts12.period, nextHour12, parts12.minute));
    },
    [onChange, parts12.minute, parts12.period],
  );

  const handleMinuteChange = useCallback(
    (val: unknown) => {
      if (typeof val !== 'string') return;
      const nextMinute = Number(val);
      if (!Number.isInteger(nextMinute) || nextMinute < 0 || nextMinute > 59) return;
      onChange(buildTime24(parts24.hour24, nextMinute));
    },
    [onChange, parts24.hour24],
  );

  const popoverWidth = timeFormat === '12h' ? 296 : 248;

  return (
    <HStack
      alignment="center"
      spacing={0}
      modifiers={[padding({ horizontal: 8, vertical: 6 }), frame({ width: popoverWidth })]}>
      {timeFormat === '12h' ? (
        <>
          <Picker
            key={`${labelPrefix}-period-12`}
            label={`${labelPrefix}时段`}
            selection={parts12.period}
            onSelectionChange={handlePeriodChange}
            modifiers={MODIFIERS_12_PERIOD}>
            <Text modifiers={[tag('am')]}>上午</Text>
            <Text modifiers={[tag('pm')]}>下午</Text>
          </Picker>

          <Picker
            key={`${labelPrefix}-hour-12`}
            label={`${labelPrefix}小时`}
            selection={hour12Tag}
            onSelectionChange={handleHour12Change}
            modifiers={MODIFIERS_12_NUM}>
            {HOURS_12.map(h => (
              <Text key={h} modifiers={[tag(h), monospacedDigit()]}>
                {`${h}时`}
              </Text>
            ))}
          </Picker>
        </>
      ) : (
        <Picker
          key={`${labelPrefix}-hour-24`}
          label={`${labelPrefix}小时`}
          selection={hour24Tag}
          onSelectionChange={handleHour24Change}
          modifiers={MODIFIERS_24_COL}>
          {HOURS_24.map(h => (
            <Text key={h} modifiers={[tag(h), monospacedDigit()]}>
              {`${h}时`}
            </Text>
          ))}
        </Picker>
      )}

      <Picker
        key={`${labelPrefix}-minute`}
        label={`${labelPrefix}分钟`}
        selection={minuteTag}
        onSelectionChange={handleMinuteChange}
        modifiers={timeFormat === '12h' ? MODIFIERS_12_NUM : MODIFIERS_24_COL}>
        {MINUTES.map(m => (
          <Text key={m} modifiers={[tag(m), monospacedDigit()]}>
            {`${m}分`}
          </Text>
        ))}
      </Picker>
    </HStack>
  );
}

type FiniteTimePickerRowProps = {
  title: string;
  value: string;
  timeFormat: TimeFormatPreference;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (nextHHmm: string) => void;
};

export function FiniteTimePickerRow({
  title,
  value,
  timeFormat,
  isOpen,
  onOpenChange,
  onChange,
}: FiniteTimePickerRowProps) {
  const formatted = formatTimeDisplay(value, timeFormat);

  return (
    <LabeledContent label={title}>
      <Popover isPresented={isOpen} onIsPresentedChange={onOpenChange} arrowEdge="none">
        <Popover.Trigger>
          <Button
            onPress={() => onOpenChange(!isOpen)}
            modifiers={[
              buttonStyle('plain'),
              accessibilityLabel(`${title}，${formatted}，点按选择时间`),
            ]}>
            <Text
              modifiers={[
                font({ textStyle: 'body', weight: 'regular' }),
                monospacedDigit(),
                foregroundStyle(isOpen ? 'blue' : 'primary'),
                padding({ horizontal: 11, vertical: 6 }),
                background(TIME_PILL_BG, TIME_PILL_SHAPE),
                contentShape(TIME_PILL_SHAPE),
              ]}>
              {formatted}
            </Text>
          </Button>
        </Popover.Trigger>
        <Popover.Content>
          <FiniteTimeWheelPicker
            value={value}
            timeFormat={timeFormat}
            labelPrefix={title}
            onChange={onChange}
          />
        </Popover.Content>
      </Popover>
    </LabeledContent>
  );
}
