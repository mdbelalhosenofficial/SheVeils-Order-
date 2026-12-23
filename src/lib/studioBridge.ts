export type StudioLaunchTab =
  | 'templates'
  | 'background'
  | 'add'
  | 'layers'
  | 'position'
  | 'text'
  | 'badge'
  | 'stickers'
  | 'image'
  | 'eraser'
  | 'magnifier'
  | 'ai-clean';

export interface StudioLaunchPayload {
  initialImageUrl?: string;
  initialTitle?: string;
  initialPrice?: string;
  initialTab?: StudioLaunchTab;
  startBlank?: boolean;
  openProducts?: boolean;
  onSaveToProduct?: (file: File) => Promise<void>;
  returnTo?: string;
}

let pendingPayload: StudioLaunchPayload | null = null;

export function setStudioLaunchPayload(payload: StudioLaunchPayload | null): void {
  pendingPayload = payload;
}

export function consumeStudioLaunchPayload(): StudioLaunchPayload | null {
  const p = pendingPayload;
  pendingPayload = null;
  return p;
}
