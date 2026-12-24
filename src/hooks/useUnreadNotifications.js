import { useCallback, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { refreshUnreadNotifications, clearUnreadNotifications, useUnreadCounts } from '../services/inboxService';
import { useAgencyMode } from '../services/agencyMode';

/**
 * Unread count for the bell on Home. Refreshed when the screen comes into
 * view (e.g. back from the notifications list), when the app returns from
 * the background, and when a push arrives while the app is open.
 * 0 while `enabled` is false (signed out). Only the side you're on (agency
 * or personal); the other side's count shows as a dot on the Profile tab.
 */
export default function useUnreadNotifications(enabled) {
  const { count } = useUnreadCounts();
  const agencyMode = useAgencyMode();

  const refresh = useCallback(() => {
    if (!enabled) {
      clearUnreadNotifications();
      return;
    }
    refreshUnreadNotifications();
  }, [enabled]);

  // Switched sides: the bell and the dot swap.
  useEffect(() => { refresh(); }, [refresh, agencyMode]);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  useEffect(() => {
    if (!enabled) return undefined;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    // A push while the app is open: it's in the bell too (saved just before).
    const received = Platform.OS === 'web'
      ? null
      : Notifications.addNotificationReceivedListener((n) => {
        if (n?.request?.content?.data?.type !== 'reminder') refresh();
      });
    return () => {
      appState.remove();
      received?.remove();
    };
  }, [enabled, refresh]);

  return count;
}
