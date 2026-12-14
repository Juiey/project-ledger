import { StyleSheet, Text, useColorScheme, View } from 'react-native';

export function LedgerApp() {
  const dark = useColorScheme() === 'dark';
  return (
    <View style={[styles.container, { backgroundColor: dark ? '#000000' : '#F2F2F7' }]}>
      <Text style={[styles.title, { color: dark ? '#FFFFFF' : '#000000' }]}>项目账本</Text>
      <Text style={[styles.body, { color: dark ? '#EBEBF599' : '#3C3C4399' }]}>
        请在 iPhone 上使用 Expo Go 打开以体验完整 SwiftUI 原生界面。
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
  },
  body: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
});
