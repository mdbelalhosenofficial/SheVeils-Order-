import { describe, expect, it } from 'vitest';
import {
  formatErrorLogsReport,
  sanitizeErrorText,
  type ErrorLogEntry,
} from '../errorMonitor';

describe('errorMonitor sanitization and reporting', () => {
  it('scrubs Bearer tokens, JWTs, emails, BD phones, and sensitive query parameters', () => {
    const raw =
      'Failed POST https://example.com/rpc?token=secret123&apikey=abc987 Authorization: Bearer mySecretToken.123 jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature email=owner@example.com phone=+8801712345678';
    const clean = sanitizeErrorText(raw);

    expect(clean).not.toContain('secret123');
    expect(clean).not.toContain('abc987');
    expect(clean).not.toContain('mySecretToken');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(clean).not.toContain('owner@example.com');
    expect(clean).not.toContain('01712345678');

    expect(clean).toContain('Bearer [redacted]');
    expect(clean).toContain('[jwt-redacted]');
    expect(clean).toContain('[email-redacted]');
    expect(clean).toContain('[phone-redacted]');
    expect(clean).toContain('token=[redacted]');
    expect(clean).toContain('apikey=[redacted]');
  });

  it('formats empty and populated error logs report cleanly', () => {
    expect(formatErrorLogsReport([])).toContain('No errors recorded');

    const logs: ErrorLogEntry[] = [
      {
        id: 'e1',
        source: 'boundary',
        message: 'Cannot read property foo',
        stack: 'Error: foo\n  at Comp (app.tsx:10)\n  at Root (main.tsx:5)',
        route: '/orders',
        timestamp: '2026-12-26T10:00:00.000Z',
        count: 3,
        appVersion: '2.5.0',
        userAgent: 'Android',
        online: false,
      },
    ];

    const report = formatErrorLogsReport(logs);
    expect(report).toContain('SheVeils Error Report (1 entries)');
    expect(report).toContain('(boundary x3)');
    expect(report).toContain('v2.5.0 /orders offline');
    expect(report).toContain('Message: Cannot read property foo');
    expect(report).toContain('Stack: Error: foo');
  });
});
