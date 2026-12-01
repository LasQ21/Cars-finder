# Збирач Cars Finder: встановлення вдома

Збирач — це невелика програма на Node.js. Кожні 60–90 с вона по черзі відкриває
публічні сторінки пошуку **AUTO.RIA**, а потім **OLX** (легкові, Харківська обл.,
до $12 000, сортування за датою), знаходить нові оголошення і надсилає їх у
Worker на Cloudflare. Для нових оголошень AUTO.RIA додатково відкривається
сторінка оголошення (продавець, дилер, пригін, ДТП, VIN); на OLX усе це вже є в
картці пошуку, тож сторінки оголошень OLX не відкриваються. Щохвилини збирач шле
«пульс», тож бот знає, що він живий.

Основний варіант — **домашній MacBook** (розділ 0). Windows, Linux і Android
(Termux) описано нижче.

---

## 0. macOS (MacBook — основний варіант)

### 0.1. Node.js, pnpm і код

```bash
# Homebrew, якщо ще немає: https://brew.sh
brew install node git
corepack enable            # дає команду pnpm
git clone https://github.com/LasQ21/Cars-finder.git ~/Cars-finder
cd ~/Cars-finder
git checkout claude/dreamy-ritchie-714n7j
pnpm install
```

Тека має бути звичайною (наприклад `~/Cars-finder`), не прихованою і не в
`~/Library`.

### 0.2. Cloudflare і `.env`

`pnpm setup:cloudflare -- --users <id1,id2> --dev <id>` (див. `docs/DEPLOY.md`)
сам створить `apps/collector/.env` з правильними `INGEST_URL` та `INGEST_TOKEN`.

Пробний запуск (Ctrl+C — зупинити):

```bash
cd ~/Cars-finder/apps/collector && pnpm start
```

Норма — два рядки `cycle done` (`"source":"autoria"` і `"source":"olx"`)
приблизно раз на хвилину.

### 0.2а. Одноразово наповнити базу цін

Без бази цін бот не може порахувати ринкову ціну, тому перші дні знахідок
майже немає. Команда нижче повільно (запит раз на 8 с) прочитає ~2 000
останніх оголошень AUTO.RIA по Харківській обл., ~3 000 по Україні і ~400 з
OLX по Харківській обл. (10 сторінок; якщо OLX увімкнено в `SOURCES`) з тими
самими фільтрами і збереже їх **лише для розрахунку цін** — сповіщень за ними
не буде. Займає ~10 хв; можна перервати Ctrl+C і запустити знову. Якщо один із
сайтів відповість 403, команда пропустить лише його.

```bash
cd ~/Cars-finder/apps/collector && pnpm bootstrap
# менше: pnpm bootstrap -- --kharkiv-pages 10 --ukraine-pages 10 --olx-pages 5
# без OLX: pnpm bootstrap -- --olx-pages 0
```

### 0.2б. OLX: як вимкнути і що робити з 403

OLX увімкнено за замовчуванням (`SOURCES=autoria,olx`). Він працює лише з
домашнього (українського) інтернету — сервери в дата-центрах OLX блокує.

- **Вимкнути OLX** — додати в `apps/collector/.env` рядок `SOURCES=autoria` і
  перезапустити збирач (розділ 0.7). Увімкнути назад — прибрати рядок.
- **У лозі `site asked us to slow down` з `"source":"olx"`** — OLX відповів
  403/429. Збирач сам робить паузу для OLX (1 → 2 → 4 … до 30 хв), а AUTO.RIA
  при цьому працює як звичайно. Якщо 403 від OLX не зникає годинами:
  1. відкрийте в браузері на цьому ж Mac
     https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/ — якщо сайт
     показує перевірку «я не робот» або не відкривається, збирач теж не зможе
     (обходити захист ми не будемо);
  2. вимкніть OLX (`SOURCES=autoria`) і повідомте розробнику.
- **`search page parse failed` з `"source":"olx"`** — OLX змінив сторінку,
  потрібне оновлення парсера; AUTO.RIA від цього не страждає.
- Нерозмитнені авто, оголошення з ціною не в доларах і з моделлю «Інша» з OLX
  не надсилаються (у лозі `cycle done` вони в полі `skipped`).
