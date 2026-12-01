import { describe, expect, it } from 'vitest';
import { createBot, guessLang, isAllowed, type BotEnv } from './bot';
import { buildDealKeyboard } from './format';
import { makeDeal, makeRepo, makeUser } from './__fixtures__/deal';
import { BOT_INFO, callbackUpdate, recordApi, textUpdate } from './__fixtures__/telegram';

const ALLOWED = 111;
const STRANGER = 666;
const env: BotEnv = {
  BOT_TOKEN: '123:test-token',
  ALLOWED_USER_IDS: `${ALLOWED}, 222`,
  MINIAPP_URL: 'https://cars-finder-miniapp.pages.dev',
};
const NOW = new Date('2025-07-15T12:00:00Z');

function setup(users = [makeUser(ALLOWED, 'ru')], status = {}) {
  const repo = makeRepo(users, status);
  const bot = createBot(env, repo, { botInfo: BOT_INFO, now: () => NOW });
  const calls = recordApi(bot);
  return { repo, bot, calls };
}

function repoCallCount(repo: ReturnType<typeof makeRepo>): number {
  const { users: _users, ...fns } = repo;
  return Object.values(fns).reduce((n, fn) => n + fn.mock.calls.length, 0);
}

describe('whitelist', () => {
  it('helpers', () => {
    expect(isAllowed(new Set([1, 2]), 2)).toBe(true);
    expect(isAllowed(new Set([1, 2]), 3)).toBe(false);
    expect(isAllowed(new Set([1, 2]), undefined)).toBe(false);
    expect(guessLang('uk')).toBe('uk');
    expect(guessLang('uk-UA')).toBe('uk');
    expect(guessLang('ru')).toBe('ru');
    expect(guessLang('en')).toBe('ru');
    expect(guessLang(undefined)).toBe('ru');
  });

  it('strangers get a polite refusal in their language and nothing else', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(textUpdate(STRANGER, '/start', { lang: 'uk' }));
    expect(calls).toEqual([
      { method: 'sendMessage', payload: { chat_id: STRANGER, text: 'Вибачте, це приватний бот.' } },
    ]);
    expect(repoCallCount(repo)).toBe(0);
  });

  it('strangers pressing a button get the refusal as a callback answer', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(callbackUpdate(STRANGER, 'fav:autoria:40155329'));
    expect(calls).toEqual([
      {
        method: 'answerCallbackQuery',
        payload: { callback_query_id: expect.any(String), text: 'Извините, это приватный бот.' },
      },
    ]);
    expect(repoCallCount(repo)).toBe(0);
  });

  it('ignores group chats entirely', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(textUpdate(ALLOWED, '/start', { chatType: 'group' }));
    await bot.handleUpdate(textUpdate(STRANGER, 'hi', { chatType: 'group' }));
    expect(calls).toEqual([]);
    expect(repoCallCount(repo)).toBe(0);
  });
});

