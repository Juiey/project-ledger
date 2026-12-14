import { StatusBar } from 'expo-status-bar';
import { Platform, PlatformColor, StyleSheet, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LedgerApp } from './src/ui/LedgerApp';

export default function App() {
  const colorScheme = useColorScheme();
  const rootBackground =
    Platform.OS === 'ios'
      ? PlatformColor('systemGroupedBackground')
      : colorScheme === 'dark'
        ? '#000000'
        : '#F2F2F7';

  return (
    <GestureHandlerRootView style={[styles.screen, { backgroundColor: rootBackground }]}>
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <LedgerApp />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
