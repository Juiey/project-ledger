import { BlurView } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  type SharedValue,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import {
  BREATHE_CYCLE_SEC,
  BREATHE_HOLD_SEC,
  BREATHE_INHALE_SEC,
  type PhysicsMode,
} from './StudioConfig';

export const hasLiquidGlass = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

const MAX_DROPS = 6;

const DROP_LAYOUT: readonly { dx: number; dy: number; size: number }[] = [
  { dx: -0.06, dy: 0, size: 0.38 },
  { dx: 0.23, dy: 0.17, size: 0.19 },
  { dx: 0.18, dy: -0.18, size: 0.12 },
  { dx: -0.28, dy: 0.21, size: 0.15 },
  { dx: -0.27, dy: -0.16, size: 0.11 },
  { dx: 0.04, dy: 0.28, size: 0.13 },
];

type HapticKind = 'selection' | 'soft' | 'light' | 'medium';

function modeToCode(mode: PhysicsMode): number {
  switch (mode) {
    case 'spring':
      return 0;
    case 'gravity':
      return 1;
    case 'float':
      return 2;
    case 'breathe':
      return 3;
  }
}

type DropSlot = {
  x: SharedValue<number>;
  y: SharedValue<number>;
  vx: SharedValue<number>;
  vy: SharedValue<number>;
  scale: SharedValue<number>;
  dragging: SharedValue<number>;
};

function useDropSlot(initialX: number, initialY: number): DropSlot {
  const x = useSharedValue(initialX);
  const y = useSharedValue(initialY);
  const vx = useSharedValue(0);
  const vy = useSharedValue(0);
  const scale = useSharedValue(1);
  const dragging = useSharedValue(0);
  return useMemo(
    () => ({ x, y, vx, vy, scale, dragging }),
    [x, y, vx, vy, scale, dragging],
  );
}

type DropSurfaceProps = {
  size: number;
  clear: boolean;
  glassTint?: string;
  frostedTint?: string;
  reduceTransparency: boolean;
};

function DropSurface({
  size,
  clear,
  glassTint,
  frostedTint,
  reduceTransparency,
}: DropSurfaceProps) {
  const reducedMotion = useReducedMotion();
  const style = { width: size, height: size, borderRadius: size / 2 };

  if (!hasLiquidGlass) {
    if (reduceTransparency) {
      return (
        <View
          style={[
            style,
            styles.frostedOpaque,
            frostedTint ? { backgroundColor: frostedTint } : null,
          ]}
        />
      );
    }
    return (
      <BlurView
        intensity={clear ? 12 : 58}
        tint="light"
        style={[
          style,
          styles.frosted,
          frostedTint ? { backgroundColor: frostedTint } : null,
        ]}
      />
    );
  }

  return (
    <GlassView
      style={style}
      glassEffectStyle={{ style: clear ? 'clear' : 'regular', animate: !reducedMotion }}
      tintColor={glassTint}
      isInteractive
    />
  );
}

type DropViewProps = {
  index: number;
  slot: DropSlot;
  size: number;
  clear: boolean;
  glassTint?: string;
  frostedTint?: string;
  reduceTransparency: boolean;
  boundsMinX: SharedValue<number>;
  boundsMaxX: SharedValue<number>;
  boundsMinY: SharedValue<number>;
  boundsMaxY: SharedValue<number>;
  modeSV: SharedValue<number>;
  reducedMotionSV: SharedValue<number>;
  hapticsSV: SharedValue<number>;
  onHaptic: (kind: HapticKind) => void;
};

