import type { StudioDocument } from '@/lib/studioTemplates';

export const CUSTOM_TEMPLATES_STORAGE_KEY = 'sheveils_custom_studio_templates_v1';

export interface CustomStudioTemplate {
  id: string;
  name: string;
  createdAt: string;
  authorName: string;
  doc: StudioDocument;
}

export function loadCustomStudioTemplates(): CustomStudioTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomStudioTemplate =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as CustomStudioTemplate).id === 'string' &&
        typeof (item as CustomStudioTemplate).name === 'string' &&
        Boolean((item as CustomStudioTemplate).doc),
    );
  } catch {
    return [];
  }
}

function persistTemplates(list: CustomStudioTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

export function saveCustomStudioTemplate(params: {
  name: string;
  authorName: string;
  doc: StudioDocument;
}): CustomStudioTemplate {
  const cleanName = params.name.trim().slice(0, 48) || 'Custom Template';
  const entry: CustomStudioTemplate = {
    id: `ctpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    authorName: params.authorName.trim() || 'Team',
    createdAt: new Date().toISOString(),
    doc: JSON.parse(JSON.stringify(params.doc)) as StudioDocument,
  };
  const existing = loadCustomStudioTemplates();
  persistTemplates([entry, ...existing]);
  return entry;
}

export function deleteCustomStudioTemplate(id: string): CustomStudioTemplate[] {
  const next = loadCustomStudioTemplates().filter((t) => t.id !== id);
  persistTemplates(next);
  return next;
}

export function encodeTemplateSharePayload(template: CustomStudioTemplate): string {
  return JSON.stringify(
    {
      sheveils_template_v1: true,
      name: template.name,
      authorName: template.authorName,
      createdAt: template.createdAt,
      doc: template.doc,
    },
    null,
    2,
  );
}

export function importCustomTemplateFromJson(rawJson: string): {
  ok: boolean;
  template?: CustomStudioTemplate;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson.trim()) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !parsed.doc || typeof parsed.doc !== 'object') {
      return { ok: false, error: 'Invalid template JSON structure' };
    }
    const doc = parsed.doc as StudioDocument;
    if (!Array.isArray(doc.layers)) {
      return { ok: false, error: 'Template is missing layers' };
    }
    const saved = saveCustomStudioTemplate({
      name: typeof parsed.name === 'string' ? parsed.name : 'Shared Template',
      authorName: typeof parsed.authorName === 'string' ? parsed.authorName : 'Team Member',
      doc,
    });
    return { ok: true, template: saved };
  } catch {
    return { ok: false, error: 'Could not parse JSON template code' };
  }
}

export function importMultipleTemplates(rawList: unknown[]): number {
  let count = 0;
  for (const item of rawList || []) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<CustomStudioTemplate>;
    if (rec.doc && typeof rec.doc === 'object' && Array.isArray(rec.doc.layers)) {
      saveCustomStudioTemplate({
        name: typeof rec.name === 'string' ? rec.name : 'Imported Template',
        authorName: typeof rec.authorName === 'string' ? rec.authorName : 'Backup',
        doc: rec.doc,
      });
      count += 1;
    }
  }
  return count;
}
