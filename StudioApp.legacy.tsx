import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Platform,
  StyleSheet,
  Text,
  type TextStyle,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  type BreatheCue,
  type ClockStyle,
  DEFAULT_SETTINGS,
  getBreatheCue,
  type StudioSettings,
} from './StudioConfig';
import { WallpaperTabs } from './Wallpapers';

function getClockFontStyle(clockStyle: ClockStyle, fontSize: number): TextStyle {
  switch (clockStyle) {
    case 'bold':
      return {
        fontSize,
        fontWeight: '600',
        letterSpacing: -fontSize * 0.04,
      };
    case 'serif':
      return {
        fontSize,
        fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
        fontWeight: '400',
        letterSpacing: -fontSize * 0.03,
      };
    case 'mono':
      return {
        fontSize,
        fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
        fontWeight: '400',
        letterSpacing: -fontSize * 0.05,
      };
    case 'light':
    default:
      return {
        fontSize,
        fontWeight: '300',
        letterSpacing: -fontSize * 0.045,
      };
  }
}

type ClockProps = {
  clockStyle: ClockStyle;
  showSeconds: boolean;
  showClock: boolean;
  breatheMode: boolean;
  breatheOriginMs: number;
};

function Clock({
  clockStyle,
  showSeconds,
  showClock,
  breatheMode,
  breatheOriginMs,
}: ClockProps) {
  const [now, setNow] = useState(() => new Date());
  const [breatheCue, setBreatheCue] = useState<BreatheCue>(() => getBreatheCue(0));
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stepMs = showSeconds ? 1000 : 60000;

    function tick() {
      clearTimeout(timer);
      const date = new Date();
      setNow(date);
      timer = setTimeout(tick, stepMs - (date.getTime() % stepMs));
    }

    tick();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') tick();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [showSeconds]);

  useEffect(() => {
    if (!breatheMode) {
      return;
    }
    const update = () => {
      const next = getBreatheCue((Date.now() - breatheOriginMs) / 1000);
      setBreatheCue(prev =>
        prev.phase === next.phase && prev.secondsLeft === next.secondsLeft ? prev : next,
      );
    };
    update();
    const interval = setInterval(update, 180);
    return () => clearInterval(interval);
  }, [breatheMode, breatheOriginMs]);

  if (!showClock && !breatheMode) {
    return null;
  }

  const date = `${now.getMonth() + 1}月${now.getDate()}日`;
  const day = '日一二三四五六'[now.getDay()];
  const timeText = now.toTimeString().slice(0, showSeconds ? 8 : 5);
  const widthScale = showSeconds ? (clockStyle === 'mono' ? 0.168 : 0.185) : 0.285;
  const maxTimeSize = showSeconds ? 94 : 142;
  const fontSize = Math.min(width * widthScale, height * (showSeconds ? 0.105 : 0.13), maxTimeSize);

  return (
    <View
      pointerEvents="none"
      style={[styles.clock, { top: top + height * 0.042 }]}>
      {showClock ? (
        <>
          <Text style={styles.date} maxFontSizeMultiplier={1.3}>
            {date}  星期{day}
          </Text>
          <Text
            allowFontScaling={false}
            accessibilityLabel={`当前时间 ${timeText}`}
            style={[styles.time, getClockFontStyle(clockStyle, fontSize)]}>
            {timeText}
          </Text>
        </>
      ) : null}
      {breatheMode ? (
        <View
          style={[styles.breathePill, !showClock && styles.breathePillStandalone]}
          accessibilityLiveRegion="polite">
          <Text style={styles.breatheText} maxFontSizeMultiplier={1.3}>
            {breatheCue.label} · {breatheCue.secondsLeft} 秒
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function StudioAppLegacy() {
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [breatheOriginMs, setBreatheOriginMs] = useState(() => Date.now());

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings(prev => {
      if (patch.mode === 'breathe' && prev.mode !== 'breathe') {
        setBreatheOriginMs(Date.now());
      }
      return { ...prev, ...patch };
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  return (
    <GestureHandlerRootView style={styles.screen}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <WallpaperTabs
          settings={settings}
          onSettingsChange={updateSettings}
          onResetSettings={resetSettings}
          breatheOriginMs={breatheOriginMs}>
          <Clock
            clockStyle={settings.clockStyle}
            showSeconds={settings.showSeconds}
            showClock={settings.showClock}
            breatheMode={settings.mode === 'breathe'}
            breatheOriginMs={breatheOriginMs}
          />
        </WallpaperTabs>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#06192a' },
  clock: { position: 'absolute', alignSelf: 'center', alignItems: 'center' },
  date: {
    fontSize: 19,
    fontWeight: '500',
    color: '#ffffffeb',
    letterSpacing: 0.4,
    textShadowColor: 'rgba(0, 8, 20, 0.28)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  time: {
    color: '#fffffff0',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0, 8, 20, 0.26)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 14,
  },
  breathePill: {
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 12, 24, 0.28)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  breathePillStandalone: {
    marginTop: 28,
  },
  breatheText: {
    fontSize: 15,
    fontWeight: '500',
    color: '#fffffff0',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.6,
  },
});
