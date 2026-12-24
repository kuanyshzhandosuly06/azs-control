// Бұлттық нұсқаны нағыз Supabase жобасында тексеру: кіру, ауысым сақтау, екінші құрылғыдан көру
const { chromium } = require('playwright')
const path = require('node:path')
const BASE = process.env.BASE || ('file://' + path.resolve(__dirname, '../../dist-cloud-pwa/index.html') + '#')
const LOGIN = process.env.AZS_LOGIN, PW = process.env.AZS_PW
let failed = 0
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++ }
const nb = (s) => s.replace(/ /g, ' ')

async function login(page) {
  await page.goto(BASE + '/login'); await page.waitForLoadState('networkidle')
  await page.getByLabel('Логин').fill(LOGIN); await page.getByLabel('Құпиясөз').fill(PW)
  await page.getByRole('button', { name: 'Кіру' }).click()
  await page.getByText('Басты бет').first().waitFor({ timeout: 30000 })
}

;(async () => {
  const browser = await chromium.launch()
  const errors = []
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); return p }
  const a = await mk()
  // қате құпиясөз
  await a.goto(BASE + '/login'); await a.waitForLoadState('networkidle')
  await a.getByLabel('Логин').fill(LOGIN); await a.getByLabel('Құпиясөз').fill('qate-parol-123')
  await a.getByRole('button', { name: 'Кіру' }).click(); await a.waitForTimeout(2500)
  ok(!(await a.locator('body').innerText()).includes('Басты бет') || (await a.url()).includes('login'), 'қате құпиясөзбен кіруге болмайды')
  await login(a)
  await a.waitForTimeout(3000)
  ok(nb(await a.locator('body').innerText()).toLowerCase().includes('ортақ касса'), 'кіргеннен кейін басты бет ашылды (бұлттан деректер келді)')

  await a.goto(BASE + '/sales'); await a.waitForLoadState('networkidle'); await a.waitForTimeout(1500)
  await a.getByRole('button', { name: '+ Жаңа ауысым' }).click(); await a.waitForTimeout(500)
  const ends = a.locator('input[aria-label$="бүгінгі цифр"]')
  const n = await ends.count(); ok(n === 3, 'бұлттағы базада 3 колонка бар')
  for (let i = 0; i < n; i++) {
    const sin = ends.nth(i).locator('xpath=ancestor::div[contains(@class,"rounded-xl")][1]//input').first()
    let sv = await sin.inputValue(); if (sv === '') { await sin.fill('0'); sv = '0' }
    await ends.nth(i).fill(String(Number(sv) + 10))
  }
  const price = a.locator('input[aria-label$="бағасы"]')
  for (let i = 0; i < await price.count(); i++) if ((await price.nth(i).inputValue()) === '') await price.nth(i).fill('300')
  await a.getByLabel('Kaspi Gold сомасы').fill('1000')
  await a.getByLabel('Қарыз сомасы', { exact: true }).fill('500')
  await a.getByLabel('Қайтарылған қарыздың жалпы сомасы').fill('200')
  await a.getByRole('button', { name: 'Ауысымды сақтау' }).click()
  await a.getByText('Ауысым есебі сақталды').first().waitFor({ timeout: 30000 }).catch(async (e) => { console.log('SAVE FAIL PAGE:', (await a.locator('body').innerText()).replace(/\n+/g, ' | ').slice(-900)); throw e })
  await a.waitForTimeout(1500)
  ok((await a.locator('body').innerText()).toLowerCase().includes('сақталған есептері'), 'ауысым бұлтқа сақталды және тізімде көрінеді')

  // екінші құрылғы (жаңа браузер сессиясы): дәл сол деректі көреді
  const b = await mk()
  await login(b)
  await b.goto(BASE + '/sales'); await b.waitForLoadState('networkidle')
  await b.waitForFunction(() => document.body.innerText.toLowerCase().includes('сақталған есептері'), null, { timeout: 25000 }).catch(() => {})
  const bt = (await b.locator('body').innerText()).toLowerCase()
  if (!(bt.includes('сақталған есептері') && bt.includes('1-ауысым'))) console.log('B:', bt.replace(/\n+/g, ' | ').slice(0, 700))
  ok(bt.includes('сақталған есептері') && bt.includes('1-ауысым'), 'екінші құрылғыда сол ауысым көрінеді (ортақ база)')
  // бет жаңартылғанда кіру сақталады
  await b.reload(); await b.waitForLoadState('networkidle'); await b.waitForTimeout(2000)
  ok(!(await b.url()).includes('login') && (await b.locator('body').innerText()).includes('Ауысым'), 'бетті жаңартқанда кіру сақталады')
  ok(errors.length === 0, 'JS қателері жоқ' + (errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''))
  await browser.close()
  console.log(failed ? `ҚАТЕ: ${failed}` : 'БАРЛЫҒЫ ӨТТІ')
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('СЦЕНАРИЙ ҚАТЕСІ:', e.message.split('\n')[0]); process.exit(2) })