describe('commands', () => {
  it('/start registers the user and shows the Mini App button', async () => {
    const { repo, bot, calls } = setup([]);
    await bot.handleUpdate(textUpdate(ALLOWED, '/start', { lang: 'uk' }));
    expect(repo.ensureUser).toHaveBeenCalledWith(ALLOWED, { lang: 'uk' });
    expect(calls).toHaveLength(1);
    const { method, payload } = calls[0]!;
    expect(method).toBe('sendMessage');
    expect(String(payload.text)).toMatch(/^Привіт!/);
    expect(payload.reply_markup).toEqual({
      inline_keyboard: [[{ text: '📱 Відкрити Cars Finder', web_app: { url: env.MINIAPP_URL } }]],
    });
  });

  it('/start reactivates an existing user and keeps their language', async () => {
    const { repo, bot, calls } = setup([makeUser(ALLOWED, 'ru', { active: false })]);
    await bot.handleUpdate(textUpdate(ALLOWED, '/start', { lang: 'uk' }));
    expect(repo.users.get(ALLOWED)?.active).toBe(true);
    expect(String(calls[0]?.payload.text)).toMatch(/^Привет!/);
  });

  it('/lang offers both languages and the callback switches it', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(textUpdate(ALLOWED, '/lang'));
    expect(calls[0]?.payload).toMatchObject({
      text: 'Выберите язык:',
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Русский', callback_data: 'lang:ru' },
            { text: 'Українська', callback_data: 'lang:uk' },
          ],
        ],
      },
    });
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'lang:uk'));
    expect(repo.setLang).toHaveBeenCalledWith(ALLOWED, 'uk');
    expect(calls.slice(1).map((c) => c.method)).toEqual(['answerCallbackQuery', 'editMessageText']);
    expect(calls[2]?.payload.text).toBe('Готово, мова — українська.');
  });

  it('/pause and /resume toggle notifications', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(textUpdate(ALLOWED, '/pause'));
    expect(repo.setPaused).toHaveBeenLastCalledWith(ALLOWED, true);
    expect(calls[0]?.payload.text).toMatch(/^⏸/);
    await bot.handleUpdate(textUpdate(ALLOWED, '/resume'));
    expect(repo.setPaused).toHaveBeenLastCalledWith(ALLOWED, false);
    expect(calls[1]?.payload.text).toMatch(/^▶️/);
  });

  it('/status shows heartbeat and counters', async () => {
    const { repo, bot, calls } = setup([makeUser(ALLOWED, 'uk')], {
      lastHeartbeatAt: '2025-07-15T11:57:00Z',
      listings24h: 87,
      deals24h: 2,
    });
    await bot.handleUpdate(textUpdate(ALLOWED, '/status'));
    expect(repo.getStatus).toHaveBeenCalledWith(ALLOWED);
    const text = String(calls[0]?.payload.text);
    expect(text).toContain('Збирач на зв’язку: 3 хв тому');
    expect(text).toContain('Оголошень за добу: 87');
    expect(text).toContain('Знахідок для вас за добу: 2');
  });

  it('auto-registers an allowed user who skipped /start', async () => {
    const { repo, bot, calls } = setup([]);
    await bot.handleUpdate(textUpdate(ALLOWED, 'hello'));
    expect(repo.ensureUser).toHaveBeenCalledTimes(1);
    expect(String(calls[0]?.payload.text)).toMatch(/^Команды:/);
  });
});

describe('deal buttons', () => {
  const markup = buildDealKeyboard(makeDeal().listing, 'ru');

  it('fav: stores favorite, answers and marks the button', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'fav:autoria:40155329', markup));
    expect(repo.addFavorite).toHaveBeenCalledWith(ALLOWED, 'autoria:40155329');
    expect(calls.map((c) => c.method)).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    expect(calls[0]?.payload.text).toBe('Добавлено в избранное ⭐');
    const edited = calls[1]?.payload.reply_markup as typeof markup;
    expect(edited.inline_keyboard.flat()[2]?.text).toBe('⭐ В избранном ✓');
  });

  it('ni: stores not_interested feedback', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'ni:autoria:40155329', markup));
    expect(repo.addFeedback).toHaveBeenCalledWith(ALLOWED, 'autoria:40155329', 'not_interested');
    expect(calls[0]?.payload.text).toBe('Отмечено: не интересно');
  });

  it('rs: stores reseller feedback and blocks the seller', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'rs:autoria:40155329', markup));
    expect(repo.addFeedback).toHaveBeenCalledWith(ALLOWED, 'autoria:40155329', 'reseller');
    expect(repo.blockSellerByListing).toHaveBeenCalledWith(ALLOWED, 'autoria:40155329');
    expect(String(calls[0]?.payload.text)).toMatch(/^Продавец помечен/);
  });

  it('rs: tells the user when the seller is unknown', async () => {
    const { repo, bot, calls } = setup();
    repo.blockSellerByListing.mockResolvedValueOnce({ blocked: false });
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'rs:autoria:40155329', markup));
    expect(String(calls[0]?.payload.text)).toMatch(/продавца определить не удалось/);
  });

  it('does not edit the keyboard when nothing changes (repeat press)', async () => {
    const { bot, calls } = setup();
    const { markKeyboard } = await import('./format');
    const marked = markKeyboard(markup, 'fav:autoria:40155329', 'ru');
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'fav:autoria:40155329', marked));
    expect(calls.map((c) => c.method)).toEqual(['answerCallbackQuery']);
  });

  it('answers with an error when the repo fails, without throwing', async () => {
    const { repo, bot, calls } = setup();
    repo.addFavorite.mockRejectedValueOnce(new Error('D1 down'));
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'fav:autoria:40155329', markup));
    expect(calls).toEqual([
      {
        method: 'answerCallbackQuery',
        payload: expect.objectContaining({ text: 'Не получилось, попробуйте ещё раз' }),
      },
    ]);
  });

  it('unknown callback data gets a "stale button" answer', async () => {
    const { repo, bot, calls } = setup();
    await bot.handleUpdate(callbackUpdate(ALLOWED, 'zzz:1'));
    expect(calls[0]?.payload.text).toBe('Эта кнопка устарела');
    expect(repo.addFavorite).not.toHaveBeenCalled();
  });
});
