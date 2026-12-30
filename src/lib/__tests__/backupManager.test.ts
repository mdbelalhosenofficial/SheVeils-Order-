import { describe, expect, it } from 'vitest';
import {
  getBackupReminderState,
  parseAndValidateBackupJson,
} from '../backupManager';

describe('backupManager', () => {
  it('detects overdue reminder correctly', () => {
    const now = Date.parse('2026-12-29T12:00:00.000Z');
    const overdue = getBackupReminderState(
      { lastBackupAt: '2026-12-10T12:00:00.000Z', intervalDays: 7, lastFormat: 'json' },
      now,
    );
    expect(overdue.overdue).toBe(true);
    expect(overdue.daysSinceLast).toBe(19);

    const fresh = getBackupReminderState(
      { lastBackupAt: '2026-12-27T12:00:00.000Z', intervalDays: 7, lastFormat: 'json' },
      now,
    );
    expect(fresh.overdue).toBe(false);
    expect(fresh.daysRemaining).toBe(5);
  });

  it('rejects invalid backup files safely', () => {
    expect(parseAndValidateBackupJson('').valid).toBe(false);
    expect(parseAndValidateBackupJson('{not json').valid).toBe(false);
    expect(parseAndValidateBackupJson('{"foo":"bar"}').valid).toBe(false);
  });

  it('parses valid backup json and reports exact counts', () => {
    const sample = JSON.stringify({
      exported_at: '2026-12-28T00:00:00.000Z',
      orders: [{ order_no: 101 }, { order_no: 102 }],
      products: [{ id: 'p1' }],
      sizes: [{ name: '54' }],
      saved_messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }],
      customer_notes: { 'p:01700000000': { note: 'VIP', tags: ['VIP'], updatedAt: '2026-12-28' } },
      custom_templates: [{ id: 't1', name: 'Eid', doc: { layers: [] } }],
    });
    const preview = parseAndValidateBackupJson(sample);
    expect(preview.valid).toBe(true);
    expect(preview.ordersCount).toBe(2);
    expect(preview.productsCount).toBe(1);
    expect(preview.savedMessagesCount).toBe(3);
    expect(preview.customerNotesCount).toBe(1);
    expect(preview.customTemplatesCount).toBe(1);
    expect(preview.sampleOrderNumbers).toEqual([101, 102]);
  });
});
