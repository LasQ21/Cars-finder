import type { FlagReason, HideReason } from '@cars/shared/contracts';
import { describe, expect, it } from 'vitest';
import { textVerdict } from './index';
import { makeListing } from './__fixtures__/listing';

type Case = [name: string, description: string, hide: HideReason[], flags: FlagReason[]];

const sorted = <T extends string>(xs: readonly T[]) => [...xs].sort();

// prettier-ignore
const CASES: Case[] = [
  // --- clean listings / real-world example -------------------------------
  ['clean ru', 'Машина в хорошем состоянии, один владелец, сервисная книжка.', [], []],
  ['clean uk', 'Авто в гарному стані, один власник, обслуговування вчасно.', [], []],
  ['real autoria: private seller rejects lots',
    'авто у користуванні кожен день ні разу не підводило ... майданчикам та авто- бізнесменам прохання не турбувати!!!', [], []],
  ['empty description', '', [], []],

  // --- US imports ----------------------------------------------------------
  ['us: США ru', 'Пригнан из США в 2019 году, растаможен.', ['us_import'], []],
  ['us: США uk', 'Пригнана зі США, розмитнена.', ['us_import'], []],
  ['us: usa latin', 'Car from USA, clean.', ['us_import'], []],
  ['us: copart', 'Куплена на Copart, восстановлена.', ['us_import'], []],
  ['us: iaai', 'Лот IAAI, фото с аукциона есть.', ['us_import'], []],
  ['us: аукцион ru', 'Авто с аукциона, отличное состояние.', ['us_import'], []],
  ['us: аукціон uk', 'Авто з аукціону.', ['us_import'], []],
  ['us: американка', 'Американка, комплектация SE.', ['us_import'], []],
  ['us: з Америки', 'Привезена з Америки.', ['us_import'], []],
  ['us: из штатов', 'Привезли из штатов два года назад.', ['us_import'], []],
  ['us: тотал', 'Был тотал по страховке, всё сделано.', ['us_import'], []],
  ['repair: страховой случай is a flag, not a US import', 'Страховой случай, восстановлена.', [], ['possible_repair']],
  ['us: carfax', 'Есть отчёт Carfax.', ['us_import'], []],
  ['us: mixed-script США (latin C, A)', 'Пригон из CШA', ['us_import'], []],
  ['us negated: не из США', 'Европеец, не из США, родной пробег.', [], []],
  ['us negated: не американка uk', 'Не американка, європейська версія.', [], []],
  ['us negated: не з аукціону', 'Не з аукціону, рідна фарба.', [], []],
  ['us false-positive: пригнан из Германии', 'Пригнан из Германии, растаможен.', [], []],
  ['us false-positive: страховка is not an insurance case', 'Страховка до 2027 года, техосмотр пройден.', [], []],
  ['us false-positive: Total oil (latin)', 'Масло Total меняю каждые 8 тыс.', [], []],

  // --- reseller wording ----------------------------------------------------
  ['reseller: обмен ru', 'Возможен обмен на более дорогое авто.', ['reseller_words'], []],
  ['reseller: обмін uk', 'Розгляну обмін на мотоцикл.', ['reseller_words'], []],
  ['reseller: кредит', 'Возможна продажа в кредит.', ['reseller_words'], []],
  ['reseller: рассрочка', 'Рассрочка без банков.', ['reseller_words'], []],
  ['reseller: розстрочка', 'Можлива розстрочка.', ['reseller_words'], []],
  ['reseller: автоплощадка', 'Авто на автоплощадке на Окружной.', ['reseller_words'], []],
  ['reseller: майданчик', 'Авто на нашому майданчику.', ['reseller_words'], []],
  ['reseller: в наличии еще', 'В наличии еще 10 авто.', ['reseller_words'], []],
  ['reseller: є ще авто', 'Є ще авто, дивіться профіль.', ['reseller_words'], []],
  ['reseller: ще в наявності', 'Ще в наявності 2 авто: Lanos і Aveo.', ['reseller_words'], []],
  ['reseller: трейд-ин', 'Принимаем авто в трейд-ин.', ['reseller_words'], []],
  ['reseller: выкуп авто', 'Срочный выкуп авто, дорого.', ['reseller_words'], ['bargain_hint']],
  ['reseller negated: не в кредите', 'Не в залоге, не в кредите.', [], []],
  ['reseller negated: кредиту немає', 'Застави і кредиту немає.', [], []],
  ['reseller negated: обмен не интересует', 'Обмен не интересует.', [], []],
  ['reseller negated: обмін не пропонувати', 'Обмін не пропонувати.', [], []],
  ['reseller negated: без обмена', 'Продажа без обмена.', [], []],
  ['reseller negated: list "кредит, обмен — нет"', 'Кредит, обмен — нет.', [], []],
  ['reseller negated: кредит погашен', 'Брал в кредит, кредит погашен.', [], []],
  ['reseller anti: перекупам не беспокоить', 'Перекупам и площадкам просьба не беспокоить.', [], []],
  ['reseller anti: перекупам не звонить with обмен in clause', 'Обмен не предлагать, перекупам не звонить.', [], []],
  ['reseller anti: не перекуп', 'Я не перекуп, продаю свою машину.', [], []],
  ['reseller anti: не майданчик', 'Не майданчик, власник.', [], []],
  ['reseller anti: майданчики мимо', 'Майданчики мимо.', [], []],
  ['reseller false-positive: документы в наличии', 'Все документы в наличии.', [], []],
  ['reseller false-positive: куплена в автосалоне', 'Куплена в автосалоне новой, первый владелец.', [], []],
  ['reseller false-positive: чистый салон', 'Салон чистый, не прокуренный.', [], []],

  // --- severe problems -----------------------------------------------------
  ['severe: не на ходу ru', 'Авто не на ходу, стоит год.', ['severe_problem'], []],
  ['severe: не на ходу uk', 'Машина не на ходу.', ['severe_problem'], []],
  ['severe: на запчасти', 'Продам на запчасти целиком.', ['severe_problem'], []],
  ['severe: на запчастини', 'Продаю на запчастини.', ['severe_problem'], []],
  ['severe: без документов', 'Продаю без документов.', ['severe_problem'], []],
  ['severe: без документів', 'Авто без документів.', ['severe_problem'], []],
  ['severe: арест', 'На машине арест, снять можно.', ['severe_problem'], []],
  ['severe: арешт uk', 'Накладено арешт.', ['severe_problem'], []],
  ['severe: перевертыш', 'Был перевертыш, кузов выровнен.', ['severe_problem'], []],
  ['severe: після серйозного ДТП', 'Після серйозного ДТП, потребує вкладень.', ['severe_problem'], ['possible_repair']],
  ['severe: на учете не стоит', 'На учете не стоит.', ['severe_problem'], []],
  ['severe: на утиль', 'Только на утиль.', ['severe_problem'], []],
  ['severe: не заводится', 'Не заводится, причина неизвестна.', ['severe_problem'], []],
  ['severe negated: без арестов', 'Без арестов и запретов.', [], []],
  ['severe negated: арештів, заборон немає', 'Арештів, заборон немає.', [], []],
  ['severe negated: арестов нет', 'Арестов нет, один хозяин.', [], []],
  ['severe negated: проверка на аресты', 'Возможна проверка на аресты в МРЭО.', [], []],
  ['severe negated: на ходу, не на запчасти', 'На ходу, не на запчасти.', [], []],
  ['severe excluded: ГБО без документов', 'Стоит ГБО без документов.', [], []],
  ['severe excluded: без документов на газ', 'Продаю без документов на газ, авто чистое.', [], []],
  ['severe false-positive: утильсбор', 'Утиль-сбор оплачен.', [], []],
  ['severe false-positive: на ходу', 'Авто на ходу, всё работает.', [], []],

  // --- possible repair (flag) ---------------------------------------------
  ['repair: царапины', 'Есть мелкие царапины по кузову.', [], ['possible_repair']],
  ['repair: подряпини uk', 'Є подряпини на бампері.', [], ['possible_repair']],
  ['repair: требует вложений', 'Требует небольших вложений.', [], ['possible_repair']],
  ['repair: потребує вкладень', 'Потребує вкладень у ходову.', [], ['possible_repair']],
  ['repair: под покраску', 'Крыло под покраску.', [], ['possible_repair']],
  ['repair: дрібний ремонт', 'Потрібен дрібний ремонт.', [], ['possible_repair']],
  ["repair: вм'ятина with typographic apostrophe", 'Є невеличка вм’ятина на дверях.', [], ['possible_repair']],
  ['repair: бита', 'Машина бита в зад.', [], ['possible_repair']],
  ['repair: после ДТП (not serious) is a flag, not a hide', 'После ДТП, отремонтирована.', [], ['possible_repair']],
  ['repair: не сильно бита', 'Не сильно бита.', [], ['possible_repair']],
  ['repair negated: не бита', 'Не бита, не крашена.', [], []],
  ['repair negated: не бита uk', 'Не бита, не фарбована.', [], []],
  ['repair negated: небитая (one word)', 'Небитая, некрашеная.', [], []],
  ['repair negated: без ДТП', 'Без ДТП, родной пробег.', [], []],
  ['repair negated: в ДТП не была', 'В ДТП не была.', [], []],
  ['repair negated: участь в ДТП не брала', 'Участь в ДТП не брала.', [], []],
  ['repair negated: ні разу не була в ДТП', 'Ні разу не була в ДТП.', [], []],
  ['repair negated: не требует вложений', 'Не требует вложений, сел и поехал.', [], []],
  ['repair negated: вкладень не потребує', 'Вкладень не потребує.', [], []],
  ['repair negated: enumeration без ДТП, царапин и вмятин', 'Без ДТП, царапин и вмятин.', [], []],
  ['repair false-positive: сколько', 'Сколько можно ждать покупателя.', [], []],

  // --- bargain (flag) -------------------------------------------------------
  ['bargain: торг', 'Торг уместен.', [], ['bargain_hint']],
  ['bargain: торг uk', 'Невеликий торг біля авто.', [], ['bargain_hint']],
  ['bargain: срочно', 'Срочно продам!', [], ['bargain_hint']],
  ['bargain: терміново', 'Терміново, у зв’язку з від’їздом.', [], ['bargain_hint']],
  ['bargain: mixed latin letters in срочно', 'cpочно продам', [], ['bargain_hint']],
  ['bargain false-positive: торговый центр', 'Смотреть возле торгового центра Барабашово.', [], []],
  ['bargain false-positive: торговий центр uk', 'Огляд біля торгового центру.', [], []],
  ['bargain negated: без торга', 'Цена окончательная, без торга.', [], []],
  ['bargain negated: торг не уместен', 'Торг не уместен.', [], []],
  ['bargain negated: торгу немає', 'Торгу немає.', [], []],
  ['bargain negated: не срочно', 'Продаю не срочно.', [], []],

  // --- combinations ---------------------------------------------------------
  ['combo: US + bargain', 'Из США, срочно, торг.', ['us_import'], ['bargain_hint']],
  ['combo: hide stays even with negations nearby', 'Не бита, не крашена. Возможен обмен.', ['reseller_words'], []],
  ['combo: clause boundary stops anti-reseller marker', 'Перекупам не звонить. Возможен кредит.', ['reseller_words'], []],
  ['combo: yo/e normalization', 'Ещё в наличии 5 машин.', ['reseller_words'], []],

  // --- review I3: private sellers wrongly hidden ----------------------------
  // "в наличии / в наявності" about accessories, not other cars
  ['I3 reseller fp: в наличии есть зимняя резина', 'В наличии есть зимняя резина на дисках.', [], []],
  ['I3 reseller fp: в наявності є комплект гуми', 'В наявності є комплект зимової гуми.', [], []],
  ['I3 reseller fp: в наличии ещё комплект резины', 'В наличии ещё комплект летней резины.', [], []],
  ['I3 reseller fp: в наявності ще комплект гуми', 'В наявності ще комплект літньої гуми на дисках.', [], []],
  ['I3 reseller fp: также в наличии резина', 'Также в наличии зимняя резина.', [], []],
  ['I3 reseller fp: також в наявності гума', 'Також в наявності зимова гума.', [], []],
  ['I3 reseller fp: книжка на авто в наявності', 'В наявності сервісна книжка на авто.', [], []],
  ['I3 reseller fp: в наличии все документы на авто', 'В наличии все документы на авто.', [], []],
  // "есть ещё машина" about the seller's own family car
  ['I3 reseller fp: есть ещё машина в семье', 'Есть ещё машина в семье, поэтому продаю.', [], []],
  ["I3 reseller fp: є ще машина в сім'ї", 'Є ще машина в сім’ї, тому продаю.', [], []],
  ['I3 reseller fp: есть ещё машина, поэтому продаю', 'Есть ещё машина, поэтому эту продаю.', [], []],
  ['I3 reseller fp: є ще авто у дружини', 'Є ще авто у дружини, ця не потрібна.', [], []],
  ['I3 reseller fp: вторая машина', 'Есть ещё машина, эта была вторая машина.', [], []],
  // "Тотал" as the oil brand
  ['I3 us fp: масло Тотал', 'Масло Тотал менял каждые 8 тыс.', [], []],
  ['I3 us fp: оливу Тотал uk', 'Оливу Тотал міняв кожні 8 тис.', [], []],
  ['I3 us fp: заливаю Тотал Кварц', 'Заливаю только Тотал Кварц 5w40.', [], []],
  ['I3 us fp: мастило Тотал uk', 'Двигун на мастилі Тотал, без жору.', [], []],
  // "америк*" about parts / specs, not the car's origin
  ['I3 us fp: двигатель американский', 'Двигатель американский, надежный.', [], []],
  ['I3 us fp: двигун американський uk', 'Двигун американський, надійний.', [], []],
  ['I3 us fp: двигатель из Америки', 'Двигатель из Америки, кузов европейский.', [], []],
  ['I3 us fp: двигун з Америки uk', 'Двигун з Америки, кузов європейський.', [], []],
  ['I3 us fp: запчасти из Америки', 'Запчасти заказывал из Америки.', [], []],
  ['I3 us fp: версия для Америки', 'Модель для американского рынка, куплена в Германии.', [], []],
  // insurance case → flag only
  ['I3 repair: страховой случай был один', 'Страховой случай был один, мелкий.', [], ['possible_repair']],
  ['I3 repair: страховий випадок був один uk', 'Страховий випадок був один, дрібний.', [], ['possible_repair']],
  ['I3 repair negated: страховых случаев не было', 'Страховых случаев не было.', [], []],
  ['I3 repair negated: страхових випадків не було uk', 'Страхових випадків не було.', [], []],

  // real signals are still caught
  ['I3 reseller: в наличии ещё 5 авто', 'В наличии ещё 5 авто.', ['reseller_words'], []],
  ['I3 reseller: в наявності ще 5 авто uk', 'В наявності ще 5 авто.', ['reseller_words'], []],
  ['I3 reseller: в наличии более 100 автомобилей', 'В наличии более 100 автомобилей.', ['reseller_words'], []],
  ['I3 reseller: в наявності понад 50 авто uk', 'В наявності понад 50 авто.', ['reseller_words'], []],
  ['I3 reseller: в наличии 20+ машин', 'В наличии 20+ машин.', ['reseller_words'], []],
  ['I3 reseller: також в наявності інші авто uk', 'Також в наявності інші авто.', ['reseller_words'], []],
  ['I3 reseller: есть ещё машины', 'Есть ещё машины, звоните.', ['reseller_words'], []],
  ['I3 reseller: є ще 3 авто uk', 'Є ще 3 авто, дивіться профіль.', ['reseller_words'], []],
  ['I3 us: пригнана из Америки', 'Пригнана из Америки.', ['us_import'], []],
  ['I3 us: пригнана з Америки uk', 'Пригнана з Америки.', ['us_import'], []],
  ['I3 us: из Северной Америки', 'Авто из Северной Америки, растаможено.', ['us_import'], []],
  ['I3 us: американка, мотор after', 'Американка, 2.5 мотор.', ['us_import'], []],
  ['I3 us: американец', 'Американец, полная комплектация.', ['us_import'], []],
  ['I3 us: тотал после аукциона', 'Тотал после аукциона, восстановлена.', ['us_import'], []],
  ['I3 us: тотал після аукціону uk', 'Тотал після аукціону, відновлена.', ['us_import'], []],
  ['I3 us: после тотала', 'После тотала восстановлена.', ['us_import'], []],
  ['I3 us: після тоталу uk', 'Після тоталу відновлена.', ['us_import'], []],
  ['I3 us: тотал по страховой', 'Тотал по страховой, всё сделано.', ['us_import'], []],
  ['I3 us: тотальный ущерб', 'Тотальный ущерб по страховке.', ['us_import'], []],
  ['I3 us: тотальне пошкодження uk', 'Тотальне пошкодження, відновлена.', ['us_import'], []],
  ['I3 us: тотал + oil in another segment', 'Был тотал, масло меняю регулярно.', ['us_import'], []],
  ['I3 us: Copart', 'Copart.', ['us_import'], []],
  ['I3 reseller: dealer "для всей семьи" is not an own-car marker', 'В наличии ещё 20 авто для всей семьи.', ['reseller_words'], []],
  ['I3 us: total loss latin', 'Total loss, rebuilt.', ['us_import'], []],
];

