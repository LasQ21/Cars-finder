import { GrammyError, HttpError } from 'grammy';
import { describe, expect, it, vi } from 'vitest';
import { sendAlert, sendDeal, type DealRecipient, type SendApi } from './send';
import { makeDeal } from './__fixtures__/deal';

function tgError(code: number, description: string, retryAfter?: number, method = 'sendPhoto') {
  return new GrammyError(
    `Call to '${method}' failed!`,
    {
      ok: false,
      error_code: code,
      description,
      ...(retryAfter !== undefined ? { parameters: { retry_after: retryAfter } } : {}),
    },
    method,
    {},
  );
}

function mockApi(photo: Array<unknown>, message: Array<unknown> = []) {
  const reply = (queue: Array<unknown>) =>
    vi.fn(async (..._args: unknown[]) => {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return (next ?? { message_id: 1 }) as { message_id: number };
    });
  const api = { sendPhoto: reply(photo), sendMessage: reply(message) };
  return api as typeof api & SendApi;
}

const user: DealRecipient = { id: 111, lang: 'ru', quietHours: { from: 23, to: 7 } };
const DAY = new Date('2025-07-15T09:00:00Z'); // 12:00 Kyiv
const NIGHT = new Date('2025-07-15T20:30:00Z'); // 23:30 Kyiv

describe('sendDeal', () => {
  it('sends a photo with HTML caption and keyboard, with sound during the day', async () => {
    const api = mockApi([{ message_id: 42 }]);
    const res = await sendDeal(api, user, makeDeal(), DAY);
    expect(res).toEqual({ status: 'sent', messageId: 42, silent: false });
    expect(api.sendPhoto).toHaveBeenCalledTimes(1);
    const [chatId, photo, other] = api.sendPhoto.mock.calls[0] as unknown as [
      number,
      string,
      Record<string, unknown>,
    ];
    expect(chatId).toBe(111);
    expect(photo).toMatch(/^https:\/\/cdn\.riastatic\.com\//);
    expect(other).toMatchObject({ parse_mode: 'HTML', disable_notification: false });
    expect(String(other.caption)).toContain('<b>Hyundai Accent 2008</b>');
    expect(other.reply_markup).toBeDefined();
  });

  it('is silent during quiet hours (Europe/Kyiv), never delayed', async () => {
    const api = mockApi([{ message_id: 7 }]);
    const res = await sendDeal(api, user, makeDeal(), NIGHT);
    expect(res).toEqual({ status: 'sent', messageId: 7, silent: true });
    expect(api.sendPhoto.mock.calls[0]?.[2]).toMatchObject({ disable_notification: true });
  });

  it('sends a text message when there is no photo', async () => {
    const api = mockApi([], [{ message_id: 9 }]);
    const res = await sendDeal(api, user, makeDeal({ listing: { photos: [] } }), DAY);
    expect(res.status).toBe('sent');
    expect(api.sendPhoto).not.toHaveBeenCalled();
    expect(api.sendMessage.mock.calls[0]?.[2]).toMatchObject({ parse_mode: 'HTML' });
  });

  it('on 429 waits retry_after and retries once', async () => {
    const api = mockApi([tgError(429, 'Too Many Requests: retry after 3', 3), { message_id: 5 }]);
    const sleep = vi.fn(async () => {});
    const res = await sendDeal(api, user, makeDeal(), DAY, { sleep });
    expect(sleep).toHaveBeenCalledWith(3000);
    expect(api.sendPhoto).toHaveBeenCalledTimes(2);
    expect(res).toEqual({ status: 'sent', messageId: 5, silent: false });
  });

  it('gives up after the second 429', async () => {
    const api = mockApi([
      tgError(429, 'Too Many Requests', 1),
      tgError(429, 'Too Many Requests', 4),
    ]);
    const sleep = vi.fn(async () => {});
    const res = await sendDeal(api, user, makeDeal(), DAY, { sleep });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(api.sendPhoto).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ status: 'failed', errorCode: 429, retryAfterSec: 4 });
  });

  it('does not wait for an excessive retry_after', async () => {
    const api = mockApi([tgError(429, 'Too Many Requests', 3600)]);
    const sleep = vi.fn(async () => {});
    const res = await sendDeal(api, user, makeDeal(), DAY, { sleep, maxRetryAfterSec: 20 });
    expect(sleep).not.toHaveBeenCalled();
    expect(res).toMatchObject({ status: 'failed', errorCode: 429, retryAfterSec: 3600 });
  });

  it('on 403 reports blocked (caller marks user inactive)', async () => {
    const api = mockApi([tgError(403, 'Forbidden: bot was blocked by the user')]);
    expect(await sendDeal(api, user, makeDeal(), DAY)).toEqual({ status: 'blocked' });
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('falls back to text when Telegram cannot fetch the photo', async () => {
    const api = mockApi(
      [tgError(400, 'Bad Request: wrong file identifier/HTTP URL specified')],
      [{ message_id: 77 }],
    );
    const res = await sendDeal(api, user, makeDeal(), DAY);
    expect(res).toEqual({ status: 'sent', messageId: 77, silent: false });
    expect(api.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('reports network errors as failed without throwing', async () => {
    const api = mockApi([
      new HttpError("Network request for 'sendPhoto' failed!", new Error('boom')),
    ]);
    const res = await sendDeal(api, user, makeDeal(), DAY);
    expect(res).toMatchObject({ status: 'failed' });
    expect(res.status === 'failed' && res.error).toContain('Network request');
  });
});

describe('sendAlert', () => {
  it('sends plain text to the developer', async () => {
    const api = mockApi([], [{ message_id: 3 }]);
    const res = await sendAlert(api, ' 555 ', 'collector is silent');
    expect(res.status).toBe('sent');
    expect(api.sendMessage).toHaveBeenCalledWith(555, 'collector is silent');
  });

  it('fails softly when DEV_USER_ID is missing', async () => {
    const api = mockApi([]);
    expect(await sendAlert(api, '', 'x')).toMatchObject({ status: 'failed' });
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('retries once on 429', async () => {
    const api = mockApi(
      [],
      [tgError(429, 'Too Many Requests', 2, 'sendMessage'), { message_id: 4 }],
    );
    const sleep = vi.fn(async () => {});
    expect(await sendAlert(api, 1, 'x', { sleep })).toMatchObject({ status: 'sent', messageId: 4 });
    expect(sleep).toHaveBeenCalledWith(2000);
  });
});
