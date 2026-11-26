# KitchenSmart - deploy notes

Files: `index.html` (the whole app), `sw.js` + `manifest.webmanifest` + icons (PWA), `schema.sql` (cloud tables), `og-image.png` (social preview).

1. Host the folder on any static HTTPS host (service workers and Google sign-in both need HTTPS).
2. Guest Mode works immediately: data stays in the browser.
3. Cloud Mode:
   - Create a Supabase project and run `schema.sql` in the SQL editor.
   - Authentication > Providers: enable Google (add your OAuth client id/secret) and Email.
   - Authentication > URL Configuration: add your site URL to the redirect allow-list.
   - Open `index.html`, find `SUPABASE_URL` / `SUPABASE_ANON_KEY` at the top of the script and paste your project values (Project Settings > API, use the anon/public key only).
4. In `index.html` set `og:image` / `twitter:image` to the absolute URL of `og-image.png` after you deploy, so link previews work.
5. When you change `index.html`, bump `V` in `sw.js` so installed copies update.

## גרסה 5
- היכרות (4 כרטיסים) והגדרה מהירה, מרכז פעולות מהיר (כפתור מרכזי), עדכון בקול/טקסט חופשי, הגדרת מכשיר (דלתות, מקפיא, מדפים), סנכרון חכם וחיזוי צריכה, רצפים, תגים וערכות נושא.
- זיהוי דיבור תלוי בדפדפן (Chrome/Safari). פענוח טקסט חופשי עובד מקומית, ובתוך Claude גם בעזרת AI.

## Vercel + Supabase (this deployment)
- Static site: the repo root is the site (no build step). `vercel.json` sets cache headers. In Vercel: Framework Preset = Other, Build Command empty, Output Directory = `.` (root).
- Supabase URL and the publishable (anon) key are already set at the top of `index.html`. This key is public by design; data is protected by the row-level-security policies in `schema.sql`.
- One-time setup in the Supabase dashboard: run `schema.sql` in the SQL editor; Authentication > Providers: enable Email (and Google if wanted); Authentication > URL Configuration: add your Vercel domain as Site URL and redirect URL.
- All app data (fridge items, pantry/devices, shopping list, recipes, history, settings) is stored as one JSON document per signed-in user in `public.kitchen_state`, pushed ~0.8s after each change and pulled/subscribed in real time. Without sign-in the app runs in Guest Mode (browser only).

## Performance build
`index.html` is a tiny shell with an instant splash; the app lives in `assets/` (content-hashed, cached for a year via `vercel.json`).
- Tailwind is compiled ahead of time (no Play CDN), JS is minified, React/ReactDOM are self-hosted and loaded with `defer`.
- Supabase (110 KB) loads only when a saved session exists or when the sign-in sheet opens; framer-motion loads after the `load` event when the browser is idle.
- Fonts (Rubik/Assistant, Hebrew + Latin subsets) are self-hosted with `font-display: swap`; images use `loading="lazy"`.
- Rebuild from source with `python3 work/build_prod.py` (needs Node + esbuild + tailwindcss 3.4).

## קבצי פריסה לחנויות (app.json / eas.json)
- `app.json`: חבילה com.shmulik.kitchensmart, גרסה 1.0.0, versionCode 1, הרשאות אנדרואיד: מצלמה, מדיה/אחסון, הקלטת אודיו (+ התראות).
- `eas.json`: פרופילים preview (APK) ו-production (AAB). פקודות: `eas build -p android --profile preview` / `--profile production`.
- `.env.example` / `.env.template`: תבנית מפתחות; העתיקו ל-`.env` ואל תעלו אותו ל-git.
- שימו לב: האפליקציה הנוכחית היא PWA (קבצים סטטיים). EAS בונה פרויקט Expo/React Native, ולכן לפני build צריך להקיף את האפליקציה בפרויקט Expo (WebView) או לעבור ל-Capacitor. הקבצים כאן הם התצורה המוכנה לשלב הזה.

## אריזה ל-Android עם Capacitor (מומלץ במקום EAS)
האפליקציה היא אתר סטטי, ולכן Capacitor מתאים לה ישירות:
1. `npm install` ואז `npm run cap:add` (פעם אחת) ו-`npm run cap:sync`.
2. `npm run android:open` לפתיחה ב-Android Studio, או `npm run android:apk` / `npm run android:aab` לבנייה משורת הפקודה.
3. התראות: האפליקציה מזהה את `@capacitor/local-notifications` אוטומטית כשהיא רצה בתוך הקליפה, ומשתמשת בו במקום ב-Notification של הדפדפן. מנויים: `@revenuecat/purchases-capacitor` (מפתחות ב-`ai_service.js`).
4. הרשאות אנדרואיד (מצלמה, מדיה, מיקרופון, התראות) מוגדרות ב-`app.json` לעיון, ויש להעתיק אותן ל-`android/app/src/main/AndroidManifest.xml` אחרי `cap add`.
5. הקבצים `api/*` הם פונקציות Vercel בלבד ולא נכנסים ל-`www`; ה-AI בקליפה פונה לדומיין הפריסה (הגדירו `window.KS_API_BASE` ב-`index.html` אם צריך).
