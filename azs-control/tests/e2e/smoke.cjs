// E2E: нағыз браузерде интерфейсті бастан-аяқ тексеру.
// Алдын ала: node tests/e2e/mock-supabase.mjs  және  next start -p 3100 (мок URL-мен жиналған)
const { chromium } = require('playwright')
const fs = require('node:fs')
const OFFLINE = !!process.env.OFFLINE
const BASE = process.env.BASE || (OFFLINE ? 'file://' + require('node:path').resolve(__dirname, '../../dist-offline/AZS-CONTROL.html') + '#' : 'http://localhost:3100')
const SHOTS = process.env.SHOTS || '/tmp'

let failed = 0
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failed++ }
const nb = (s) => s.replace(/ /g, ' ')

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()) })

  const body = async () => { if (OFFLINE) await page.waitForTimeout(600); return nb(await page.locator('body').innerText()) }
  const go = async (p) => { await page.goto(BASE + p); await page.waitForLoadState('networkidle'); if (OFFLINE) await page.waitForTimeout(700) }

  // ---------- 1. Кіру ----------
  await go('/')
  if (OFFLINE) await page.getByLabel('Логин').waitFor({ timeout: 90000 })
  ok(page.url().includes('/login'), 'кірмеген адам кіру бетіне бағытталады')
  if (OFFLINE) {
    await page.getByLabel('Логин').fill('admin')
    await page.getByLabel('Құпиясөз', { exact: true }).fill('secret123')
    await page.getByLabel('Құпиясөзді қайталаңыз').fill('secret123')
    await page.getByRole('button', { name: 'Жүйені бастау' }).click()
    await page.getByText('Бүгінгі жалпы сатылым').waitFor()
    ok(true, 'алғашқы іске қосу: иесі логин мен құпиясөз құрды')
    await page.getByRole('button', { name: 'Шығу' }).click()
    await page.getByLabel('Логин').waitFor()
  }
  ok((await body()).includes('Тіркелу жоқ') || OFFLINE, 'кіру бетінде ашық тіркелу жоқ, мәтін қазақша')
  await page.getByLabel('Логин').fill('admin')
  await page.getByLabel('Құпиясөз').fill('wrong')
  await page.getByRole('button', { name: 'Кіру' }).click()
  await page.getByText('Логин немесе құпиясөз қате').first().waitFor()
  ok(true, 'қате құпиясөзде қазақша қате хабарлама шығады')
  await page.getByLabel('Құпиясөз').fill('secret123')
  await page.getByRole('button', { name: 'Кіру' }).click()
  if (!OFFLINE) await page.waitForURL(BASE + '/')
  await page.getByText('Бүгінгі жалпы сатылым').first().waitFor()
  ok(true, 'дұрыс логинмен басты бет ашылды')

  // ---------- 2. Бағалар ----------
  await go('/settings')
  const rows = page.locator('table').first().locator('tbody tr')
  const prices = { 'АИ-92 бензині': '250', 'Дизель отыны': '400', 'Автокөлік газы': '100' }
  for (const [name, price] of Object.entries(prices)) {
    const r = rows.filter({ hasText: name })
    await r.locator('input').first().fill(price)
    await r.getByRole('button', { name: 'Сақтау' }).click()
    await page.getByText(`${name}: сақталды`).first().waitFor()
  }
  ok(true, 'үш жанармайдың бағасы өзгертіліп сақталды')

  // ---------- 3. Бастапқы қалдық ----------
  await go('/inventory')
  const setOpening = async (name, qty, cost) => {
    const card = page.locator('section', { hasText: name }).filter({ has: page.getByRole('button', { name: 'Бастапқы қалдық' }) }).first()
    await card.getByRole('button', { name: 'Бастапқы қалдық' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('Бастапқы қалдық, литр').fill(qty)
    await dlg.getByLabel(/өзіндік құны/).fill(cost)
    await dlg.getByRole('button', { name: 'Сақтау' }).click()
    await page.getByText('Бастапқы қалдық сақталды').first().waitFor()
    await dlg.waitFor({ state: 'detached' })
  }
  await setOpening('АИ-92 бензині', '1000', '200')
  await setOpening('Дизель отыны', '500', '250')
  await setOpening('Автокөлік газы', '300', '60')
  ok((await body()).includes('1 000 л'), 'бастапқы қалдық қоймада көрінеді')

  // ---------- 4. Жанармай сатып алу ----------
  await go('/purchases')
  await page.getByLabel('Келген көлем, литр').fill('1000')
  await page.getByLabel('Сатып алу бағасы, ₸/л').fill('220')
  await page.getByLabel('Жеткізуші').fill('Жеткізуші ЖШС')
  await page.getByRole('button', { name: 'Тіркеу' }).click()
  await page.getByText('Сатып алу тіркелді, қойма жаңартылды').first().waitFor()
  ok((await body()).includes('220 000 ₸'), 'сатып алу тіркелді: 1000 л × 220 = 220 000 ₸')
  await go('/inventory')
  ok((await body()).includes('2 000 л'), 'сатып алудан кейін АИ-92 қалдығы 2 000 л болды')

  // ---------- 5. Сатылым (көп төлем түрі, қарыз) ----------
  await go('/sales')
  await page.getByRole('button', { name: '+ Жаңа сатылым' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Сатылған литр саны').fill('100')
  ok(nb(await dlg.innerText()).includes('25 000 ₸'), 'форма сомасын автоматты есептейді: 100 л × 250 ₸ = 25 000 ₸')
  // сомалар
  const payInputs = dlg.locator('input[placeholder="0"]')
  await dlg.getByRole('button', { name: 'Бәрі қолма-қол' }).click()
  await dlg.getByLabel(/^Қолма-қол ақша, ₸/).fill('10000')
  await dlg.getByLabel(/^Kaspi \/ банк картасы, ₸/).fill('5000')
  await dlg.getByLabel(/^Қарызға сату, ₸/).fill('10000')
  await dlg.getByLabel(/Сатып алушының аты-жөні/).fill('Нұрлан Серікұлы')
  await dlg.getByLabel('Телефон (міндетті емес)').fill('+7 701 123 45 67')
  await dlg.getByLabel('Көлік нөмірі (міндетті емес)').fill('123 ABC 02')
  await page.screenshot({ path: `${SHOTS}/sale-form.png` })
  await dlg.getByRole('button', { name: 'Сақтау', exact: true }).click()
  await page.getByText('Сатылым сақталды').first().waitFor()
  await dlg.waitFor({ state: 'detached' })
  const salesText = await body()
  ok(salesText.includes('25 000 ₸') && salesText.includes('Нұрлан Серікұлы'), 'сатылым тізімде көрінеді')
  ok(salesText.includes('Қарызға сату: 10 000 ₸') && salesText.includes('Kaspi / банк картасы: 5 000 ₸'), 'көп төлем түрі бөлек көрсетіледі')

  // төлем сомасы сәйкес емес болса сақтау батырмасы өшірулі
  await page.getByRole('button', { name: '+ Жаңа сатылым' }).click()
  await dlg.getByLabel('Сатылған литр саны').fill('10')
  await dlg.getByLabel(/^Қолма-қол ақша, ₸/).fill('100')
  ok(await dlg.getByRole('button', { name: 'Сақтау', exact: true }).isDisabled(), 'төлем жалпы сомаға тең болмаса «Сақтау» өшірулі')
  await page.keyboard.press('Escape')

  // ---------- 6. Қарыздар: іздеу, карточка, өтеу ----------
  await go('/debts')
  await page.getByPlaceholder(/Іздеу/).fill('нұрл')
  ok((await body()).includes('Нұрлан Серікұлы'), 'іздеу: «нұрл» → Нұрлан Серікұлы табылды')
  await page.getByPlaceholder(/Іздеу/).fill('701 123')
  ok((await body()).includes('Нұрлан Серікұлы'), 'іздеу: телефон бойынша табылды')
  await page.getByPlaceholder(/Іздеу/).fill('123abc')
  ok((await body()).includes('Нұрлан Серікұлы'), 'іздеу: көлік нөмірі бойынша табылды')
  await page.getByPlaceholder(/Іздеу/).fill('жоқадам')
  ok((await body()).includes('ешкім табылмады'), 'іздеу: табылмаса қазақша хабарлама')
  await page.getByPlaceholder(/Іздеу/).fill('')
  await page.getByRole('link', { name: 'Нұрлан Серікұлы' }).click()
  await page.getByText('Қарыз және төлем тарихы').first().waitFor()
  ok((await body()).includes('10 000 ₸'), 'карточкада қарыз 10 000 ₸ көрінеді')
  await page.getByRole('button', { name: 'Қарызды өтеу' }).click()
  const pd = page.getByRole('dialog')
  await pd.getByRole('button', { name: 'Жартылай төлеу' }).click()
  await pd.getByLabel('Төлем сомасы, ₸').fill('3000')
  ok(nb(await pd.innerText()).includes('7 000 ₸'), 'жартылай төлемде қалған қарыз алдын ала көрінеді: 7 000 ₸')
  await pd.getByLabel('Төлем түрі').selectOption('card')
  await pd.getByRole('button', { name: 'Төлемді қабылдау' }).click()
  await page.getByText('Төлем қабылданды').first().waitFor()
  await pd.waitFor({ state: 'detached' })
  await page.waitForTimeout(400)
  const card = await body()
  ok(card.includes('7 000 ₸') && card.includes('Жартылай төленген'), 'төлемнен кейін қалған қарыз 7 000 ₸, жағдайы «Жартылай төленген»')
  await page.screenshot({ path: `${SHOTS}/customer-card.png`, fullPage: true })

  // PDF және Excel жүктеу (карточка)
  const [dlPdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()])
  const pdfPath = `${SHOTS}/${dlPdf.suggestedFilename().replace(/[^\wа-яәғқңөұүһі.\-]/gi, '_')}`
  await dlPdf.saveAs(pdfPath)
  ok(fs.statSync(pdfPath).size > 5000 && fs.readFileSync(pdfPath).subarray(0, 4).toString() === '%PDF', 'қарыз тарихы PDF болып жүктелді')
  const [dlXls] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()])
  const xlsPath = `${SHOTS}/customer.xlsx`
  await dlXls.saveAs(xlsPath)
  ok(fs.statSync(xlsPath).size > 2000, 'қарыз тарихы Excel болып жүктелді')

  // ---------- 7. Шығын ----------
  await go('/expenses')
  await page.getByRole('button', { name: '+ Жаңа шығын' }).click()
  const ed = page.getByRole('dialog')
  await ed.getByLabel('Шығынның атауы').fill('Оператор жалақысы')
  await ed.getByLabel('Сомасы, ₸').fill('5000')
  await ed.getByLabel('Санаты').selectOption('salary')
  await ed.getByRole('button', { name: 'Сақтау' }).click()
  await page.getByText('Шығын сақталды').first().waitFor()
  await page.waitForTimeout(300)
  ok((await body()).includes('Оператор жалақысы'), 'шығын сақталды және тізімде көрінеді')

  // ---------- 8. Басты бет цифрлары ----------
  await go('/')
  await page.getByText('Бүгінгі жалпы сатылым').first().waitFor()
  await page.waitForTimeout(800)
  const dash = await body()
  ok(dash.includes('25 000 ₸'), 'басты бет: бүгінгі жалпы сатылым 25 000 ₸')
  ok(dash.includes('10 000 ₸'), 'басты бет: қолма-қол ақша 10 000 ₸')
  ok(dash.includes('7 000 ₸'), 'басты бет: барлық қарыз 7 000 ₸ (10 000 − 3 000)')
  ok(dash.includes('1 900 л') || dash.includes('2 700 л'), 'басты бет: қойма қалдығы сатылымнан кейін азайды')
  await page.screenshot({ path: `${SHOTS}/dashboard-desktop.png`, fullPage: true })

  // ---------- 9. Есептер ----------
  for (const [path, needle] of [['/reports/daily', 'Күндік есеп'], ['/reports/monthly', 'Айлық есеп'], ['/reports/yearly', 'Жылдық есеп'], ['/finance', 'Қаржылық есеп'], ['/income', 'Кірістер'], ['/oils', 'Автомайлар'], ['/dispensers', 'Колонкалар']]) {
    await go(path)
    await page.waitForTimeout(500)
    const t = await body()
    ok(t.includes(needle) && !/Жүктелуде|Қате/.test(t.replace('Қателер', '')), `${path} беті дұрыс ашылады`)
  }
  await go('/reports/daily')
  await page.waitForTimeout(500)
  const daily = await body()
  // жалпы пайда: 25 000 − 100×210 (орташа өзіндік құн) = 4 000 ; таза: 4 000 − 5 000 = −1 000
  ok(daily.includes('4 000 ₸'), 'күндік есеп: жалпы пайда 4 000 ₸ (25 000 − 100 л × 210 ₸)')
  ok(daily.includes('−1 000 ₸'), 'күндік есеп: таза пайда −1 000 ₸ (4 000 − 5 000 шығын)')
  const [d1] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()])
  const dp = `${SHOTS}/daily.pdf`; await d1.saveAs(dp)
  ok(fs.readFileSync(dp).subarray(0, 4).toString() === '%PDF', 'күндік есеп PDF жүктелді')
  await page.screenshot({ path: `${SHOTS}/daily-report.png`, fullPage: true })
  await go('/reports/yearly')
  await page.waitForTimeout(600)
  const [d2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()])
  const xp = `${SHOTS}/yearly.xlsx`; await d2.saveAs(xp)
  ok(fs.statSync(xp).size > 3000, 'жылдық есеп Excel жүктелді')
  await page.screenshot({ path: `${SHOTS}/yearly-report.png`, fullPage: true })

  // ---------- 10. Сатылымды өзгерту және жою ----------
  await go('/sales')
  // 10.1 қарызы төленіп қойған сатылымды «қарызсыз» етуге болмайды (тұтастық қорғанысы)
  await page.getByLabel('Өзгерту').first().click()
  const ee = page.getByRole('dialog')
  await ee.getByLabel('Сатылған литр саны').fill('50')
  await ee.getByLabel(/^Қолма-қол ақша, ₸/).fill('7500')
  await ee.getByLabel(/^Kaspi \/ банк картасы, ₸/).fill('5000')
  await ee.getByLabel(/^Қарызға сату, ₸/).fill('0')
  await ee.getByRole('button', { name: 'Өзгерісті сақтау' }).click()
  await page.getByText('артық болып кетеді').first().waitFor()
  ok(true, 'төленген қарызды жоятын өзгерту жүйемен тоқтатылды (қазақша қате)')
  await page.waitForTimeout(300)
  // 10.2 дұрыс өзгерту
  await ee.getByLabel(/^Қолма-қол ақша, ₸/).fill('2500')
  await ee.getByLabel(/^Kaspi \/ банк картасы, ₸/).fill('0')
  await ee.getByLabel(/^Қарызға сату, ₸/).fill('10000')
  await ee.getByRole('button', { name: 'Өзгерісті сақтау' }).click()
  await page.getByText('Сатылым өзгертілді').first().waitFor()
  await ee.waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  ok((await body()).includes('12 500 ₸'), 'сатылым өзгертілді: 50 л × 250 = 12 500 ₸')
  await go('/inventory')
  ok((await body()).includes('1 950 л'), 'өзгертуден кейін қойма қайта есептелді: 2 000 − 50 = 1 950 л')
  await go('/debts')
  await page.waitForTimeout(300)
  ok((await body()).includes('7 000 ₸'), 'қарыз 7 000 ₸ күйінде қалды')
  await go('/sales')
  await page.getByLabel('Жою').first().click()
  await page.getByRole('button', { name: 'Иә, жою' }).click()
  await page.getByText('артық болып кетеді').first().waitFor()
  ok(true, 'төлем жасалған қарыздың сатылымын жоюға болмайды')
  await page.keyboard.press('Escape')

  // ---------- 11. Мобильді көрініс ----------
  let m, mctx
  if (OFFLINE) {
    // деректер сақталуы: бетті қайта жүктеу
    await page.goto(BASE + '/'); await page.reload(); await page.waitForTimeout(1500)
    await page.getByText('Бүгінгі жалпы сатылым').first().waitFor({ timeout: 90000 })
    await page.waitForTimeout(800)
    ok((await body()).includes('7 000 ₸'), 'бетті қайта жүктегенде деректер сақталды (қарыз 7 000 ₸)')
    // деректерді басқа құрылғыға көшіру
    await go('/settings')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'JSON көшірме' }).click()])
    const jp = `${SHOTS}/backup.json`; await dl.saveAs(jp)
    const backup = JSON.parse(fs.readFileSync(jp, 'utf8'))
    ok(backup.sales.length >= 1 && backup.customers.length === 1, 'JSON көшірме жүктелді: сатылым және клиент бар')
    mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    m = await mctx.newPage()
    m.on('dialog', (d) => d.accept())
    m.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message))
    await m.goto(BASE + '/'); await m.getByLabel('Логин').waitFor({ timeout: 90000 })
    await m.getByLabel('Логин').fill('Ержан'); await m.getByLabel('Құпиясөз', { exact: true }).fill('another-pass1'); await m.getByLabel('Құпиясөзді қайталаңыз').fill('another-pass1')
    await m.getByRole('button', { name: 'Жүйені бастау' }).click()
    await m.getByText('Бүгінгі жалпы сатылым').first().waitFor()
    ok(!(await m.locator('body').innerText()).includes('7 000'), 'жаңа құрылғыда бастапқыда деректер жоқ')
    await m.goto(BASE + '/settings'); await m.waitForTimeout(800)
    await m.locator('input[type=file]').setInputFiles(jp)
    await m.getByText('Бүгінгі жалпы сатылым').first().waitFor({ timeout: 90000 }).catch(() => {})
    await m.waitForTimeout(2500)
    await m.goto(BASE + '/'); await m.getByText('Бүгінгі жалпы сатылым').first().waitFor({ timeout: 90000 }); await m.waitForTimeout(2500)
    ok(nb(await m.locator('body').innerText()).includes('7 000 ₸'), 'көшірме жаңа құрылғыға импортталды: қарыз 7 000 ₸ көрінеді')
  } else {
    mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mctx.addCookies(await ctx.cookies())
    m = await mctx.newPage()
    await m.goto(BASE + '/'); await m.waitForLoadState('networkidle')
  }
  await m.waitForTimeout(800)
  await m.screenshot({ path: `${SHOTS}/dashboard-mobile.png`, fullPage: true })
  await m.getByLabel('Мәзір').click()
  await m.getByRole('link', { name: 'Жанармай қоймасы' }).waitFor()
  await m.screenshot({ path: `${SHOTS}/menu-mobile.png` })
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
  ok(!overflow, 'мобильдіде көлденең жылжу жоқ (басты бет)')
  await m.keyboard.press('Escape')

  ok(errors.length === 0, 'браузер консолінде қате жоқ' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''))
  await browser.close()
  console.log(failed ? `\n${failed} ТЕСТ ӨТПЕДІ` : '\nБАРЛЫҒЫ ӨТТІ')
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('СЦЕНАРИЙ ҚАТЕСІ:', e); process.exit(2) })
