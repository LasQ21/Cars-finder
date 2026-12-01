// Builds the SYNTHETIC OLX search-page fixture __fixtures__/olx-search.html.
//
//   node scripts/build-olx-fixture.mjs
//
// OLX blocks datacenter IPs, so this fixture is hand-built from the home probe
// results (2026-12-01): same embedding (`window.__PRERENDERED_STATE__ = "<JSON
// encoded as a JS string>"`), same ad shape, real param keys/codes. Ids, user ids,
// VINs, plates and texts are invented; no real personal data.
// UNCONFIRMED (not seen in the probe output): the nesting of `state.categories`
// (the parser searches it recursively), `listing.listing` keys other than
// `ads` / `metaData`, and the HTML around the script.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const p = (key, name, value, normalizedValue) => ({ key, name, type: 'select', value, normalizedValue });
const photos = (seed, n) =>
  Array.from({ length: n }, (_, i) => `https://ireland.apollo.olxcdn.com:443/v1/files/${seed}${i}x-UA/image;s=2000x2667`);
const loc = (cityName, cityId, cityNormalizedName) => ({
  cityName,
  cityId,
  cityNormalizedName,
  regionName: 'Харківська область',
  regionId: 8,
  regionNormalizedName: 'kha',
});
const user = (id) => ({ id, uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, name: 'Продавець', created: '2019-05-01T10:00:00+03:00' });
const price = (value, currencyCode, negotiable) => ({
  budget: false,
  free: false,
  exchange: false,
  displayValue: `${value} $`,
  regularPrice: { value, currencyCode, currencySymbol: currencyCode === 'USD' ? '$' : 'грн.', negotiable, priceFormatConfig: {} },
});
const base = (id, slug, extra) => ({
  id,
  url: `https://www.olx.ua/d/uk/obyavlenie/${slug}-ID${id.toString(36)}.html`,
  isHighlighted: false,
  isPromoted: false,
  promotion: { highlighted: false, urgent: false, top_ad: false, options: [], b2c_ad_page: false, premium_ad_page: false },
  externalUrl: null,
  delivery: { rock: { offerId: null, active: false, mode: 'DISABLED' } },
  protectPhone: false,
  lastRefreshTime: '2026-12-01T09:00:00+02:00',
  validToTime: '2026-12-31T09:00:00+02:00',
  isActive: true,
  status: 'active',
  paramsMetadata: null,
  itemCondition: 'used',
  salary: null,
  partner: null,
  isJob: false,
  photosSet: [],
  map: { zoom: 12, lat: 49.99, lon: 36.23, radius: 2, show_detailed: false },
  contact: { name: 'Продавець', phone: true, chat: true, negotiation: true, courier: false },
  shop: { subdomain: null },
  safedeal: { weight: 0, weight_grams: 0, status: 'unpublished', safedeal_blocked: false, allowed_quantity: [] },
  searchReason: 'organic',
  ...extra,
});

