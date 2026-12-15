import { useEffect, useState } from 'react';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeApp } from './native';

export type HapticKind = 'light' | 'medium' | 'success' | 'warning';

const HAPTIC_STORAGE_KEY = 'sheveils_haptic_enabled_v1';
const HAPTIC_CHANGE_EVENT = 'sheveils:haptic-setting-changed';
const SOUND_STORAGE_KEY = 'sheveils_sound_enabled_v1';
const SOUND_CHANGE_EVENT = 'sheveils:sound-setting-changed';

declare global {
  interface Window {
    AndroidHaptics?: {
      trigger?: (kind: string) => void;
    };
    webkitAudioContext?: typeof AudioContext;
  }
}

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockerBound = false;
let lastSoundAtMs = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function bindAudioUnlocker(): void {
  if (audioUnlockerBound || typeof window === 'undefined') return;
  audioUnlockerBound = true;
  const unlock = () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    window.setTimeout(() => {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    }, 0);
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

bindAudioUnlocker();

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

export function isSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent<boolean>(SOUND_CHANGE_EVENT, { detail: enabled }));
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

export function useSoundSetting(): {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => boolean;
} {
  const [soundEnabled, setEnabledState] = useState<boolean>(() => isSoundEnabled());

  useEffect(() => {
    const onChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setEnabledState(custom.detail);
      } else {
        setEnabledState(isSoundEnabled());
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === SOUND_STORAGE_KEY) {
        setEnabledState(isSoundEnabled());
      }
    };
    window.addEventListener(SOUND_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SOUND_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = (next: boolean) => {
    setSoundEnabled(next);
    setEnabledState(next);
    if (next) {
      playUiSound('success');
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    update(next);
    return next;
  };

  return { soundEnabled, setSoundEnabled: update, toggleSound };
}

function scheduleTone(
  ctx: AudioContext,
  startAt: number,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startAt + durationSec);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(gainPeak, startAt + Math.min(0.004, durationSec * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // ignore cleanup errors
    }
  };
  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.005);
}

/**
 * Plays subtle, crisp Web Audio UI sounds asynchronously so tap handlers never stall.
 */
export function playUiSound(kind: HapticKind = 'light'): void {
  if (!isSoundEnabled()) return;

  const nowMs = Date.now();
  if (nowMs - lastSoundAtMs < 40) return;
  lastSoundAtMs = nowMs;

  window.setTimeout(() => {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const t0 = ctx.currentTime + 0.002;

      if (kind === 'light') {
        scheduleTone(ctx, t0, 1280, 760, 0.022, 0.032, 'sine');
      } else if (kind === 'medium') {
        scheduleTone(ctx, t0, 680, 420, 0.032, 0.044, 'triangle');
      } else if (kind === 'success') {
        scheduleTone(ctx, t0, 880, 932, 0.045, 0.036, 'sine');
        scheduleTone(ctx, t0 + 0.042, 1175, 1318, 0.075, 0.042, 'sine');
      } else {
        scheduleTone(ctx, t0, 440, 320, 0.042, 0.04, 'triangle');
        scheduleTone(ctx, t0 + 0.055, 350, 260, 0.048, 0.036, 'triangle');
      }
    } catch {
      // Ignore audio context restrictions
    }
  }, 0);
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
 * Triggers crisp haptic + tactile audio feedback across Android APK & web browsers
 * without blocking synchronous React tap/navigation handlers.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  playUiSound(kind);
  if (!isHapticEnabled()) return;

  window.setTimeout(() => {
    try {
      if (typeof window !== 'undefined' && typeof window.AndroidHaptics?.trigger === 'function') {
        window.AndroidHaptics.trigger(kind);
        return;
      }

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

      vibrateWebFallback(kind);
    } catch {
      // Never fail caller when haptics are unavailable
    }
  }, 0);
}
