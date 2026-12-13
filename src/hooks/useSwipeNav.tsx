import React, { createContext, useContext, useEffect, useRef } from 'react';

export interface HorizontalSwipeHandler {
  canHandle: (dir: 1 | -1) => boolean;
  onCommit: (dir: 1 | -1) => void;
}

interface SwipeNavContextValue {
  registerHandler: (handler: HorizontalSwipeHandler | null) => void;
  handlerRef: React.MutableRefObject<HorizontalSwipeHandler | null>;
}

const SwipeNavContext = createContext<SwipeNavContextValue | null>(null);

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
  const latestRef = useRef<HorizontalSwipeHandler | null>(handler);
  latestRef.current = handler;

  useEffect(() => {
    if (!ctx) return;
    const proxy: HorizontalSwipeHandler = {
      canHandle: (dir) => Boolean(latestRef.current?.canHandle(dir)),
      onCommit: (dir) => latestRef.current?.onCommit(dir),
    };
    ctx.registerHandler(proxy);
    return () => {
      ctx.registerHandler(null);
    };
  }, [ctx]);
}
