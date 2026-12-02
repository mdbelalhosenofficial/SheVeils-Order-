import { useEffect, useState } from 'react';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeApp } from './native';

export type HapticKind = 'light' | 'medium' | 'success' | 'warning';

const HAPTIC_STORAGE_KEY = 'sheveils_haptic_enabled_v1';
const HAPTIC_CHANGE_EVENT = 'sheveils:haptic-setting-changed';

declare global {
  interface Window {
    AndroidHaptics?: {
      trigger?: (kind: string) => void;
    };
  }
}

export function isHapticEnabled(): boolean {
  try {
    const raw = localStorage.getItem(HAPTIC_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setHapticEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HAPTIC_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent<boolean>(HAPTIC_CHANGE_EVENT, { detail: enabled }));
  } catch {
    // Ignore storage restriction
  }
}

export function useHapticSetting(): {
  hapticEnabled: boolean;
  setHapticEnabled: (enabled: boolean) => void;
  toggleHaptic: () => boolean;
} {
  const [hapticEnabled, setEnabledState] = useState<boolean>(() => isHapticEnabled());

  useEffect(() => {
    const onChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setEnabledState(custom.detail);
      } else {
        setEnabledState(isHapticEnabled());
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === HAPTIC_STORAGE_KEY) {
        setEnabledState(isHapticEnabled());
      }
    };
    window.addEventListener(HAPTIC_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(HAPTIC_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = (next: boolean) => {
    setHapticEnabled(next);
    setEnabledState(next);
    if (next) {
      triggerHaptic('medium');
    }
  };

  const toggleHaptic = () => {
    const next = !hapticEnabled;
    update(next);
    return next;
  };

  return { hapticEnabled, setHapticEnabled: update, toggleHaptic };
}

function vibrateWebFallback(kind: HapticKind): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'light') navigator.vibrate(18);
      else if (kind === 'medium') navigator.vibrate(28);
      else if (kind === 'success') navigator.vibrate([20, 35, 28]);
      else if (kind === 'warning') navigator.vibrate([38, 45, 38]);
    }
  } catch {
    // Ignore unsupported web vibrate calls
  }
}

/**
 * Triggers crisp haptic feedback across Capacitor Android APK (native Vibrator + @capacitor/haptics)
 * and supported mobile web browsers, respecting the user's on/off toggle.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (!isHapticEnabled()) return;

  try {
    // 1. Direct native Android Vibrator bridge (works reliably across Android 8-15 regardless of touch-feedback setting)
    if (typeof window !== 'undefined' && typeof window.AndroidHaptics?.trigger === 'function') {
      window.AndroidHaptics.trigger(kind);
      return;
    }

    // 2. Capacitor Haptics plugin on native iOS/Android with vibrate fallback
    if (isNativeApp()) {
      const durationMs = kind === 'light' ? 18 : kind === 'medium' ? 28 : kind === 'success' ? 36 : 55;
      const pluginPromise =
        kind === 'light'
          ? Haptics.impact({ style: ImpactStyle.Light })
          : kind === 'medium'
            ? Haptics.impact({ style: ImpactStyle.Medium })
            : kind === 'success'
              ? Haptics.notification({ type: NotificationType.Success })
              : Haptics.notification({ type: NotificationType.Warning });

      void pluginPromise.catch(() => {
        void Haptics.vibrate({ duration: durationMs }).catch(() => {
          vibrateWebFallback(kind);
        });
      });
      return;
    }

    // 3. Mobile web / PWA Vibration API
    vibrateWebFallback(kind);
  } catch {
    // Never fail caller when haptics are unavailable
  }
}
