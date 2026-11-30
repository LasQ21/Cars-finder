import { describe, expect, it } from 'vitest';
import { app } from './index';
import { allowedUserIds } from './env';

describe('worker skeleton', () => {
  it('serves /api/health', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
  it('parses ALLOWED_USER_IDS', () => {
    expect([...allowedUserIds({ ALLOWED_USER_IDS: ' 1, 2,x,,3' })]).toEqual([1, 2, 3]);
  });
});
