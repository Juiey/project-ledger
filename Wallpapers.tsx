import {
  Button,
  Divider,
  GlassEffectContainer,
  Host,
  HStack,
  Label,
  Menu,
  Picker,
  RNHostView,
  TabView,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  font,
  foregroundStyle,
  ignoreSafeArea,
  labelStyle,
  padding,
  pickerStyle,
  tabViewStyle,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { LinearGradient } from 'expo-linear-gradient';
import { DeviceMotion } from 'expo-sensors';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type ImageSourcePropType, StyleSheet, View } from 'react-native';
import Animated, {
  clamp,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';

import { Drops, hasLiquidGlass } from './Glass';
import {
  MODES,
  type PhysicsMode,
  resolveGlassTint,
  type SceneId,
  SCENES,
  type StudioSettings,
} from './StudioConfig';
import { StudioSheet } from './StudioSheet';

const EARTH_GRAVITY = 9.80665;

type ParallaxBackdropProps = {
  image: ImageSourcePropType;
  parallaxEnabled: boolean;
  gravityX: SharedValue<number>;
  gravityY: SharedValue<number>;
};

function ParallaxBackdrop({
  image,
  parallaxEnabled,
  gravityX,
  gravityY,
}: ParallaxBackdropProps) {
  const reducedMotion = useReducedMotion();
  const activeParallax = useSharedValue(parallaxEnabled && !reducedMotion ? 1 : 0);

  useEffect(() => {
    activeParallax.value = parallaxEnabled && !reducedMotion ? 1 : 0;
  }, [activeParallax, parallaxEnabled, reducedMotion]);

  const parallaxStyle = useAnimatedStyle(() => {
    if (activeParallax.value === 0) {
      return { transform: [{ scale: 1 }, { translateX: 0 }, { translateY: 0 }] };
    }
    const tx = clamp(-gravityX.value * 13, -11, 11);
    const ty = clamp(-(gravityY.value - 0.55) * 13, -11, 11);
    return {
      transform: [{ scale: 1.07 }, { translateX: tx }, { translateY: ty }],
    };
  });

  return (
    <Animated.Image
      source={image}
      style={[styles.image, parallaxStyle]}
      resizeMode="cover"
      accessible={false}
    />
  );
}

export type WallpaperTabsProps = {
  settings: StudioSettings;
  onSettingsChange: (patch: Partial<StudioSettings>) => void;
  onResetSettings: () => void;
  breatheOriginMs: number;
  children: ReactNode;
};

export function WallpaperTabs({
  settings,
  onSettingsChange,
  onResetSettings,
  breatheOriginMs,
  children,
}: WallpaperTabsProps) {
  const [activeScene, setActiveScene] = useState<SceneId>(SCENES[0].id);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [scatterNonce, setScatterNonce] = useState(0);

  const reducedMotion = useReducedMotion();
  const gravityX = useSharedValue(0);
  const gravityY = useSharedValue(0.85);
  const shakeNonce = useSharedValue(0);
  const smoothGxRef = useRef(0);
  const smoothGyRef = useRef(0.85);
  const shakeCountRef = useRef(0);
  const lastShakeMsRef = useRef(0);
  const modeRef = useRef<PhysicsMode>(settings.mode);
  modeRef.current = settings.mode;

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setAppActive(state === 'active');
    });
    return () => sub.remove();
  }, []);

  const needsSensor =
    appActive &&
    (settings.mode === 'gravity' ||
      settings.mode === 'float' ||
      (settings.parallax && !reducedMotion));

  useEffect(() => {
    if (!needsSensor) {
      return;
    }

    let cancelled = false;
    let subscription: { remove: () => void } | null = null;

    DeviceMotion.isAvailableAsync()
      .then(available => {
        if (!available || cancelled) return;
        DeviceMotion.setUpdateInterval(20);
        subscription = DeviceMotion.addListener(data => {
          const total = data.accelerationIncludingGravity;
          const user = data.acceleration;
          if (total) {
            const rawGx = (total.x - (user?.x ?? 0)) / EARTH_GRAVITY;
            const rawGy = -((total.y - (user?.y ?? 0)) / EARTH_GRAVITY);
            const clampedGx = Math.max(-1.2, Math.min(1.2, rawGx));
            const clampedGy = Math.max(-1.2, Math.min(1.2, rawGy));
            // Low-pass filter on fused gravity keeps tilt physics and parallax silky smooth.
            smoothGxRef.current = smoothGxRef.current * 0.8 + clampedGx * 0.2;
            smoothGyRef.current = smoothGyRef.current * 0.8 + clampedGy * 0.2;
            gravityX.value = smoothGxRef.current;
            gravityY.value = smoothGyRef.current;
          }
          if (user && (modeRef.current === 'gravity' || modeRef.current === 'float')) {
            const userG = Math.hypot(user.x, user.y, user.z) / EARTH_GRAVITY;
            const now = Date.now();
            if (userG > 1.85 && now - lastShakeMsRef.current > 650) {
              lastShakeMsRef.current = now;
              shakeCountRef.current += 1;
              shakeNonce.value = shakeCountRef.current;
            }
          }
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [gravityX, gravityY, needsSensor, shakeNonce]);

  const handleScatter = useCallback(() => {
    setScatterNonce(value => value + 1);
  }, []);

  const currentMode = MODES.find(m => m.id === settings.mode) ?? MODES[0];
  const controlButtonStyle = buttonStyle(hasLiquidGlass ? 'glass' : 'bordered');
  const modeHint = hasLiquidGlass ? currentMode.hint : currentMode.fallbackHint;
  const isFreePhysics = settings.mode === 'gravity' || settings.mode === 'float';

  const tabView = (
    /* Uncontrolled selection keeps all tab interactions and transitions in SwiftUI. */
    <TabView
      defaultSelection={SCENES[0].id}
      onSelectionChange={selection => {
        if (selection === 'coast' || selection === 'dunes' || selection === 'peaks') {
          setActiveScene(selection);
        }
      }}
      modifiers={[tabViewStyle({ type: 'automatic' })]}>
      {SCENES.map(({ id, title, icon, image }) => {
        const tintColors = resolveGlassTint(settings.tint, id);
        return (
          <TabView.Tab key={id} value={id} label={title} systemImage={icon}>
            <ZStack alignment="bottom">
              {/* Only the backdrop extends under the system bar. */}
              <ZStack modifiers={[ignoreSafeArea({ regions: 'container' })]}>
                <RNHostView>
                  <View style={styles.screen} collapsable={false}>
                    <ParallaxBackdrop
                      image={image}
                      parallaxEnabled={settings.parallax}
                      gravityX={gravityX}
                      gravityY={gravityY}
                    />
                    <LinearGradient colors={['transparent', '#00081499']} style={styles.shade} />
                    {children}
                    <Drops
                      active={appActive && activeScene === id}
                      clear={settings.clear}
                      mode={settings.mode}
                      count={settings.dropCount}
                      fusionLevel={settings.fusionLevel}
                      glassTint={tintColors.glassTint}
                      frostedTint={tintColors.frostedTint}
                      haptics={settings.haptics}
                      gravityX={gravityX}
                      gravityY={gravityY}
                      shakeNonce={shakeNonce}
                      scatterNonce={scatterNonce}
                      breatheOriginMs={breatheOriginMs}
                    />
                  </View>
                </RNHostView>
              </ZStack>

              <VStack spacing={10} modifiers={[padding({ horizontal: 16, bottom: 16 })]}>
                <Text
                  modifiers={[
                    font({ size: 13, weight: 'medium' }),
                    foregroundStyle('#FFFFFFE0'),
                  ]}>
                  {modeHint}
                </Text>
                <GlassEffectContainer spacing={10}>
                  <HStack spacing={10}>
                    <Menu
                      label={currentMode.title}
                      systemImage={currentMode.icon}
                      modifiers={[
                        controlButtonStyle,
                        controlSize('large'),
                        foregroundStyle('#FFFFFF'),
                      ]}>
                      <Picker
                        label="互动模式"
                        selection={settings.mode}
                        onSelectionChange={value =>
                          onSettingsChange({ mode: value as PhysicsMode })
                        }
                        modifiers={[pickerStyle('inline')]}>
                        {MODES.map(mode => (
                          <Label
                            key={mode.id}
                            title={mode.menuTitle}
                            systemImage={mode.icon}
                            modifiers={[tag(mode.id)]}
                          />
                        ))}
                      </Picker>
                      <Divider />
                      <Button
                        label={isFreePhysics ? '震散玻璃球' : '轻弹水波'}
                        systemImage="sparkles"
                        onPress={handleScatter}
                      />
                    </Menu>

                    <Button
                      label={settings.clear ? '通透' : '柔和'}
                      systemImage={settings.clear ? 'drop' : 'drop.fill'}
                      onPress={() => onSettingsChange({ clear: !settings.clear })}
                      modifiers={[
                        controlButtonStyle,
                        controlSize('large'),
                        foregroundStyle('#FFFFFF'),
                      ]}
                    />

                    <Button
                      label="工坊"
                      systemImage="slider.horizontal.3"
                      onPress={() => setSheetOpen(true)}
                      modifiers={[
                        controlButtonStyle,
                        controlSize('large'),
                        buttonBorderShape('circle'),
                        labelStyle('iconOnly'),
                        foregroundStyle('#FFFFFF'),
                        accessibilityLabel('打开玻璃工坊'),
                      ]}
                    />
                  </HStack>
                </GlassEffectContainer>
              </VStack>
            </ZStack>
          </TabView.Tab>
        );
      })}
    </TabView>
  );

  return (
    <Host style={styles.screen} colorScheme="dark">
      <StudioSheet
        isPresented={sheetOpen}
        onIsPresentedChange={setSheetOpen}
        anchor={tabView}
        settings={settings}
        onSettingsChange={onSettingsChange}
        onScatter={handleScatter}
        onReset={onResetSettings}
      />
    </Host>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  image: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  shade: { position: 'absolute', bottom: 0, width: '100%', height: '38%' },
});
