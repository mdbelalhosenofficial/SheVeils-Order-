import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeApp } from './native';

export type HapticKind = 'light' | 'medium' | 'success' | 'warning';

/**
 * Triggers subtle native haptic feedback on Capacitor Android APK
 * with a safe navigator.vibrate fallback on supported mobile browsers.
 * Never throws or blocks UI interactions.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  try {
    if (isNativeApp()) {
      if (kind === 'light') {
        void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      } else if (kind === 'medium') {
        void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
      } else if (kind === 'success') {
        void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
      } else if (kind === 'warning') {
        void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
      }
      return;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'light') navigator.vibrate(10);
      else if (kind === 'medium') navigator.vibrate(16);
      else if (kind === 'success') navigator.vibrate([10, 28, 14]);
      else if (kind === 'warning') navigator.vibrate([18, 32, 18]);
    }
  } catch {
    // Never fail caller when haptics are unavailable
  }
}
