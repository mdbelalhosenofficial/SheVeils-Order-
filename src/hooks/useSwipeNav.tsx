import React, { createContext, useContext, useEffect, useRef } from 'react';

export interface HorizontalSwipeHandler {
  canHandle: (dir: 1 | -1) => boolean;
  onDragMove?: (dx: number, width: number) => void;
  onDragEnd?: (committed: boolean, dir: 1 | -1, width: number) => Promise<void> | void;
  onCommit: (dir: 1 | -1) => void;
}

interface SwipeNavContextValue {
  registerHandler: (handler: HorizontalSwipeHandler | null) => void;
  handlerRef: React.MutableRefObject<HorizontalSwipeHandler | null>;
}

const SwipeNavContext = createContext<SwipeNavContextValue | null>(null);
export const SwipePreviewContext = createContext<boolean>(false);

export function useIsSwipePreview(): boolean {
  return useContext(SwipePreviewContext);
}

export const SwipeNavProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const handlerRef = useRef<HorizontalSwipeHandler | null>(null);
  const registerHandler = useRef((handler: HorizontalSwipeHandler | null) => {
    handlerRef.current = handler;
  }).current;

  return (
    <SwipeNavContext.Provider value={{ registerHandler, handlerRef }}>
      {children}
    </SwipeNavContext.Provider>
  );
};

export function useSwipeNavContext() {
  return useContext(SwipeNavContext);
}

export function useHorizontalSwipeHandler(handler: HorizontalSwipeHandler | null) {
  const ctx = useContext(SwipeNavContext);
  const isPreview = useIsSwipePreview();
  const latestRef = useRef<HorizontalSwipeHandler | null>(handler);
  latestRef.current = handler;

  useEffect(() => {
    if (!ctx || isPreview) return;
    const proxy: HorizontalSwipeHandler = {
      canHandle: (dir) => Boolean(latestRef.current?.canHandle(dir)),
      onDragMove: (dx, width) => latestRef.current?.onDragMove?.(dx, width),
      onDragEnd: (committed, dir, width) => latestRef.current?.onDragEnd?.(committed, dir, width),
      onCommit: (dir) => latestRef.current?.onCommit(dir),
    };
    ctx.registerHandler(proxy);
    return () => {
      ctx.registerHandler(null);
    };
  }, [ctx, isPreview]);
}
