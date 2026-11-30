import { useId, type ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { useTelegram } from '../telegram/TelegramProvider';
import { usd } from '../lib/format';

export function Chip({
  selected,
  onClick,
  children,
  testId,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const tg = useTelegram();
  return (
    <button
      type="button"
      className={`chip${selected ? ' chip-selected' : ''}`}
      aria-pressed={selected}
      data-testid={testId}
      onClick={() => {
        tg.selection();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  ariaLabel?: string;
}) {
  const tg = useTelegram();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className="toggle-row"
      onClick={() => {
        tg.impact('light');
        onChange(!checked);
      }}
    >
      {label && <span className="toggle-label">{label}</span>}
      <span className={`toggle${checked ? ' toggle-on' : ''}`} aria-hidden="true">
        <span className="toggle-knob" />
      </span>
    </button>
  );
}

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}

/** Big single-thumb slider with the value shown large above it. */
export function Slider({ label, value, min, max, step, onChange, format = String }: SliderProps) {
  const id = useId();
  return (
    <div className="slider">
      <div className="slider-head">
        <label htmlFor={id} className="slider-label">
          {label}
        </label>
        <span className="slider-value">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** Two stacked sliders ("from" / "to"); validation of from <= to happens in the form. */
export function RangeSlider({
  label,
  from,
  to,
  min,
  max,
  step,
  onChange,
  format = String,
  testId,
}: {
  label: string;
  from: number;
  to: number;
  min: number;
  max: number;
  step: number;
  onChange: (from: number, to: number) => void;
  format?: (value: number) => string;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset className="range" data-testid={testId}>
      <legend className="range-legend">
        {label}: <b>{format(from)}</b> – <b>{format(to)}</b>
      </legend>
      <Slider
        label={t('app.common.from')}
        value={from}
        min={min}
        max={max}
        step={step}
        format={format}
        onChange={(v) => onChange(v, to)}
      />
      <Slider
        label={t('app.common.to')}
        value={to}
        min={min}
        max={max}
        step={step}
        format={format}
        onChange={(v) => onChange(from, v)}
      />
    </fieldset>
  );
}

/**
 * Dollar amount with big -/+ buttons and an optional numeric keypad entry.
 * `null` means "not entered".
 */
export function MoneyField({
  label,
  value,
  onChange,
  step = 50,
  presets,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  step?: number;
  presets?: number[];
}) {
  const { t } = useI18n();
  const tg = useTelegram();
  const id = useId();
  const bump = (delta: number) => {
    tg.impact('light');
    onChange(Math.max(0, (value ?? 0) + delta));
  };
  return (
    <div className="money-field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="money-row">
        <button
          type="button"
          className="btn btn-square"
          aria-label={`${label}: ${t('app.money.decrease')}`}
          onClick={() => bump(-step)}
          disabled={value === null || value <= 0}
        >
          −
        </button>
        <div className="money-input-wrap">
          <span className="money-prefix" aria-hidden="true">
            $
          </span>
          <input
            id={id}
            className="money-input"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder={t('app.money.empty')}
            value={value === null ? '' : String(value)}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '');
              onChange(digits === '' ? null : Math.min(1_000_000, Number(digits)));
            }}
          />
        </div>
        <button
          type="button"
          className="btn btn-square"
          aria-label={`${label}: ${t('app.money.increase')}`}
          onClick={() => bump(step)}
        >
          +
        </button>
      </div>
      {presets && (
        <div className="chips chips-compact">
          {presets.map((p) => (
            <Chip key={p} selected={value === p} onClick={() => onChange(p)}>
              {usd(p)}
            </Chip>
          ))}
          {value !== null && (
            <Chip selected={false} onClick={() => onChange(null)}>
              {t('app.money.clear')}
            </Chip>
          )}
        </div>
      )}
    </div>
  );
}

/** Hour picker with -/+ buttons, wraps around midnight. */
export function HourStepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (hour: number) => void;
}) {
  const { t } = useI18n();
  const tg = useTelegram();
  const set = (h: number) => {
    tg.selection();
    onChange((h + 24) % 24);
  };
  return (
    <div className="hour-stepper">
      <span className="field-label">{label}</span>
      <div className="money-row">
        <button
          type="button"
          className="btn btn-square"
          aria-label={`${label}: ${t('app.money.decrease')}`}
          onClick={() => set(value - 1)}
        >
          −
        </button>
        <output className="hour-value">
          {t('app.settings.hour', { h: String(value).padStart(2, '0') })}
        </output>
        <button
          type="button"
          className="btn btn-square"
          aria-label={`${label}: ${t('app.money.increase')}`}
          onClick={() => set(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="section">
      {title && <h2 className="section-title">{title}</h2>}
      <div className="section-body">{children}</div>
    </section>
  );
}
