# AZS CONTROL — жанармай құю бекетін басқару жүйесі

Тек бекет иесіне арналған ішкі жүйе (жарнамалық сайт емес). Интерфейс 100% қазақша: ақша — ₸, көлем — л, күн — КК.АА.ЖЖЖЖ.

**Технологиялар:** Next.js 15 · TypeScript · Tailwind CSS · Supabase (Auth, PostgreSQL, RLS) · Recharts · xlsx (Excel) · jsPDF (PDF).

## Құрылым
- `supabase/migrations/0001_init.sql` — барлық кесте, RLS, транзакциялық функциялар, есеп функциялары, бастапқы деректер (АИ-92, дизель, газ; 3 колонка).
- `supabase/migrations/0002_features.sql` — қарыз мерзімі, ауысымдар, күнді жабу, қойма өлшемі, баптаулар, қойма болжамы.
- `0003_debt_batch.sql` — бірнеше адамға қарыз, ортақ касса. `0004_advance.sql` — сдача / артық ақша.
- `0005_day_report.sql`, `0006_day_report_v2.sql` — күндік есеп, аты жазылмаған қарыз. `0007_shift_reports.sql` — бір күнде бірнеше ауысым.
- `0008_shift_cash.sql` — ауысымдағы қарыз қайтарымы, сдача қоры. `0009_unnamed_repay.sql` — аты жазылмаған қайтарым. `0010_handover.sql` — нақты тапсырылған ақша. `0011_import_backup.sql` — көшірмеден толық қалпына келтіру. `0012_lockdown.sql` — қауіпсіздік (Supabase үшін).
- `src/app/(app)/*` — 14 бөлім (басты бет, сатылым, колонкалар, қойма, сатып алу, автомай, кіріс, шығын, қарыздар, қаржылық, күндік/айлық/жылдық есеп, баптаулар).
- `src/lib/calc.ts`, `reports.ts` — тестіленетін таза логика. `export.ts` — Excel/PDF.

## Негізгі қағидалар
- Қаржылық кестелерге клиент тікелей жаза алмайды; тек `create_sale`, `update_sale`, `delete_sale`, `create_purchase`, `create_debt_payment`, `create_expense` т.б. функциялар арқылы. Әр функция бір транзакцияда сатылым, төлем, касса, қойма және қарызды бірге жаңартады.
- **Жалпы пайда** = түсім − сатылған өнімнің өзіндік құны (орташа өлшенген). **Таза пайда** = жалпы пайда + басқа кіріс − шығындар. Жанармай сатып алу шығынға қайта қосылмайды (өзіндік құн арқылы есептеледі).
- Қарыз қайтарымы сатылым емес: тек кассаға түсім.
- Қоймада өнім жетпесе сатылым тоқтатылады (ескертуден кейін қолмен рұқсат беруге болады).
- Төленген қарызы бар сатылымды жоюға/қарызсыз етуге болмайды.

## Орнату
1. [supabase.com](https://supabase.com) жобасын құрыңыз. **Authentication → Providers → Email → «Allow new users to sign up» өшіріңіз** (ашық тіркелу болмауы үшін).
2. SQL Editor-де алдымен `supabase/migrations/0001_init.sql`, содан кейін `0002` … `0012` файлдарын нөмір ретімен орындаңыз.
3. `.env.example` → `.env.local` көшіріп, URL мен anon key енгізіңіз.
4. Иесін құрыңыз (бір рет): `npm i && npm run create-owner` (`.env.local`-дағы `SUPABASE_SERVICE_ROLE_KEY`, `OWNER_LOGIN`, `OWNER_PASSWORD` қолданылады; скрипт үшін `node --env-file=.env.local scripts/create-owner.mjs`). Тек бірінші аккаунт OWNER болады.
5. `npm run dev` → http://localhost:3000. «Баптаулар» бетінде бағаларды, «Жанармай қоймасы» бетінде бастапқы қалдықты енгізіңіз.

## GitHub және Vercel
1. Репозиторийді GitHub-қа жіберіңіз. Vercel-де «Import Project» → **Root Directory: `azs-control`**.
2. Environment Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Service role key-ді Vercel-ге **қоспаңыз**.
3. Deploy.

## Тестілеу
- `npm test` — PGlite-та нақты миграцияны жүргізетін 31 дерекқор тест (сатылым, қойма, қарыз, пайда формуласы, RLS) + 23 логика тест.
- E2E (браузер, Supabase имитациясымен): `node tests/e2e/mock-supabase.mjs`, мок URL-мен `next build && next start -p 3100`, сосын `node tests/e2e/smoke.cjs`.

## Резервтік көшірме
«Баптаулар → Резервтік көшірме»: JSON/Excel. Сонымен қатар Supabase Dashboard → Database → Backups.

## Бұлттық нұсқа (ортақ база)

`AZS_SUPABASE_URL=… AZS_SUPABASE_KEY=<publishable key> node scripts/build-cloud.mjs` → `dist-cloud-pwa/` (бір HTML + PWA файлдары). Кілт жария (publishable) болуы керек, service_role кілтін ешқашан қоспаңыз. Иесі аккаунтын `npm run create-owner` немесе SQL арқылы құрыңыз; `0012` басқа аккаунттың құрылуына тыйым салады.
