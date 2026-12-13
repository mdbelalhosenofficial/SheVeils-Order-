import { QueryClient } from '@tanstack/react-query';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';

const IDB_CACHE_KEY = 'sheveils_tanstack_cache_v1';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes fresh
      gcTime: 1000 * 60 * 60 * 24 * 7, // 7 days in memory + IndexedDB
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function createIDBPersister(): Persister {
  return {
    persistClient: async (client: PersistedClient) => {
      try {
        await set(IDB_CACHE_KEY, client);
      } catch {
        // Ignore storage quota issues
      }
    },
    restoreClient: async () => {
      try {
        return await get<PersistedClient>(IDB_CACHE_KEY);
      } catch {
        return undefined;
      }
    },
    removeClient: async () => {
      try {
        await del(IDB_CACHE_KEY);
      } catch {
        // Ignore
      }
    },
  };
}

export const idbPersister = createIDBPersister();

let prefetchedForScope: string | null = null;

export function getPrefetchedScope(): string | null {
  return prefetchedForScope;
}

export function setPrefetchedScope(scope: string): void {
  prefetchedForScope = scope;
}

export function resetPrefetchMarker(): void {
  prefetchedForScope = null;
}
