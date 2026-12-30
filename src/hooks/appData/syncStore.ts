import { useSyncExternalStore } from 'react';
import {
  getPendingActions,
  getPendingAppActions,
  getPendingOrders,
  type PendingAppAction,
  type PendingOrderAction,
} from '@/lib/offlineQueue';
import type { PendingOrderPayload } from '@/types';

export type SyncStateKind = 'synced' | 'syncing' | 'offline' | 'error';

export interface SyncStoreSnapshot {
  online: boolean;
  realtimeConnected: boolean;
  syncing: boolean;
  pendingOrders: PendingOrderPayload[];
  pendingActions: PendingOrderAction[];
  pendingAppActions: PendingAppAction[];
  pendingOrdersCount: number;
  pendingActionsCount: number;
  pendingAppActionsCount: number;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

let syncSnapshot: SyncStoreSnapshot = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  realtimeConnected: false,
  syncing: false,
  pendingOrders: [],
  pendingActions: [],
  pendingAppActions: [],
  pendingOrdersCount: 0,
  pendingActionsCount: 0,
  pendingAppActionsCount: 0,
  pendingCount: 0,
  failedCount: 0,
  lastSyncedAt: null,
  lastError: null,
};

const syncListeners = new Set<() => void>();

export function updateSyncSnapshot(patch: Partial<SyncStoreSnapshot>): void {
  syncSnapshot = { ...syncSnapshot, ...patch };
  syncListeners.forEach((fn) => fn());
}

export function getSyncSnapshot(): SyncStoreSnapshot {
  return syncSnapshot;
}

export function useSyncStore(): SyncStoreSnapshot {
  return useSyncExternalStore(
    (cb) => {
      syncListeners.add(cb);
      return () => {
        syncListeners.delete(cb);
      };
    },
    () => syncSnapshot,
  );
}

export function getSyncStateKind(s: SyncStoreSnapshot): SyncStateKind {
  if (!s.online) return 'offline';
  if (s.lastError || s.failedCount > 0) return 'error';
  if (s.syncing || s.pendingCount > 0) return 'syncing';
  return 'synced';
}

export async function refreshPendingQueueStats(): Promise<PendingOrderPayload[]> {
  const [queue, actions, appActions] = await Promise.all([
    getPendingOrders(),
    getPendingActions(),
    getPendingAppActions(),
  ]);
  updateSyncSnapshot({
    pendingOrders: queue,
    pendingActions: actions,
    pendingAppActions: appActions,
    pendingOrdersCount: queue.length,
    pendingActionsCount: actions.length,
    pendingAppActionsCount: appActions.length,
    pendingCount: queue.length + actions.length + appActions.length,
    failedCount:
      queue.filter((q) => q._failed).length +
      actions.filter((a) => a._failed).length +
      appActions.filter((a) => a._failed).length,
  });
  return queue;
}