- Стан OLX зберігається окремо — у `state/olx.json`. Перший запуск OLX, як і
  AUTO.RIA, бере лише першу сторінку (історію не надсилає).
- Свій пошук OLX (інша область/ціна) можна вставити з браузера:
  `OLX_SEARCH_URL=...` у `.env` (обов'язково з сортуванням «Найновіші»).

### 0.3. Автозапуск (LaunchAgent)

```bash
bash ~/Cars-finder/apps/collector/deploy/macos/install-launchd.sh
```

Збирач стартує одразу, після кожного входу в систему і перезапускається, якщо
впав. Видалити: той самий скрипт з `--uninstall`.

LaunchAgent працює, коли користувач **увійшов у систему**. Після
перезавантаження Mac треба один раз увійти (або увімкнути автоматичний вхід:
Системні параметри → Користувачі та групи; з FileVault він недоступний).

### 0.4. Щоб MacBook не засинав

```bash
sudo pmset -c sleep 0 disksleep 0 displaysleep 10   # від мережі: не спати, екран гасне
```

Системні параметри → Акумулятор → Параметри → **«Не переходити в режим сну
автоматично, коли дисплей вимкнено»** (від мережі) — увімкнути.

Закрита кришка = сон. Варіанти: тримати кришку відкритою (екран погасне сам),
або вимкнути сон повністю, навіть із закритою кришкою:

```bash
sudo pmset -a disablesleep 1     # повернути: sudo pmset -a disablesleep 0
```

(з закритою кришкою MacBook гріється сильніше — краще не накривати ним нічого).

### 0.5. Відключення світла

MacBook працює від батареї, а **роутер — ні**: без живлення роутера немає
інтернету. Допоможе маленький DC-ДБЖ для роутера або павербанк з кабелем
12 В. Збирач сам «наздожене» пропущене, коли інтернет повернеться.

### 0.6. Перевірка

- У боті `/status` — час останнього пульсу.
- Лог: `tail -f ~/Cars-finder/apps/collector/logs/collector.log`
  (значення повідомлень — у розділі 1.10).
- Стан служби: `launchctl print gui/$(id -u)/ua.carsfinder.collector | grep -E 'state|pid'`.

### 0.7. Оновлення

```bash
cd ~/Cars-finder && git pull && pnpm install
launchctl kickstart -k gui/$(id -u)/ua.carsfinder.collector
```

---

## 1. Windows

### 1.1. Встановити Node.js 20+ і Git

Відкрийте **PowerShell** і виконайте:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

Закрийте й знову відкрийте PowerShell, перевірте:

```powershell
node -v    # має бути v20.12 або новіша (v22 LTS — добре)
git --version
```

> Якщо `winget` немає — завантажте інсталятори з nodejs.org (LTS) і git-scm.com.

### 1.2. pnpm і код

```powershell
npm install -g pnpm
cd $HOME
git clone <адреса-репозиторію> Cars-finder
cd Cars-finder
pnpm install
```

### 1.3. Налаштування `.env`

```powershell
cd $HOME\Cars-finder\apps\collector
copy .env.example .env
notepad .env
```

Обов'язково заповніть:

- `INGEST_URL` — адреса Worker, закінчується на `/ingest`;
- `INGEST_TOKEN` — той самий секрет, що й `INGEST_TOKEN` у Worker
  (`wrangler secret put INGEST_TOKEN`).

Решту можна не чіпати: значення за замовчуванням уже ввічливі до сайту
(60–90 с між циклами, ≥ 3 с між запитами, пауза до 30 хв при 403/429).
Файл `.env` не потрапляє в git — не пересилайте його у месенджерах.

### 1.4. Пробний запуск

```powershell
cd $HOME\Cars-finder\apps\collector
pnpm start
```

За хвилину в консолі має з'явитися `cycle done {"pages":1,"cards":20,...}`.
Перший запуск лише запам'ятовує першу сторінку (історію не гортає), далі
надсилає тільки нове. Зупинка — `Ctrl+C`.

### 1.5. Автозапуск через Планувальник завдань (рекомендовано)

Без додаткових програм. Завдання стартує **при ввімкненні ноутбука, навіть до
входу в систему**, працює від батареї і перезапускає збирач, якщо той впав.

PowerShell **від імені адміністратора**:

```powershell
cd $HOME\Cars-finder\apps\collector\deploy\windows
powershell -ExecutionPolicy Bypass -File .\install-task.ps1
```

Що робить скрипт: реєструє завдання `CarsFinderCollector`, яке запускає
`run-collector.cmd` (цикл «запустити → якщо вийшов, почекати 30 с →
запустити знову»). Перевірити: `taskschd.msc` → Бібліотека планувальника →
`CarsFinderCollector` → стан «Виконується».

- Якщо Windows не дозволяє режим «без входу» (буває на деяких облікових
  записах), запустіть скрипт з `-LogonType Interactive` — тоді збирач
  стартує після входу в систему; увімкніть автовхід (`netplwiz` → зняти
  «Вимагати введення імені користувача та пароля»).
- Видалити: `Unregister-ScheduledTask -TaskName CarsFinderCollector -Confirm:$false`.
- Зупинити вручну: `Stop-ScheduledTask -TaskName CarsFinderCollector`
  (і завершити процеси `node.exe`, якщо лишилися).

### 1.6. Альтернатива: pm2

```powershell
npm install -g pm2 pm2-windows-startup
cd $HOME\Cars-finder\apps\collector
pm2 start deploy\ecosystem.config.cjs
pm2 save
pm2-startup install
```

`pm2 status` — стан, `pm2 restart cars-collector` — перезапуск. pm2
стартує після входу користувача в Windows (не до нього) — тому Планувальник
надійніший.

### 1.7. Налаштування живлення ноутбука

Ноутбук не повинен засинати. PowerShell від адміністратора:

```powershell
# Від мережі: ніколи не засинати і не гібернувати
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
# Від батареї (під час відключень світла) — теж не засинати
powercfg /change standby-timeout-dc 0
powercfg /change hibernate-timeout-dc 0
# Закриття кришки: нічого не робити (від мережі й від батареї)
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Вимикати екран можна (`powercfg /change monitor-timeout-ac 5`) — це не заважає.
При критичному заряді Windows сама загібернує ноутбук — це нормально, після
появи світла збирач продовжить.

Також:

- **Wi-Fi**: Диспетчер пристроїв → Мережні адаптери → ваш Wi-Fi → Властивості →
  Керування живленням → зняти «Дозволити вимкнення цього пристрою для економії
  енергії». Краще — підключити ноутбук до роутера кабелем.
- **Windows Update**: Параметри → Windows Update → Додаткові параметри →
  **Період активності** (наприклад 08:00–02:00), увімкнути «Сповіщати, коли
  потрібен перезапуск». Повністю вимкнути автоперезапуск у Windows Home не
  вийде, але після перезапуску завдання з п. 1.5 саме підніме збирач, а сам
  збирач «наздожене» пропущене.

### 1.8. Відключення світла

- Ноутбук працює від батареї, але **роутер (і оптичний термінал, якщо є) теж
  потребує живлення**. Без нього немає інтернету. Рекомендація: міні-ДБЖ для
  роутера (DC UPS 12 В/9 В) або павербанк з кабелем-тригером 12 В під роз'єм
  роутера. Перевірте, яку напругу пише наклейка на блоці живлення роутера.
- Запасний варіант: точка доступу з телефону (мобільний інтернет) — ноутбук
  підключиться до неї, збирач продовжить сам.
- Якщо інтернету немає, збирач не падає: пачки оголошень складаються на диск
  (`state\outbox\`) і відправляються, щойно зв'язок повернеться. Після простою
  він переглядає до 5 сторінок назад (≈ 100 оголошень; у Харкові це кілька
  годин публікацій), щоб нічого не пропустити.

### 1.9. Сон, гібернація, втрата мережі — що робить збирач

- Після пробудження ноутбука збирач продовжує в межах ~5 с (паузи рахуються і
  за системним годинником, тож «завислих» таймерів немає), у лозі буде
  `resumed after a long pause`.
- Якщо мережа ще не піднялася, перший запит отримає помилку мережі; збирач
  повторить через 20 с, а не через півтори хвилини.
- Кожен запит має жорсткий таймаут 20 с — «мертві» з'єднання після сну не
  вішають цикл.
- Стан (які оголошення вже бачили) зберігається у `state\autoria.json` і
  `state\olx.json` після кожного циклу атомарно; пошкоджений файл (наприклад,
  при різкому вимкненні)
  відкладається вбік і збирач починає з чистого аркуша.

### 1.10. Як перевірити, що все працює

1. **Бот**: команда `/status` — показує час останнього пульсу збирача і
   скільки оголошень прийшло за добу. Якщо пульсу немає > 20 хв, бот сам
   напише розробнику «збирач мовчить».
2. **Лог**: `apps\collector\logs\collector.log` (ротація по 5 МБ, зберігаються
   ще 3 старі файли `collector.1.log`…). Дивитися наживо:

   ```powershell
   Get-Content $HOME\Cars-finder\apps\collector\logs\collector.log -Wait -Tail 30
   ```

   Норма: рядки `cycle done` кожні 1–1,5 хв. Тривожні ознаки:
   - `site asked us to slow down` — сайт (див. поле `source`) відповів
     403/429, збирач чекає для цього сайту (1 → 2 → 4 … до 30 хв), інший сайт
     працює далі. Нічого робити не треба; якщо повторюється годинами —
     повідомте розробнику (для OLX див. розділ 0.2б).
   - `search page parse failed - site markup changed?` — сайт змінив
     верстку, потрібне оновлення парсера.
   - `ingest: unauthorized` — неправильний `INGEST_TOKEN` у `.env`.
   - `batch buffered on disk` — немає зв'язку з Worker, дані чекають у черзі.
3. **Аварійні падіння**: `apps\collector\logs\crash.log`.

### 1.11. Оновлення

```powershell
cd $HOME\Cars-finder
git pull
pnpm install
Stop-ScheduledTask -TaskName CarsFinderCollector
Get-Process node -ErrorAction SilentlyContinue | Stop-Process
Start-ScheduledTask -TaskName CarsFinderCollector
```

(для pm2: `pm2 restart cars-collector`).

---

## 2. Linux (ноутбук / міні-ПК)

```bash
# Node 20+ (наприклад, з nodesource або nvm), git, pnpm
npm install -g pnpm
git clone <адреса-репозиторію> ~/Cars-finder
cd ~/Cars-finder && pnpm install
cd apps/collector && cp .env.example .env && nano .env
pnpm start   # пробний запуск, Ctrl+C
```

**systemd** (рекомендовано): відредагуйте `deploy/linux/cars-collector.service`
(користувач, шляхи, `which node`), потім:

```bash
sudo cp deploy/linux/cars-collector.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cars-collector
journalctl -u cars-collector -f     # лог
```

**pm2**: `pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup`
(виконати команду, яку надрукує `pm2 startup`).

Щоб ноутбук не засинав при закритій кришці: у `/etc/systemd/logind.conf`
`HandleLidSwitch=ignore` і `HandleLidSwitchExternalPower=ignore`, потім
`sudo systemctl restart systemd-logind`; заборонити сон:
`sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.

---

## 3. Android через Termux (запасний варіант)

1. Встановіть **Termux** і **Termux:Boot** з F-Droid (не з Google Play).
   Один раз відкрийте Termux:Boot.
2. У налаштуваннях Android вимкніть оптимізацію батареї для Termux і
   Termux:Boot.
3. У Termux:

   ```sh
   pkg install nodejs-lts git
   npm install -g pnpm
   git clone <адреса-репозиторію> ~/Cars-finder
   cd ~/Cars-finder && pnpm install
   cd apps/collector && cp .env.example .env && nano .env
   mkdir -p ~/.termux/boot
   cp deploy/termux/cars-collector.sh ~/.termux/boot/
   chmod +x ~/.termux/boot/cars-collector.sh
   ```

4. Перезавантажте телефон — збирач стартує сам (`termux-wake-lock` не дає
   процесору заснути). Лог: `~/Cars-finder/apps/collector/logs/collector.log`.
   Телефон тримайте на зарядці.
