import { describe, expect, it } from 'vitest';
import { formatAgo, formatStatus } from './status';
import { makeUser } from './__fixtures__/deal';

const NOW = new Date('2025-07-15T12:00:00Z');
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

describe('formatAgo', () => {
  it('formats minutes, hours and days', () => {
    expect(formatAgo(minsAgo(0.5), NOW, 'ru')).toBe('только что');
    expect(formatAgo(minsAgo(5), NOW, 'ru')).toBe('5 мин назад');
    expect(formatAgo(minsAgo(125), NOW, 'uk')).toBe('2 год 5 хв тому');
    expect(formatAgo(minsAgo(3 * 24 * 60), NOW, 'uk')).toBe('3 дн тому');
  });
});

describe('formatStatus', () => {
  it('reports a fresh heartbeat and counters', () => {
    const text = formatStatus(
      { lastHeartbeatAt: minsAgo(2).toISOString(), listings24h: 120, deals24h: 3 },
      makeUser(1, 'ru'),
      NOW,
    );
    expect(text).toBe(
      [
        '📊 Состояние',
        '✅ Сборщик на связи: 2 мин назад',
        'Объявлений за сутки: 120',
        'Находок для вас за сутки: 3',
        '▶️ Уведомления включены',
        '🌙 Тихие часы: 23:00–07:00 (Киев), без звука',
      ].join('\n'),
    );
  });

  it('warns about a stale or missing heartbeat, shows pause', () => {
    const stale = formatStatus(
      { lastHeartbeatAt: minsAgo(45).toISOString(), listings24h: 0, deals24h: 0 },
      makeUser(1, 'uk', { paused: true, quietHours: null }),
      NOW,
    );
    expect(stale).toContain('⚠️ Збирач мовчить, останній сигнал: 45 хв тому');
    expect(stale).toContain('⏸ Сповіщення на паузі');
    expect(stale).toContain('🌙 Тихі години вимкнено');

    const never = formatStatus(
      { lastHeartbeatAt: null, listings24h: 0, deals24h: 0 },
      makeUser(1, 'ru'),
      NOW,
    );
    expect(never).toContain('⚠️ Сборщик ещё не выходил на связь');
  });
});
