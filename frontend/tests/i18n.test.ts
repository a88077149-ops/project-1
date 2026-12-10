import { describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../src/i18n/translations';

describe('Multilingual i18n dictionary', () => {
  it('contains matching keys across English, Telugu, and Hindi', () => {
    const enKeys = Object.keys(TRANSLATIONS.en);
    for (const lang of ['te', 'hi'] as const) {
      for (const k of enKeys) {
        expect(TRANSLATIONS[lang][k]).toBeTruthy();
      }
    }
  });
});