const ads = [
  // 0: promoted, generic title, private seller, all fields clean.
  base(900000001, 'prodam-avto-v-horoshomu-stan', {
    title: 'Продам авто в хорошому стані',
    description: 'Продам автомобіль в хорошому стані нічого робити не потрібно з документами повний порядок',
    category: { id: 1109, type: 'automotive' },
    isBusiness: false,
    isPromoted: true,
    searchReason: 'promoted',
    createdTime: '2026-09-30T21:37:05+03:00',
    price: price(3500, 'USD', false),
    photos: photos('aaaa', 12),
    location: loc('Харків', 280, 'kharkov'),
    user: user(11110001),
    params: [
      p('car_state_type', 'Стан', 'З пробігом', 'with_mileage'),
      p('model', 'Модель', 'Passat CC', 'passat-cc'),
      p('motor_year', 'Рік випуску', '2008', '2008'),
      p('motor_mileage_thou', 'Пробіг', '323 тис.км.', '323'),
      p('motor_engine_size_litre', "Об'єм двигуна", '2.00 л.', '2'),
      p('fuel_type', 'Вид палива', 'Бензин', '542'),
      p('transmission_type', 'Коробка передач', 'Механічна', '545'),
      p('car_body', 'Тип кузова', 'Седан', 'sedan'),
      p('drive_type', 'Тип приводу', 'Передній', 'front'),
      p('color', 'Колір', 'Чорний', 'black'),
      p('sale_terms', 'Умови продажу', 'Звичайний продаж', ['regular_sale']),
      p('cleared_customs', 'Розмитнена', 'Так', 'yes'),
      p('car_from', 'Країна, з якої пригнали', 'Литва', 'lithuania'),
      p('vin_number', 'VIN-код', 'wvwzzz3cz8e123456', 'wvwzzz3cz8e123456'),
      p('license_plate', 'Державний номер', 'АХ 5004 АМ', 'АХ 5004 АМ'),
      p('exterior_condition', 'Зовнішній стан', 'Дрібні подряпини', 'minor_scratches'),
      p('condition', 'Технічний стан', 'Не бита, Гаражне зберігання', ['not-bit', 'garage-storage']),
    ],
  }),
  // 1: organic, Lanos (Sens), haggle + exchange, USA import, after an accident, junk VIN/plate/mileage.
  base(900000002, 'daewoo-lanos-sens-2006', {
    title: 'Daewoo Lanos 2006 газ/бензин',
    description: 'Машина на ходу.<br />Є торг &amp; обмін.<br /><br />Пригнана давно.',
    category: { id: 991, type: 'automotive' },
    isBusiness: false,
    createdTime: '2026-12-01T10:15:00+02:00',
    price: price(2800, 'USD', true),
    photos: photos('bbbb', 2),
    location: loc('Чугуїв', 312, 'chuguev'),
    user: user('11110002'),
    params: [
      p('model', 'Модель', 'Lanos (Sens)', 'lanos-sens'),
      p('motor_year', 'Рік випуску', '2006', '2006'),
      p('motor_mileage_thou', 'Пробіг', '1 000 тис.км.', '1000'),
      p('motor_engine_size_litre', "Об'єм двигуна", '1.50 л.', '1.5'),
      p('fuel_type', 'Вид палива', 'Газ / бензин', 'gas'),
      p('transmission_type', 'Коробка передач', 'Механічна', '545'),
      p('car_body', 'Тип кузова', 'Седан', 'sedan'),
      p('sale_terms', 'Умови продажу', 'Звичайний продаж, Можливий обмін', ['regular_sale', 'possible_exchange']),
      p('cleared_customs', 'Розмитнена', 'Так', 'yes'),
      p('car_from', 'Країна, з якої пригнали', 'США', 'usa'),
      p('vin_number', 'VIN-код', '380963392446', '380963392446'),
      p('license_plate', 'Державний номер', '0963392446', '0963392446'),
      p('exterior_condition', 'Зовнішній стан', 'Дрібні подряпини', 'minor_scratches'),
      p('condition', 'Технічний стан', 'Після ДТП', ['after-an-accident']),
    ],
  }),
  // 2: organic, business seller with credit / installments.
  base(900000003, 'kia-sorento-2009-dizel', {
    title: 'Kia Sorento 2009 дизель автомат',
    description: 'Авто в наявності на майданчику. Кредит, розстрочка.',
    category: { id: 1037, type: 'automotive' },
    isBusiness: true,
    createdTime: '2026-12-01T09:50:00+02:00',
    price: price(9900, 'USD', false),
    photos: photos('cccc', 3),
    location: loc('Солоницівка', 401, 'solonitsevka'),
    user: user(11110003),
    params: [
      p('model', 'Модель', 'Sorento', 'sorento'),
      p('motor_year', 'Рік випуску', '2009', '2009'),
      p('motor_mileage_thou', 'Пробіг', '210 тис.км.', '210'),
      p('motor_engine_size_litre', "Об'єм двигуна", '2.50 л.', '2.5'),
      p('fuel_type', 'Вид палива', 'Дизель', '543'),
      p('transmission_type', 'Коробка передач', 'Автоматична', '546'),
      p('car_body', 'Тип кузова', 'Позашляховик / Кроссовер', 'off-road-vehicle'),
      p('sale_terms', 'Умови продажу', 'Кредит, Розстрочка', ['credit', 'installments']),
      p('cleared_customs', 'Розмитнена', 'Так', 'yes'),
      p('exterior_condition', 'Зовнішній стан', 'Професійно відремонтовано', 'professionally_fixed'),
      p('condition', 'Технічний стан', 'Сервісна книжка', ['service-book']),
    ],
  }),
  // 3: organic, VAZ not cleared through customs -> skipped.
  base(900000004, 'vaz-2107-1995', {
    title: 'ВАЗ 2107 1995',
    description: 'Без розмитнення.',
    category: { id: 1115, type: 'automotive' },
    isBusiness: false,
    createdTime: '2026-12-01T09:40:00+02:00',
    price: price(900, 'USD', true),
    photos: photos('dddd', 1),
    location: loc('Ізюм', 150, 'izyum'),
    user: user(11110004),
    params: [
      p('model', 'Модель', '2107', '2107'),
      p('motor_year', 'Рік випуску', '1995', '1995'),
      p('motor_mileage_thou', 'Пробіг', '99 тис.км.', '99'),
      p('fuel_type', 'Вид палива', 'Бензин', '542'),
      p('transmission_type', 'Коробка передач', 'Механічна', '545'),
      p('car_body', 'Тип кузова', 'Седан', 'sedan'),
      p('sale_terms', 'Умови продажу', 'Звичайний продаж', ['regular_sale']),
      p('cleared_customs', 'Розмитнена', 'Ні', 'no'),
    ],
  }),
  // 4: organic, model "Інша" -> skipped.
  base(900000005, 'opel-insha-1990', {
    title: 'Opel 1990',
    description: 'Старий опель.',
    category: { id: 1069, type: 'automotive' },
    isBusiness: false,
    createdTime: '2026-12-01T09:30:00+02:00',
    price: price(1200, 'USD', false),
    photos: [],
    location: loc('Лозова', 210, 'lozovaya'),
    user: user(11110005),
    params: [
      p('model', 'Модель', 'Інша', 'drugie'),
      p('motor_year', 'Рік випуску', '1990', '1990'),
      p('cleared_customs', 'Розмитнена', 'Так', 'yes'),
    ],
  }),
  // 5: organic VAZ 2101 (make alias vaz -> vaz-lada), unknown fuel/gearbox codes, condition tags.
  base(900000006, 'vaz-2101-1983', {
    title: 'Терміново!',
    description: 'Продаю як є.',
    category: { id: 1115, type: 'automotive' },
    isBusiness: false,
    createdTime: '2026-12-01T09:20:00+02:00',
    price: price(700, 'USD', false),
    photos: photos('ffff', 1),
    location: loc('Харків', 280, 'kharkov'),
    user: user(11110006),
    params: [
      p('model', 'Модель', '2101', '2101'),
      p('motor_year', 'Рік випуску', '1983', '1983'),
      p('motor_mileage_thou', 'Пробіг', '0 тис.км.', '0'),
      p('motor_engine_size_litre', "Об'єм двигуна", '1.20 л.', '1.2'),
      p('fuel_type', 'Вид палива', 'Гібрид', 'hybrid_x'),
      p('transmission_type', 'Коробка передач', 'Робот', '547'),
      p('car_body', 'Тип кузова', 'Унiверсал', 'estate-car'),
      p('sale_terms', 'Умови продажу', 'Звичайний продаж', ['regular_sale']),
      p('cleared_customs', 'Розмитнена', 'Так', 'yes'),
      p('exterior_condition', 'Зовнішній стан', 'Потрібен значний ремонт', 'major_fixes_needed'),
      p('condition', 'Технічний стан', 'Потребує ремонту двигуна, Потребує кузовного ремонт', [
        'needs_engine_repair',
        'needs_body_repair',
      ]),
    ],
  }),
];

