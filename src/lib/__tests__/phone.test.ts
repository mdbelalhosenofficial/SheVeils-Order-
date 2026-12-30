import { describe, expect, it } from 'vitest';
import {
  checkAddressQuality,
  formatBdPhoneInput,
  getFirstPhone,
  getTelHref,
  getWhatsAppPhone,
  isValidBdPhone,
  normalizeBdPhone,
} from '../phone';

describe('BD phone utilities', () => {
  it('extracts primary phone from multi-number strings', () => {
    expect(getFirstPhone('01712345678, 01812345678')).toBe('01712345678');
    expect(getFirstPhone('home / 01911223344')).toBe('01911223344');
  });

  it('normalizes +880, 880, and 10-digit BD numbers', () => {
    expect(normalizeBdPhone('+880 1712-345678')).toBe('01712345678');
    expect(normalizeBdPhone('8801812345678')).toBe('01812345678');
    expect(normalizeBdPhone('1912345678')).toBe('01912345678');
    expect(normalizeBdPhone('01612345678')).toBe('01612345678');
  });

  it('validates BD mobile operator prefixes (013–019)', () => {
    expect(isValidBdPhone('01712345678')).toBe(true);
    expect(isValidBdPhone('+8801312345678')).toBe(true);
    expect(isValidBdPhone('01112345678')).toBe(false);
    expect(isValidBdPhone('01712345')).toBe(false);
  });

  it('formats input and builds tel / WhatsApp links', () => {
    expect(formatBdPhoneInput('+8801712345678')).toBe('01712345678');
    expect(getTelHref('+8801712345678')).toBe('tel:01712345678');
    expect(getWhatsAppPhone('01712345678')).toBe('8801712345678');
  });

  it('flags short or incomplete addresses', () => {
    expect(checkAddressQuality('abc').valid).toBe(false);
    expect(checkAddressQuality('Mirpur Dhaka')).toEqual({ valid: true, warning: true });
    expect(checkAddressQuality('House 12, Road 4, Mirpur 10, Dhaka')).toEqual({
      valid: true,
      warning: false,
    });
  });
});
