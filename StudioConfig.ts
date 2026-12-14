import { type ImageSourcePropType } from 'react-native';
import { type SFSymbol } from 'sf-symbols-typescript';

export type SceneId = 'coast' | 'dunes' | 'peaks';

export type SceneDefinition = {
  id: SceneId;
  title: string;
  icon: SFSymbol;
  image: ImageSourcePropType;
  tintColor: string;
  frostedTint: string;
};

export const SCENES: readonly SceneDefinition[] = [
  {
    id: 'coast',
    title: '海岸',
    icon: 'water.waves',
    image: require('./assets/coast.png'),
    tintColor: 'rgba(90, 200, 250, 0.24)',
    frostedTint: 'rgba(130, 220, 255, 0.18)',
  },
  {
    id: 'dunes',
    title: '沙丘',
    icon: 'sun.max.fill',
    image: require('./assets/dunes.png'),
    tintColor: 'rgba(255, 168, 52, 0.26)',
    frostedTint: 'rgba(255, 190, 100, 0.18)',
  },
  {
    id: 'peaks',
    title: '雪山',
    icon: 'mountain.2.fill',
    image: require('./assets/peaks.png'),
    tintColor: 'rgba(164, 156, 255, 0.25)',
    frostedTint: 'rgba(180, 175, 255, 0.18)',
  },
] as const;

export type PhysicsMode = 'spring' | 'gravity' | 'float' | 'breathe';

export type ModeDefinition = {
  id: PhysicsMode;
  title: string;
  menuTitle: string;
  icon: SFSymbol;
  hint: string;
  fallbackHint: string;
};

export const MODES: readonly ModeDefinition[] = [
  {
    id: 'spring',
    title: '回弹',
    menuTitle: '弹性回弹',
    icon: 'circle.circle',
    hint: '拖动玻璃球靠近融合，轻点有弹性',
    fallbackHint: '拖动玻璃球，松手带惯性回弹',
  },
  {
    id: 'gravity',
    title: '重力',
    menuTitle: '重力倾倒',
    icon: 'gyroscope',
    hint: '倾斜手机滚动碰撞，甩动或摇一摇散开',
    fallbackHint: '倾斜手机滚动碰撞，甩动或摇一摇散开',
  },
  {
    id: 'float',
    title: '浮游',
    menuTitle: '失重浮游',
    icon: 'sparkles',
    hint: '轻拨玻璃球在画面中失重漂浮',
    fallbackHint: '轻拨玻璃球在画面中失重漂浮',
  },
  {
    id: 'breathe',
    title: '呼吸',
    menuTitle: '呼吸引导',
    icon: 'wind',
    hint: '随液态玻璃的聚散放慢呼吸节奏',
    fallbackHint: '随玻璃球的聚散放慢呼吸节奏',
  },
] as const;

export type GlassTintMode = 'none' | 'scene' | 'ocean' | 'amber' | 'violet';

export const TINT_OPTIONS: readonly { id: GlassTintMode; title: string }[] = [
  { id: 'none', title: '纯净无色' },
  { id: 'scene', title: '随壁纸色调' },
  { id: 'ocean', title: '海盐冰蓝' },
  { id: 'amber', title: '落日琥珀' },
  { id: 'violet', title: '暮色星紫' },
] as const;

export function resolveGlassTint(
  tint: GlassTintMode,
  sceneId: SceneId,
): { glassTint?: string; frostedTint?: string } {
  switch (tint) {
    case 'none':
      return {};
    case 'scene': {
      const scene = SCENES.find(item => item.id === sceneId) ?? SCENES[0];
      return { glassTint: scene.tintColor, frostedTint: scene.frostedTint };
    }
    case 'ocean':
      return { glassTint: 'rgba(90, 200, 250, 0.24)', frostedTint: 'rgba(130, 220, 255, 0.18)' };
    case 'amber':
      return { glassTint: 'rgba(255, 168, 52, 0.26)', frostedTint: 'rgba(255, 190, 100, 0.18)' };
    case 'violet':
      return { glassTint: 'rgba(164, 156, 255, 0.25)', frostedTint: 'rgba(180, 175, 255, 0.18)' };
  }
}

export type ClockStyle = 'light' | 'bold' | 'serif' | 'mono';

export const CLOCK_STYLES: readonly { id: ClockStyle; title: string }[] = [
  { id: 'light', title: '纤细' },
  { id: 'bold', title: '醒目' },
  { id: 'serif', title: '衬线' },
  { id: 'mono', title: '等宽' },
] as const;

export type StudioSettings = {
  mode: PhysicsMode;
  clear: boolean;
  dropCount: number;
  fusionLevel: number;
  tint: GlassTintMode;
  haptics: boolean;
  parallax: boolean;
  clockStyle: ClockStyle;
  showSeconds: boolean;
  showClock: boolean;
};

export const DEFAULT_SETTINGS: StudioSettings = {
  mode: 'spring',
  clear: true,
  dropCount: 3,
  fusionLevel: 0.08,
  tint: 'none',
  haptics: true,
  parallax: true,
  clockStyle: 'light',
  showSeconds: false,
  showClock: true,
};

export const BREATHE_INHALE_SEC = 4;
export const BREATHE_HOLD_SEC = 2;
export const BREATHE_EXHALE_SEC = 6;
export const BREATHE_CYCLE_SEC = BREATHE_INHALE_SEC + BREATHE_HOLD_SEC + BREATHE_EXHALE_SEC;

export type BreatheCue = {
  phase: 'inhale' | 'hold' | 'exhale';
  label: string;
  secondsLeft: number;
};

export function getBreatheCue(elapsedSec: number): BreatheCue {
  const t = ((elapsedSec % BREATHE_CYCLE_SEC) + BREATHE_CYCLE_SEC) % BREATHE_CYCLE_SEC;
  if (t < BREATHE_INHALE_SEC) {
    return {
      phase: 'inhale',
      label: '吸气',
      secondsLeft: Math.max(1, Math.ceil(BREATHE_INHALE_SEC - t)),
    };
  }
  if (t < BREATHE_INHALE_SEC + BREATHE_HOLD_SEC) {
    return {
      phase: 'hold',
      label: '屏息',
      secondsLeft: Math.max(1, Math.ceil(BREATHE_INHALE_SEC + BREATHE_HOLD_SEC - t)),
    };
  }
  return {
    phase: 'exhale',
    label: '呼气',
    secondsLeft: Math.max(1, Math.ceil(BREATHE_CYCLE_SEC - t)),
  };
}