function DropView({
  index,
  slot,
  size,
  clear,
  glassTint,
  frostedTint,
  reduceTransparency,
  boundsMinX,
  boundsMaxX,
  boundsMinY,
  boundsMaxY,
  modeSV,
  reducedMotionSV,
  hapticsSV,
  onHaptic,
}: DropViewProps) {
  const radius = size / 2;
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const maxTravel = useSharedValue(0);

  const drag = usePanGesture({
    minDistance: 1,
    onBegin: () => {
      'worklet';
      slot.dragging.value = 1;
      slot.vx.value = 0;
      slot.vy.value = 0;
      startX.value = slot.x.value;
      startY.value = slot.y.value;
      maxTravel.value = 0;
      slot.scale.value = withSpring(1.08, { stiffness: 320, damping: 20 });
      if (hapticsSV.value === 1) {
        scheduleOnRN(onHaptic, 'selection');
      }
    },
    onUpdate: ({ translationX, translationY, velocityX, velocityY }) => {
      'worklet';
      const travel = Math.hypot(translationX, translationY);
      if (travel > maxTravel.value) {
        maxTravel.value = travel;
      }
      slot.x.value = clamp(
        startX.value + translationX,
        boundsMinX.value + radius,
        boundsMaxX.value - radius,
      );
      slot.y.value = clamp(
        startY.value + translationY,
        boundsMinY.value + radius,
        boundsMaxY.value - radius,
      );
      slot.vx.value = clamp(velocityX, -1500, 1500);
      slot.vy.value = clamp(velocityY, -1500, 1500);
    },
    onDeactivate: ({ velocityX, velocityY }) => {
      'worklet';
      slot.vx.value = clamp(velocityX, -1500, 1500);
      slot.vy.value = clamp(velocityY, -1500, 1500);
    },
    onFinalize: () => {
      'worklet';
      slot.dragging.value = 0;
      if (maxTravel.value < 7) {
        // Crisp single tap: lively elastic jelly bounce + gentle pop impulse.
        const bouncePeak = reducedMotionSV.value === 1 ? 1.06 : 1.18;
        slot.scale.value = withSequence(
          withSpring(bouncePeak, { stiffness: 580, damping: 16 }),
          withSpring(1, { stiffness: 300, damping: 11 }),
        );
        if (modeSV.value === 1 || modeSV.value === 2) {
          const angle = ((index * 1.618) % 1) * Math.PI * 2;
          slot.vx.value += Math.cos(angle) * 220;
          slot.vy.value -= 340;
        } else if (modeSV.value === 0) {
          slot.vy.value -= 220;
        }
        if (hapticsSV.value === 1) {
          scheduleOnRN(onHaptic, 'light');
        }
        return;
      }
      slot.scale.value = withSpring(1, { stiffness: 260, damping: 14 });
    },
  });

  const motion = useAnimatedStyle(() => ({
    transform: [
      { translateX: slot.x.value - radius },
      { translateY: slot.y.value - radius },
      { scale: slot.scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={drag}>
      <Animated.View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`玻璃球 ${index + 1}`}
        accessibilityHint="可拖动或轻点互动"
        style={[styles.dropAnchor, { width: size, height: size }, motion]}>
        <DropSurface
          size={size}
          clear={clear}
          glassTint={glassTint}
          frostedTint={frostedTint}
          reduceTransparency={reduceTransparency}
        />
      </Animated.View>
    </GestureDetector>
  );
}

export type DropsProps = {
  active: boolean;
  clear: boolean;
  mode: PhysicsMode;
  count: number;
  fusionLevel: number;
  glassTint?: string;
  frostedTint?: string;
  haptics: boolean;
  gravityX: SharedValue<number>;
  gravityY: SharedValue<number>;
  shakeNonce: SharedValue<number>;
  scatterNonce: number;
  breatheOriginMs: number;
};

export function Drops({
  active,
  clear,
  mode,
  count,
  fusionLevel,
  glassTint,
  frostedTint,
  haptics,
  gravityX,
  gravityY,
  shakeNonce,
  scatterNonce,
  breatheOriginMs,
}: DropsProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then(enabled => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setReduceTransparency,
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const unit = Math.min(width, height * 0.54, 490);
  const cx = width / 2;
  const cy = height * 0.46;
  const clampedCount = Math.max(2, Math.min(MAX_DROPS, count));
  const fusionSpacing = unit * fusionLevel;

  const specs = useMemo(
    () =>
      DROP_LAYOUT.map(item => ({
        homeX: cx + unit * item.dx,
        homeY: cy + unit * item.dy,
        size: unit * item.size,
        radius: (unit * item.size) / 2,
      })),
    [cx, cy, unit],
  );

  // Fixed pool of 6 zero-allocation UI-thread drop slots initialized at home positions.
  const slot0 = useDropSlot(specs[0].homeX, specs[0].homeY);
  const slot1 = useDropSlot(specs[1].homeX, specs[1].homeY);
  const slot2 = useDropSlot(specs[2].homeX, specs[2].homeY);
  const slot3 = useDropSlot(specs[3].homeX, specs[3].homeY);
  const slot4 = useDropSlot(specs[4].homeX, specs[4].homeY);
  const slot5 = useDropSlot(specs[5].homeX, specs[5].homeY);
  const slots = useMemo(
    () => [slot0, slot1, slot2, slot3, slot4, slot5],
    [slot0, slot1, slot2, slot3, slot4, slot5],
  );

  const initialized = useSharedValue(0);
  const prevCountSV = useSharedValue(clampedCount);
  const countSV = useSharedValue(clampedCount);
  const modeSV = useSharedValue(modeToCode(mode));
  const hapticsSV = useSharedValue(haptics ? 1 : 0);
  const reducedMotionSV = useSharedValue(reducedMotion ? 1 : 0);
  const fusionSV = useSharedValue(fusionSpacing);
  const unitSV = useSharedValue(unit);
  const cxSV = useSharedValue(cx);
  const cySV = useSharedValue(cy);
  const boundsMinX = useSharedValue(8);
  const boundsMaxX = useSharedValue(Math.max(100, width - 8));
  const boundsMinY = useSharedValue(insets.top + 8);
  const boundsMaxY = useSharedValue(Math.max(220, height - insets.bottom - 148));
  const breatheOriginSV = useSharedValue(breatheOriginMs);
  const lastBreathePhase = useSharedValue(-1);
  const lastHapticMs = useSharedValue(0);
  const mergedMask = useSharedValue(0);
  const lastShakeHandled = useSharedValue(-1);
  const scatterRequest = useSharedValue(scatterNonce);
  const lastScatterHandled = useSharedValue(scatterNonce);
  const elapsedFloat = useSharedValue(0);

  const homeXs = useSharedValue(specs.map(s => s.homeX));
  const homeYs = useSharedValue(specs.map(s => s.homeY));
  const radii = useSharedValue(specs.map(s => s.radius));

  // Sync React props to SharedValues without resetting drop trajectories.
  useEffect(() => {
    const minX = 8;
    const maxX = Math.max(100, width - 8);
    const minY = insets.top + 8;
    const maxY = Math.max(220, height - insets.bottom - 148);

    boundsMinX.value = minX;
    boundsMaxX.value = maxX;
    boundsMinY.value = minY;
    boundsMaxY.value = maxY;
    unitSV.value = unit;
    cxSV.value = cx;
    cySV.value = cy;
    homeXs.value = specs.map(s => s.homeX);
    homeYs.value = specs.map(s => s.homeY);
    radii.value = specs.map(s => s.radius);

    if (initialized.value === 0) {
      for (let i = 0; i < MAX_DROPS; i++) {
        slots[i].x.value = specs[i].homeX;
        slots[i].y.value = specs[i].homeY;
        slots[i].vx.value = 0;
        slots[i].vy.value = 0;
        slots[i].scale.value = 1;
      }
      initialized.value = 1;
    } else {
      for (let i = 0; i < MAX_DROPS; i++) {
        const r = specs[i].radius;
        slots[i].x.value = Math.min(maxX - r, Math.max(minX + r, slots[i].x.value));
        slots[i].y.value = Math.min(maxY - r, Math.max(minY + r, slots[i].y.value));
      }
    }
  }, [
    boundsMaxX,
    boundsMaxY,
    boundsMinX,
    boundsMinY,
    cx,
    cxSV,
    cy,
    cySV,
    height,
    homeXs,
    homeYs,
    initialized,
    insets.bottom,
    insets.top,
    radii,
    slots,
    specs,
    unit,
    unitSV,
    width,
  ]);

  useEffect(() => {
    const prev = prevCountSV.value;
    countSV.value = clampedCount;
    if (clampedCount > prev) {
      for (let i = prev; i < clampedCount; i++) {
        slots[i].x.value = specs[i].homeX;
        slots[i].y.value = specs[i].homeY;
        slots[i].vx.value = 0;
        slots[i].vy.value = 0;
        // Scale pop from 0.25 -> 1 while keeping opacity 1 so UIGlassEffect always mounts cleanly.
        slots[i].scale.value = reducedMotion ? 1 : 0.25;
        slots[i].scale.value = withSpring(1, { stiffness: 260, damping: 16 });
      }
    }
    prevCountSV.value = clampedCount;
  }, [clampedCount, countSV, prevCountSV, reducedMotion, slots, specs]);

  useEffect(() => {
    const nextCode = modeToCode(mode);
    const prevCode = modeSV.value;
    modeSV.value = nextCode;
    if (nextCode === 2 && prevCode !== 2 && !reducedMotion) {
      // Give drops a gentle floating drift when entering zero-G mode.
      for (let i = 0; i < MAX_DROPS; i++) {
        const speed = Math.hypot(slots[i].vx.value, slots[i].vy.value);
        if (speed < 45) {
          const angle = i * 1.15 + 0.4;
          slots[i].vx.value = Math.cos(angle) * (55 + (i % 3) * 18);
          slots[i].vy.value = Math.sin(angle) * (55 + ((i + 1) % 3) * 18);
        }
      }
    }
    if (nextCode !== 3) {
      lastBreathePhase.value = -1;
      for (let i = 0; i < MAX_DROPS; i++) {
        if (slots[i].dragging.value === 0) {
          slots[i].scale.value = withSpring(1, { stiffness: 240, damping: 18 });
        }
      }
    }
  }, [lastBreathePhase, mode, modeSV, reducedMotion, slots]);

  useEffect(() => {
    hapticsSV.value = haptics ? 1 : 0;
  }, [haptics, hapticsSV]);

  useEffect(() => {
    reducedMotionSV.value = reducedMotion ? 1 : 0;
  }, [reducedMotion, reducedMotionSV]);

  useEffect(() => {
    fusionSV.value = fusionSpacing;
  }, [fusionSV, fusionSpacing]);

  useEffect(() => {
    breatheOriginSV.value = breatheOriginMs;
  }, [breatheOriginMs, breatheOriginSV]);

  useEffect(() => {
    scatterRequest.value = scatterNonce;
    if (!active) {
      lastScatterHandled.value = scatterNonce;
    }
  }, [active, lastScatterHandled, scatterNonce, scatterRequest]);

  const triggerHaptic = useCallback((kind: HapticKind) => {
    switch (kind) {
      case 'selection':
        void Haptics.selectionAsync();
        break;
      case 'soft':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
        break;
      case 'light':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case 'medium':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
    }
  }, []);

  const frameCallback = useFrameCallback(frameInfo => {
    'worklet';
    const dt = Math.min((frameInfo.timeSincePreviousFrame ?? 16.67) / 1000, 0.04);
    if (dt <= 0) return;

    const nowMs = frameInfo.timestamp;
    const n = countSV.value;
    const m = modeSV.value;
    const minX = boundsMinX.value;
    const maxX = boundsMaxX.value;
    const minY = boundsMinY.value;
    const maxY = boundsMaxY.value;
    const hX = homeXs.value;
    const hY = homeYs.value;
    const rs = radii.value;
    const fusion = fusionSV.value;
    const reduced = reducedMotionSV.value === 1;
    const canHaptic = hapticsSV.value === 1;

    const fireHaptic = (kind: HapticKind, minGapMs: number) => {
      if (!canHaptic) return;
      if (nowMs - lastHapticMs.value < minGapMs) return;
      lastHapticMs.value = nowMs;
      scheduleOnRN(triggerHaptic, kind);
    };

    // Handle physical shake or menu scatter trigger.
    if (lastShakeHandled.value < 0) {
      lastShakeHandled.value = shakeNonce.value;
    }
    const shakeChanged = shakeNonce.value !== lastShakeHandled.value;
    const scatterChanged = scatterRequest.value !== lastScatterHandled.value;
    if (shakeChanged || scatterChanged) {
      lastShakeHandled.value = shakeNonce.value;
      lastScatterHandled.value = scatterRequest.value;
      const centerX = cxSV.value;
      const centerY = cySV.value;
      if (m === 1 || m === 2) {
        const power = shakeChanged ? 760 : 540;
        for (let i = 0; i < n; i++) {
          if (slots[i].dragging.value === 1) continue;
          const dx = slots[i].x.value - centerX;
          const dy = slots[i].y.value - centerY;
          const len = Math.hypot(dx, dy);
          const angle = len > 6 ? Math.atan2(dy, dx) : i * ((Math.PI * 2) / n) + 0.35;
          const boost = power * (0.75 + (i % 3) * 0.22);
          slots[i].vx.value += Math.cos(angle + 0.25) * boost;
          slots[i].vy.value += Math.sin(angle + 0.25) * boost - (m === 1 ? 260 : 0);
        }
        fireHaptic(shakeChanged ? 'medium' : 'light', 120);
      } else {
        for (let i = 0; i < n; i++) {
          if (slots[i].dragging.value === 1) continue;
          const angle = i * ((Math.PI * 2) / n) + 0.5;
          if (!reduced) {
            if (m === 3) {
              slots[i].x.value = clamp(
                slots[i].x.value + Math.cos(angle) * 28,
                minX + rs[i],
                maxX - rs[i],
              );
              slots[i].y.value = clamp(
                slots[i].y.value + Math.sin(angle) * 28,
                minY + rs[i],
                maxY - rs[i],
              );
            } else {
              slots[i].vx.value += Math.cos(angle) * 420;
              slots[i].vy.value += Math.sin(angle) * 420;
            }
            slots[i].scale.value = withSequence(
              withSpring(1.16, { stiffness: 520, damping: 16 }),
              withSpring(1, { stiffness: 280, damping: 12 }),
            );
          }
        }
        fireHaptic('light', 120);
      }
    }

    // Mode 0: Elastic Spring back to home with throw inertia.
    if (m === 0) {
      const k = reduced ? 115 : 155;
      const damping = reduced ? 22 : 14.5;
      for (let i = 0; i < n; i++) {
        const s = slots[i];
        if (s.dragging.value === 1) continue;
        const dx = hX[i] - s.x.value;
        const dy = hY[i] - s.y.value;
        const speed = Math.hypot(s.vx.value, s.vy.value);
        if (Math.hypot(dx, dy) < 0.25 && speed < 0.6) {
          s.x.value = hX[i];
          s.y.value = hY[i];
          s.vx.value = 0;
          s.vy.value = 0;
          continue;
        }
        s.vx.value += (dx * k - s.vx.value * damping) * dt;
        s.vy.value += (dy * k - s.vy.value * damping) * dt;
        s.x.value = clamp(s.x.value + s.vx.value * dt, minX + rs[i], maxX - rs[i]);
        s.y.value = clamp(s.y.value + s.vy.value * dt, minY + rs[i], maxY - rs[i]);
      }
    }

    // Mode 1: Tilt Gravity + Wall Bounces + Elastic Mercury Collisions.
    if (m === 1) {
      const accel = reduced ? 650 : 1520;
      const gx = gravityX.value;
      const gy = gravityY.value;
      const airDrag = Math.pow(0.986, dt * 60);

      for (let i = 0; i < n; i++) {
        const s = slots[i];
        if (s.dragging.value === 1) continue;
        s.vx.value = (s.vx.value + gx * accel * dt) * airDrag;
        s.vy.value = (s.vy.value + gy * accel * dt) * airDrag;
        s.vx.value = clamp(s.vx.value, -1700, 1700);
        s.vy.value = clamp(s.vy.value, -1700, 1700);

        let nx = s.x.value + s.vx.value * dt;
        let ny = s.y.value + s.vy.value * dt;
        const r = rs[i];
        const left = minX + r;
        const right = maxX - r;
        const top = minY + r;
        const bottom = maxY - r;

        if (nx < left) {
          const impact = -s.vx.value;
          nx = left;
          s.vx.value = impact < 48 ? 0 : impact * 0.66;
          if (impact > 210) fireHaptic(impact > 620 ? 'medium' : 'soft', 75);
        } else if (nx > right) {
          const impact = s.vx.value;
          nx = right;
          s.vx.value = impact < 48 ? 0 : -impact * 0.66;
          if (impact > 210) fireHaptic(impact > 620 ? 'medium' : 'soft', 75);
        }

        if (ny < top) {
          const impact = -s.vy.value;
          ny = top;
          s.vy.value = impact < 48 ? 0 : impact * 0.66;
          if (impact > 210) fireHaptic(impact > 620 ? 'medium' : 'soft', 75);
        } else if (ny > bottom) {
          const impact = s.vy.value;
          ny = bottom;
          s.vy.value = impact < 48 ? 0 : -impact * 0.66;
          if (impact > 210) fireHaptic(impact > 620 ? 'medium' : 'soft', 75);
        }

        s.x.value = nx;
        s.y.value = ny;
      }
    }

    // Mode 2: Zero-Gravity Space Float.
    if (m === 2) {
      elapsedFloat.value += dt;
      const t = elapsedFloat.value;
      const drag = Math.pow(0.993, dt * 60);

      for (let i = 0; i < n; i++) {
        const s = slots[i];
        if (s.dragging.value === 1) continue;
        if (!reduced) {
          s.vx.value += Math.sin(t * 0.75 + i * 1.9) * 26 * dt;
          s.vy.value += Math.cos(t * 0.62 + i * 2.4) * 26 * dt;
        }
        s.vx.value = clamp(s.vx.value * drag, -1000, 1000);
        s.vy.value = clamp(s.vy.value * drag, -1000, 1000);

        let nx = s.x.value + s.vx.value * dt;
        let ny = s.y.value + s.vy.value * dt;
        const r = rs[i];
        const left = minX + r;
        const right = maxX - r;
        const top = minY + r;
        const bottom = maxY - r;

        if (nx < left) {
          const impact = -s.vx.value;
          nx = left;
          s.vx.value = impact * 0.86;
          if (impact > 220) fireHaptic('soft', 90);
        } else if (nx > right) {
          const impact = s.vx.value;
          nx = right;
          s.vx.value = -impact * 0.86;
          if (impact > 220) fireHaptic('soft', 90);
        }

        if (ny < top) {
          const impact = -s.vy.value;
          ny = top;
          s.vy.value = impact * 0.86;
          if (impact > 220) fireHaptic('soft', 90);
        } else if (ny > bottom) {
          const impact = s.vy.value;
          ny = bottom;
          s.vy.value = -impact * 0.86;
          if (impact > 220) fireHaptic('soft', 90);
        }

        s.x.value = nx;
        s.y.value = ny;
      }
    }

    // Mode 3: Guided 4-2-6 Liquid Glass Breathing Choreography.
    if (m === 3) {
      const elapsedSec = Math.max(0, (Date.now() - breatheOriginSV.value) / 1000);
      const cycleT = elapsedSec % BREATHE_CYCLE_SEC;
      let phase = 2;
      let progress = 0;

      if (cycleT < BREATHE_INHALE_SEC) {
        phase = 0;
        const u = cycleT / BREATHE_INHALE_SEC;
        progress = 0.5 - 0.5 * Math.cos(Math.PI * u);
      } else if (cycleT < BREATHE_INHALE_SEC + BREATHE_HOLD_SEC) {
        phase = 1;
        progress = 1;
      } else {
        phase = 2;
        const u = (cycleT - BREATHE_INHALE_SEC - BREATHE_HOLD_SEC) / (BREATHE_CYCLE_SEC - BREATHE_INHALE_SEC - BREATHE_HOLD_SEC);
        progress = 0.5 + 0.5 * Math.cos(Math.PI * u);
      }

      if (phase !== lastBreathePhase.value) {
        if (lastBreathePhase.value !== -1 && (phase === 0 || phase === 2)) {
          fireHaptic('soft', 400);
        }
        lastBreathePhase.value = phase;
      }

      const centerX = cxSV.value;
      const centerY = cySV.value;
      const follow = 1 - Math.exp(-6.5 * dt);
      const r0 = rs[0];

      if (slots[0].dragging.value === 0) {
        slots[0].x.value += (centerX - slots[0].x.value) * follow;
        slots[0].y.value += (centerY - slots[0].y.value) * follow;
        slots[0].vx.value = 0;
        slots[0].vy.value = 0;
        const targetScale = reduced ? 0.98 + 0.05 * progress : 0.94 + 0.22 * progress;
        slots[0].scale.value += (targetScale - slots[0].scale.value) * follow;
      }

      const satellites = Math.max(1, n - 1);
      for (let i = 1; i < n; i++) {
        const s = slots[i];
        if (s.dragging.value === 1) continue;
        const baseAngle = ((i - 1) / satellites) * Math.PI * 2 - Math.PI / 4;
        const angle = reduced ? baseAngle : baseAngle + elapsedSec * 0.14;
        const outerR = r0 + rs[i] + fusion * 1.1 + unitSV.value * 0.075;
        const innerR = Math.max(r0 * 0.45, r0 - rs[i] * 0.2);
        const orbitR = outerR + (innerR - outerR) * progress;
        const targetX = clamp(
          centerX + Math.cos(angle) * orbitR,
          minX + rs[i],
          maxX - rs[i],
        );
        const targetY = clamp(
          centerY + Math.sin(angle) * orbitR,
          minY + rs[i],
          maxY - rs[i],
        );
        s.x.value += (targetX - s.x.value) * follow;
        s.y.value += (targetY - s.y.value) * follow;
        s.vx.value = 0;
        s.vy.value = 0;
        const satScale = reduced ? 1 : 0.96 + 0.08 * progress;
        s.scale.value += (satScale - s.scale.value) * follow;
      }
    }

    // Pairwise collisions (Gravity & Float) + Liquid Glass merge haptic detection.
    let nextMask = mergedMask.value;
    let pairBit = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const bit = 1 << pairBit;
        pairBit += 1;

        const a = slots[i];
        const b = slots[j];
        const dx = b.x.value - a.x.value;
        const dy = b.y.value - a.y.value;
        const dist = Math.hypot(dx, dy);
        const sumR = rs[i] + rs[j];

        // Track fusion proximity with hysteresis for delicate merge Taptic feedback.
        const mergeThreshold = sumR + fusion * 0.82;
        const unmergeThreshold = sumR + fusion * 1.18;
        const wasMerged = (nextMask & bit) !== 0;

        if (!wasMerged && dist < mergeThreshold) {
          nextMask |= bit;
          if (m !== 3 && (a.dragging.value === 1 || b.dragging.value === 1)) {
            fireHaptic('soft', 95);
          }
        } else if (wasMerged && dist > unmergeThreshold) {
          nextMask &= ~bit;
        }

        // Elastic squishy circle collisions in Gravity (1) and Float (2).
        if (m === 1 || m === 2) {
          const minDist = sumR * (m === 1 ? 0.9 : 0.86);
          if (dist < minDist) {
            const nx = dist > 0.001 ? dx / dist : 1;
            const ny = dist > 0.001 ? dy / dist : 0;
            const overlap = minDist - dist;
            const aDrag = a.dragging.value === 1;
            const bDrag = b.dragging.value === 1;
            const invMassA = aDrag ? 0 : 1 / (rs[i] * rs[i]);
            const invMassB = bDrag ? 0 : 1 / (rs[j] * rs[j]);
            const invMassSum = invMassA + invMassB;

            if (invMassSum > 0) {
              const sep = overlap / invMassSum;
              a.x.value = clamp(
                a.x.value - nx * sep * invMassA,
                minX + rs[i],
                maxX - rs[i],
              );
              a.y.value = clamp(
                a.y.value - ny * sep * invMassA,
                minY + rs[i],
                maxY - rs[i],
              );
              b.x.value = clamp(
                b.x.value + nx * sep * invMassB,
                minX + rs[j],
                maxX - rs[j],
              );
              b.y.value = clamp(
                b.y.value + ny * sep * invMassB,
                minY + rs[j],
                maxY - rs[j],
              );

              const rvx = b.vx.value - a.vx.value;
              const rvy = b.vy.value - a.vy.value;
              const velAlongNormal = rvx * nx + rvy * ny;

              if (velAlongNormal < 0) {
                const restitution = m === 1 ? 0.72 : 0.82;
                const impulse = (-(1 + restitution) * velAlongNormal) / invMassSum;
                if (!aDrag) {
                  a.vx.value -= impulse * invMassA * nx;
                  a.vy.value -= impulse * invMassA * ny;
                }
                if (!bDrag) {
                  b.vx.value += impulse * invMassB * nx;
                  b.vy.value += impulse * invMassB * ny;
                }
                const impactSpeed = -velAlongNormal;
                if (impactSpeed > 180) {
                  fireHaptic(
                    impactSpeed > 650 ? 'medium' : impactSpeed > 340 ? 'light' : 'soft',
                    80,
                  );
                }
              }
            }
          }
        }
      }
    }
    mergedMask.value = nextMask;
  }, false);

  useEffect(() => {
    if (active) {
      lastShakeHandled.value = -1;
      lastScatterHandled.value = scatterNonce;
    }
    frameCallback.setActive(active);
  }, [active, frameCallback, lastScatterHandled, lastShakeHandled, scatterNonce]);

  const dropElements = specs.slice(0, clampedCount).map((spec, index) => (
    <DropView
      key={index}
      index={index}
      slot={slots[index]}
      size={spec.size}
      clear={clear}
      glassTint={glassTint}
      frostedTint={frostedTint}
      reduceTransparency={reduceTransparency}
      boundsMinX={boundsMinX}
      boundsMaxX={boundsMaxX}
      boundsMinY={boundsMinY}
      boundsMaxY={boundsMaxY}
      modeSV={modeSV}
      reducedMotionSV={reducedMotionSV}
      hapticsSV={hapticsSV}
      onHaptic={triggerHaptic}
    />
  ));

  return hasLiquidGlass ? (
    <GlassContainer style={StyleSheet.absoluteFill} spacing={fusionSpacing}>
      {dropElements}
    </GlassContainer>
  ) : (
    <View style={StyleSheet.absoluteFill}>{dropElements}</View>
  );
}

const styles = StyleSheet.create({
  dropAnchor: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  frosted: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.46)',
    borderBottomColor: 'rgba(255,255,255,0.2)',
  },
  frostedOpaque: {
    backgroundColor: 'rgba(235,244,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
  },
});
