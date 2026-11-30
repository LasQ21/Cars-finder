import { useState } from 'react';
import { DEFAULT_SETTINGS, type Lang, type UserSettings } from '@cars/shared/contracts';
import { useApi } from '../api';
import { Chip, HourStepper, Section, Slider, Toggle } from '../components/controls';
import { Header } from '../components/layout';
import { AsyncView } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { usd } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useMainButton, useTelegram } from '../telegram/TelegramProvider';

const LANGS: Lang[] = ['ru', 'uk'];

export function SettingsScreen() {
  const api = useApi();
  const { t } = useI18n();
  const { state, reload } = useAsync(() => api.getSettings(), []);
  return (
    <div className="screen">
      <Header title={t('app.settings.title')} />
      <AsyncView state={state} onRetry={reload}>
        {(settings) => <SettingsForm initial={settings} />}
      </AsyncView>
    </div>
  );
}

type Editable = Pick<UserSettings, 'baseCostsUsd' | 'minProfitUsd' | 'quietHours'>;

function editable(s: UserSettings): Editable {
  return { baseCostsUsd: s.baseCostsUsd, minProfitUsd: s.minProfitUsd, quietHours: s.quietHours };
}

function SettingsForm({ initial }: { initial: UserSettings }) {
  const api = useApi();
  const tg = useTelegram();
  const { t, lang, setLang } = useI18n();
  const [saved, setSaved] = useState<Editable>(() => editable(initial));
  const [draft, setDraft] = useState<Editable>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  // Remember the last chosen hours so toggling quiet hours off/on keeps them.
  const [lastQuiet, setLastQuiet] = useState(initial.quietHours ?? DEFAULT_SETTINGS.quietHours!);

  const set = (patch: Partial<Editable>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.updateSettings(draft);
      setSaved(editable(res));
      setDraft(editable(res));
      tg.notify('success');
    } catch {
      setError(true);
      tg.notify('error');
    } finally {
      setSaving(false);
    }
  };

  // Language applies instantly and is saved right away: no extra tap needed.
  const changeLang = (next: Lang) => {
    if (next === lang) return;
    setLang(next);
    api.updateSettings({ lang: next }).catch(() => tg.notify('error'));
  };

  useMainButton(dirty ? { text: t('app.common.save'), loading: saving, onClick: () => void save() } : null);

  const quiet = draft.quietHours;
  const setQuiet = (q: { from: number; to: number }) => {
    setLastQuiet(q);
    set({ quietHours: q });
  };

  return (
    <div className="form">
      <Section title={t('app.settings.language')}>
        <div className="chips" role="radiogroup">
          {LANGS.map((l) => (
            <Chip key={l} selected={lang === l} onClick={() => changeLang(l)}>
              {t(`app.lang.${l}`)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section>
        <Slider
          label={t('app.settings.baseCosts')}
          value={draft.baseCostsUsd}
          min={0}
          max={600}
          step={10}
          format={usd}
          onChange={(baseCostsUsd) => set({ baseCostsUsd })}
        />
        <p className="muted">{t('app.settings.baseCostsHint')}</p>
        <Slider
          label={t('app.settings.minProfit')}
          value={draft.minProfitUsd}
          min={300}
          max={2500}
          step={50}
          format={(v) => `+${usd(v)}`}
          onChange={(minProfitUsd) => set({ minProfitUsd })}
        />
        <p className="muted">{t('app.settings.minProfitHint')}</p>
      </Section>

      <Section title={t('app.settings.quietHours')}>
        <Toggle
          checked={quiet !== null}
          label={t('app.settings.quietHoursEnabled')}
          onChange={(on) => set({ quietHours: on ? lastQuiet : null })}
        />
        {quiet && (
          <div className="hours">
            <HourStepper
              label={t('app.settings.quietFrom')}
              value={quiet.from}
              onChange={(from) => setQuiet({ ...quiet, from })}
            />
            <HourStepper
              label={t('app.settings.quietTo')}
              value={quiet.to}
              onChange={(to) => setQuiet({ ...quiet, to })}
            />
          </div>
        )}
        <p className="muted">{t('app.settings.quietHoursHint')}</p>
      </Section>

      {error && (
        <div className="form-errors" role="alert">
          {t('app.common.saveError')}
        </div>
      )}
    </div>
  );
}
