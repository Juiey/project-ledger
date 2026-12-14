import { type ColorValue, PlatformColor } from 'react-native';

import { type ExpenseSliceColorToken } from '../../ledger/types';

const SLICE_COLOR_MAP: Record<ExpenseSliceColorToken, ColorValue> = {
  blue: PlatformColor('systemBlue'),
  teal: PlatformColor('systemTeal'),
  orange: PlatformColor('systemOrange'),
  indigo: PlatformColor('systemIndigo'),
  pink: PlatformColor('systemPink'),
  green: PlatformColor('systemGreen'),
  purple: PlatformColor('systemPurple'),
  gray: PlatformColor('systemGray2'),
};

export function resolveSliceColor(token: ExpenseSliceColorToken): ColorValue {
  return SLICE_COLOR_MAP[token];
}

export const PROJECT_SCOPE_COLOR: ColorValue = PlatformColor('systemBlue');
export const NON_PROJECT_SCOPE_COLOR: ColorValue = PlatformColor('systemPurple');
export const BAR_PRIMARY_COLOR: ColorValue = PlatformColor('systemBlue');
export const BAR_NON_PROJECT_COLOR: ColorValue = PlatformColor('systemPurple');
export const BAR_MUTED_COLOR: ColorValue = PlatformColor('systemGray4');
export const RULE_LINE_COLOR: ColorValue = PlatformColor('systemGray3');