const cat = (id, name, normalizedName, parentId = 108) => ({
  id,
  label: normalizedName,
  parentId,
  name,
  normalizedName,
  path: `transport/legkovye-avtomobili/${normalizedName}`,
  type: 'automotive',
  isLeaf: true,
});

const state = {
  listing: {
    listing: {
      ads,
      metaData: {
        promoted: [0],
        location: { region: 'Харківська область', regionId: 8, city: null, cityId: null, district: null },
        source: { organic: [1, 2, 3, 4, 5], promoted: [0] },
      },
      totalElements: 6,
      totalPages: 1,
      pageNumber: 1,
    },
  },
  categories: {
    list: {
      108: { id: 108, label: 'legkovye-avtomobili', parentId: 1532, name: 'Легкові автомобілі', normalizedName: 'legkovye-avtomobili', path: 'transport/legkovye-avtomobili', type: 'automotive', isLeaf: false },
      1109: cat(1109, 'Volkswagen', 'volkswagen'),
      991: cat(991, 'Daewoo', 'daewoo'),
      1037: cat(1037, 'Kia', 'kia'),
      1115: cat(1115, 'ВАЗ', 'vaz'),
      1069: cat(1069, 'Opel', 'opel'),
    },
  },
};

const html = `<!DOCTYPE html>
<!-- SYNTHETIC fixture built by scripts/build-olx-fixture.mjs from the home probe (2026-12-01); no real personal data. -->
<html lang="uk"><head><meta charset="utf-8"><title>Легкові автомобілі - OLX.ua</title></head>
<body>
<div data-testid="listing-grid">
${ads.map((a) => `<div data-cy="l-card" id="${a.id}"><a href="${a.url.replace('https://www.olx.ua', '')}"><h4>${a.title}</h4></a></div>`).join('\n')}
</div>
<script type="text/javascript">
        window.__PRERENDERED_STATE__ = ${JSON.stringify(JSON.stringify(state))};
        window.__TAURUS__ = {"layout":"default"};
</script>
</body></html>
`;

const out = fileURLToPath(new URL('../__fixtures__/olx-search.html', import.meta.url));
writeFileSync(out, html);
console.log('wrote', out, html.length, 'bytes');
