import { describe, expect, it } from 'vitest';
import { validateFeedback } from './feedback';

describe('validateFeedback', () => {
  it('accepts valid input', () => {
    const result = validateFeedback({
      name: 'Ada',
      message: 'This foundation looks solid.',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe('Ada');
    }
  });

  it('trims whitespace before validating both limits', () => {
    for (const [name, message] of [
      ['Jo', '0123456789'],
      ['n'.repeat(80), 'x'.repeat(500)],
    ]) {
      expect(validateFeedback({ name: ` ${name} `, message: ` ${message} ` })).toEqual({
        success: true,
        data: { name, message },
      });
    }
    expect(validateFeedback({ name: 'n'.repeat(81), message: 'x'.repeat(501) })).toEqual({
      success: false,
      fieldErrors: {
        name: 'Name must be 80 characters or fewer',
        message: 'Message must be 500 characters or fewer',
      },
    });
    expect(validateFeedback({ name: '  ', message: '         ' })).toMatchObject({
      success: false,
    });
  });

  it('returns field errors for short values', () => {
    const result = validateFeedback({ name: 'A', message: 'Too short' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.fieldErrors.name).toBeTruthy();
      expect(result.fieldErrors.message).toBeTruthy();
    }
  });
});
