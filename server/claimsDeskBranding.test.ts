import { describe, expect, it } from 'vitest';

describe('Claims Desk project branding', () => {
  it('uses the explicitly approved project title', () => {
    expect(process.env.VITE_APP_TITLE).toBe('Claims Desk');
  });
});
