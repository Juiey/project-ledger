import {
  BottomSheet,
  Button,
  Form,
  Group,
  LabeledContent,
  NavigationStack,
  Picker,
  Section,
  Slider,
  Stepper,
  Text,
  Toggle,
  Toolbar,
  ToolbarItem,
  VStack,
} from '@expo/ui/swift-ui';
import {
  foregroundStyle,
  navigationBarTitleDisplayMode,
  navigationTitle,
  pickerStyle,
  presentationBackgroundInteraction,
  presentationDetents,
  presentationDragIndicator,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { type ReactNode } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { hasLiquidGlass } from './Glass';
import {
  CLOCK_STYLES,
  type ClockStyle,
  type GlassTintMode,
  MODES,
  type PhysicsMode,
  type StudioSettings,
  TINT_OPTIONS,
} from './StudioConfig';

type StudioSheetProps = {
  isPresented: boolean;
  onIsPresentedChange: (isPresented: boolean) => void;
  anchor: ReactNode;
  settings: StudioSettings;
  onSettingsChange: (patch: Partial<StudioSettings>) => void;
  onScatter: () => void;
  onReset: () => void;
};

function fusionLabel(level: number): string {
  if (level <= 0.055) return '轻';
  if (level >= 0.13) return '强';
  return '适中';
}

export function StudioSheet({
  isPresented,
  onIsPresentedChange,
  anchor,
  settings,
  onSettingsChange,
  onScatter,
  onReset,
}: StudioSheetProps) {
  const reducedMotion = useReducedMotion();

  const isFreePhysics = settings.mode === 'gravity' || settings.mode === 'float';

  return (
    <BottomSheet
      isPresented={isPresented}
      onIsPresentedChange={onIsPresentedChange}
      anchor={anchor}>
      <Group
        modifiers={[
          presentationDetents(['medium', 'large']),
          presentationDragIndicator('visible'),
          presentationBackgroundInteraction({ type: 'enabledUpThrough', detent: 'medium' }),
        ]}>
        <NavigationStack>
          <Toolbar
            modifiers={[
              navigationTitle('玻璃工坊'),
              navigationBarTitleDisplayMode('inline'),
            ]}>
            <Form>
              <Section
                title="物理与互动"
                footer={
                  <Text>半屏展开时可以直接在上方拖动或倾斜体验实时效果。</Text>
                }>
                <Picker
                  label="互动模式"
                  selection={settings.mode}
                  onSelectionChange={value => onSettingsChange({ mode: value as PhysicsMode })}
                  modifiers={[pickerStyle('segmented')]}>
                  {MODES.map(mode => (
                    <Text key={mode.id} modifiers={[tag(mode.id)]}>
                      {mode.title}
                    </Text>
                  ))}
                </Picker>
                <Stepper
                  label={`玻璃球数量：${settings.dropCount} 颗`}
                  value={settings.dropCount}
                  min={2}
                  max={6}
                  step={1}
                  onValueChange={dropCount => onSettingsChange({ dropCount })}
                />
                <Button
                  label={isFreePhysics ? '震散玻璃球' : '轻弹水波'}
                  systemImage="sparkles"
                  onPress={onScatter}
                />
              </Section>

              <Section
                title="玻璃材质"
                footer={
                  hasLiquidGlass ? undefined : (
                    <Text>当前系统未启用 Liquid Glass，玻璃球使用毛玻璃替代效果。</Text>
                  )
                }>
                <Toggle
                  label="通透材质"
                  systemImage={settings.clear ? 'drop' : 'drop.fill'}
                  isOn={settings.clear}
                  onIsOnChange={clear => onSettingsChange({ clear })}
                />
                <Picker
                  label="玻璃色调"
                  selection={settings.tint}
                  onSelectionChange={value => onSettingsChange({ tint: value as GlassTintMode })}
                  modifiers={[pickerStyle('menu')]}>
                  {TINT_OPTIONS.map(option => (
                    <Text key={option.id} modifiers={[tag(option.id)]}>
                      {option.title}
                    </Text>
                  ))}
                </Picker>
                {hasLiquidGlass ? (
                  <VStack spacing={6}>
                    <LabeledContent label="融合张力">
                      <Text
                        modifiers={[
                          foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                        ]}>
                        {fusionLabel(settings.fusionLevel)}
                      </Text>
                    </LabeledContent>
                    <Slider
                      value={settings.fusionLevel}
                      min={0.03}
                      max={0.18}
                      step={0.01}
                      onValueChange={fusionLevel => onSettingsChange({ fusionLevel })}
                    />
                  </VStack>
                ) : null}
              </Section>

              <Section title="锁屏时钟">
                <Toggle
                  label="显示时钟"
                  isOn={settings.showClock}
                  onIsOnChange={showClock => onSettingsChange({ showClock })}
                />
                {settings.showClock ? (
                  <>
                    <Picker
                      label="字体风格"
                      selection={settings.clockStyle}
                      onSelectionChange={value =>
                        onSettingsChange({ clockStyle: value as ClockStyle })
                      }
                      modifiers={[pickerStyle('segmented')]}>
                      {CLOCK_STYLES.map(style => (
                        <Text key={style.id} modifiers={[tag(style.id)]}>
                          {style.title}
                        </Text>
                      ))}
                    </Picker>
                    <Toggle
                      label="显示秒数"
                      isOn={settings.showSeconds}
                      onIsOnChange={showSeconds => onSettingsChange({ showSeconds })}
                    />
                  </>
                ) : null}
              </Section>

              <Section
                title="手感与动态"
                footer={
                  reducedMotion ? (
                    <Text>系统已开启“减弱动态效果”，已自动收敛晃动与微视差幅度。</Text>
                  ) : undefined
                }>
                <Toggle
                  label="触感反馈"
                  isOn={settings.haptics}
                  onIsOnChange={haptics => onSettingsChange({ haptics })}
                />
                <Toggle
                  label="壁纸微视差"
                  isOn={settings.parallax}
                  onIsOnChange={parallax => onSettingsChange({ parallax })}
                />
                <Button
                  label="恢复默认设置"
                  systemImage="arrow.counterclockwise"
                  onPress={onReset}
                />
              </Section>
            </Form>
            <Toolbar.Content>
              <ToolbarItem placement="topBarTrailing">
                {hasLiquidGlass ? (
                  <Button role="close" onPress={() => onIsPresentedChange(false)} />
                ) : (
                  <Button label="完成" onPress={() => onIsPresentedChange(false)} />
                )}
              </ToolbarItem>
            </Toolbar.Content>
          </Toolbar>
        </NavigationStack>
      </Group>
    </BottomSheet>
  );
}
