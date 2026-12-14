import {
  Button,
  ContentUnavailableView,
  Host,
  ProgressView,
  Text,
  VStack,
} from '@expo/ui/swift-ui';
import {
  buttonStyle,
  font,
  foregroundStyle,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type LedgerStore } from '../db/ledger-store';
import { getRuntimeLedgerStore, resetRuntimeLedgerStorePromise } from '../db/runtime';
import { OnboardingFlow } from '../features/onboarding/OnboardingFlow.ios';
import { getErrorMessage } from '../features/shared/useLedgerData';
import { LedgerTabs } from './LedgerTabs.ios';

type BootState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'onboarding'; store: LedgerStore }
  | { status: 'ready'; store: LedgerStore; initialProjectId?: string };

export function LedgerApp() {
  const [boot, setBoot] = useState<BootState>({ status: 'loading' });

  const initialize = useCallback(async () => {
    setBoot({ status: 'loading' });
    try {
      const store = await getRuntimeLedgerStore();
      const config = await store.getLedgerConfig();
      if (!config) {
        setBoot({ status: 'onboarding', store });
      } else {
        setBoot({ status: 'ready', store });
      }
    } catch (err) {
      resetRuntimeLedgerStorePromise();
      setBoot({
        status: 'error',
        message: getErrorMessage(err, '本地数据库打开或迁移失败，已保留原数据'),
      });
    }
  }, []);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  // Omit colorScheme on Host so SwiftUI natively adapts to iOS Light, Dark, and Auto appearance.
  return (
    <Host style={styles.screen}>
      {boot.status === 'loading' ? (
        <VStack alignment="center" spacing={12}>
          <ProgressView />
          <Text
            modifiers={[
              font({ textStyle: 'subheadline' }),
              foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
            ]}>
            正在打开项目账本…
          </Text>
        </VStack>
      ) : boot.status === 'error' ? (
        <ContentUnavailableView
          title="账本暂时无法打开"
          systemImage="exclamationmark.triangle"
          description={`${boot.message}。应用不会清空原有记录，请重试。`}
          actions={
            <Button
              label="重试"
              onPress={() => void initialize()}
              modifiers={[buttonStyle('borderedProminent')]}
            />
          }
        />
      ) : boot.status === 'onboarding' ? (
        <OnboardingFlow
          store={boot.store}
          onComplete={options => {
            setBoot({
              status: 'ready',
              store: boot.store,
              initialProjectId: options?.initialProjectId,
            });
          }}
        />
      ) : (
        <LedgerTabs store={boot.store} initialProjectId={boot.initialProjectId} />
      )}
    </Host>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
