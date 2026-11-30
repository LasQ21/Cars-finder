import type { Bot, Context } from 'grammy';
import type { BotFullInfo, InlineKeyboardMarkup, Update } from 'grammy/types';

export const BOT_INFO: BotFullInfo = {
  id: 999,
  is_bot: true,
  first_name: 'Cars Finder',
  username: 'cars_finder_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

export interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

/** Replaces the network with a recorder; every call succeeds. */
export function recordApi<C extends Context>(bot: Bot<C>): ApiCall[] {
  const calls: ApiCall[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const result =
      method.startsWith('send') || method.startsWith('edit')
        ? { message_id: 1, date: 0, chat: { id: 1, type: 'private' } }
        : true;
    return { ok: true, result } as never;
  });
  return calls;
}

let updateId = 1;
const from = (id: number, lang = 'ru') => ({
  id,
  is_bot: false,
  first_name: 'U',
  language_code: lang,
});

export function textUpdate(
  userId: number,
  text: string,
  opts: { lang?: string; chatType?: 'private' | 'group' } = {},
): Update {
  const command = text.match(/^\/\w+/)?.[0];
  return {
    update_id: updateId++,
    message: {
      message_id: 10,
      date: 1_750_000_000,
      chat:
        opts.chatType === 'group'
          ? { id: -100, type: 'group', title: 'g' }
          : { id: userId, type: 'private', first_name: 'U' },
      from: from(userId, opts.lang),
      text,
      ...(command
        ? { entities: [{ type: 'bot_command' as const, offset: 0, length: command.length }] }
        : {}),
    },
  } as Update;
}

export function callbackUpdate(
  userId: number,
  data: string,
  markup?: InlineKeyboardMarkup,
  lang = 'ru',
): Update {
  return {
    update_id: updateId++,
    callback_query: {
      id: `cq${updateId}`,
      from: from(userId, lang),
      chat_instance: 'ci',
      data,
      message: {
        message_id: 20,
        date: 1_750_000_000,
        chat: { id: userId, type: 'private', first_name: 'U' },
        from: { id: BOT_INFO.id, is_bot: true, first_name: 'Cars Finder' },
        caption: 'deal',
        ...(markup ? { reply_markup: markup } : {}),
      },
    },
  } as Update;
}