describe('textVerdict (table)', () => {
  it.each(CASES)('%s', (_name, description, hide, flags) => {
    const v = textVerdict(makeListing({ description }));
    expect(sorted(v.hideReasons)).toEqual(sorted(hide));
    expect(sorted(v.flags)).toEqual(sorted(flags));
    expect(v.hide).toBe(hide.length > 0);
  });

  it('has at least 50 cases', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(50);
  });
});

describe('textVerdict fields, badges, title', () => {
  it('importedFrom = США hides as us_import', () => {
    for (const importedFrom of [
      'США',
      'USA',
      'U.S.A.',
      'Сполучені Штати Америки',
      'Соединенные Штаты',
    ]) {
      const v = textVerdict(makeListing({ importedFrom }));
      expect(v.hideReasons, importedFrom).toEqual(['us_import']);
      expect(v.matched).toContain('us_import:field:importedFrom');
    }
  });

  it('importedFrom = other country does not hide', () => {
    for (const importedFrom of ['Німеччина', 'Литва', 'Польща']) {
      expect(textVerdict(makeListing({ importedFrom })).hide).toBe(false);
    }
  });

  it('isDealer hides as dealer; null/false do not', () => {
    expect(textVerdict(makeListing({ isDealer: true })).hideReasons).toEqual(['dealer']);
    expect(textVerdict(makeListing({ isDealer: null })).hide).toBe(false);
    expect(textVerdict(makeListing({ isDealer: false })).hide).toBe(false);
  });

  it('hasAccident only flags possible_repair', () => {
    const v = textVerdict(makeListing({ hasAccident: true }));
    expect(v.hide).toBe(false);
    expect(v.flags).toEqual(['possible_repair']);
  });

  it('badge «Торг» → bargain_hint', () => {
    const v = textVerdict(makeListing({ badges: ['Торг'] }));
    expect(v.flags).toEqual(['bargain_hint']);
    expect(v.matched).toContain('bargain_hint:badge:торг');
  });

  it('badges «Доступний кредит» and «Перевірений VIN» are neutral', () => {
    const v = textVerdict(makeListing({ badges: ['Доступний кредит', 'Перевірений VIN'] }));
    expect(v).toEqual({ hide: false, hideReasons: [], flags: [], matched: [] });
  });

  it('badge mentioning USA hides', () => {
    expect(textVerdict(makeListing({ badges: ['Пригнаний із США'] })).hideReasons).toEqual([
      'us_import',
    ]);
  });

  it('title is scanned too (OLX titles often carry keywords)', () => {
    const v = textVerdict(makeListing({ title: 'ВАЗ 2107 на запчасти' }));
    expect(v.hideReasons).toEqual(['severe_problem']);
  });

  it('matched lists what fired with the category', () => {
    const v = textVerdict(makeListing({ description: 'Copart, торг' }));
    expect(v.matched).toEqual(['us_import:copart', 'bargain_hint:торг']);
  });

  it('custom stop words hide (with wildcard) and respect negation', () => {
    expect(textVerdict(makeListing({ description: 'Стоит ГБО 4 поколения' }), ['гбо']).hide).toBe(
      true,
    );
    expect(textVerdict(makeListing({ description: 'Без ГБО, чистый бензин' }), ['гбо']).hide).toBe(
      false,
    );
    const v = textVerdict(makeListing({ description: 'Правый руль' }), ['правый руль']);
    expect(v.matched).toContain('custom_stop_word:custom:правый руль');
    expect(textVerdict(makeListing({ description: 'Газовое оборудование' }), ['газ*']).hide).toBe(
      true,
    );
    expect(textVerdict(makeListing({ description: 'Двигатель газует' }), ['газ']).hide).toBe(false);
  });

  it('custom stop words with regex metacharacters are literal', () => {
    expect(textVerdict(makeListing({ description: 'ничего' }), ['.*', '(a|b)']).hide).toBe(false);
  });

  it('is deterministic and does not share regex state between calls', () => {
    const l = makeListing({ description: 'Срочно! Торг. Из США.' });
    expect(textVerdict(l)).toEqual(textVerdict(l));
  });

  it('stays cheap on a large description', () => {
    const description = 'Не бита, не крашена, торг, перекупам не звонить. '.repeat(400);
    const t0 = Date.now();
    const v = textVerdict(makeListing({ description }));
    const ms = Date.now() - t0;
    expect(v.hide).toBe(false);
    expect(v.matched.length).toBeLessThanOrEqual(10);
    expect(ms).toBeLessThan(50);
  });
});
