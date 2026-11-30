import { appRu } from './app.ru';
import { botRu } from './bot.ru';

/** Russian is the default UI language. Each area keeps its keys in its own file. */
export const ru = {
  'common.appName': 'Cars Finder',
  ...botRu,
  ...appRu,
} as const;

export type I18nKey = keyof typeof ru;
