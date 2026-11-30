import { appUk } from './app.uk';
import { botUk } from './bot.uk';
import type { I18nKey } from './ru';

export const uk: Record<I18nKey, string> = {
  'common.appName': 'Cars Finder',
  ...botUk,
  ...appUk,
};
