# SheVeils Order Manager — সম্পূর্ণ প্রজেক্ট বিশ্লেষণ ও ইমপ্রুভমেন্ট প্লান

> [!NOTE]
> এই বিশ্লেষণটি `SheVeils-Order-` (`v3.2.1`) রিপোজিটরির বর্তমান সোর্স কোড, `supabase/migrations/`, `vite.config.ts`, `vercel.json`, `package.json`, `public/`, এবং `.github/workflows/build-android-apk.yml` পর্যালোচনা করে তৈরি করা হয়েছে। এই এনভায়রনমেন্টে `node_modules` ইনস্টল না থাকায় `npm run lint` (`tsc --noEmit`) ও `npm run build` রান করা হয়নি।

---

## ১. সংক্ষিপ্ত মূল্যায়ন (Overall Summary)

প্রজেক্টটির **ভিত্তি ও ফিচার সেট খুব শক্তিশালী**:
- ভালো বাংলা/ইংরেজি ফন্ট ও থিম সাপোর্ট (`@fontsource/noto-sans-bengali`, Tailwind v4, ডার্ক মোড)।
- `src/` ফোল্ডারে কোনো `console.log`/`console.warn`/`console.error` নেই এবং `any` টাইপের ব্যবহার খুবই কম (প্রায় ১৬টি জায়গায়)।
- `src/i18n/bn.json` এবং `en.json`-এ **২০৮/২০৮ কী** সমান আছে।
- অ্যান্ড্রয়েড আপডেটার ([`patch-android-print.mjs`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/scripts/patch-android-print.mjs#L429-L438))-এ APK সাইনিং কী SHA-256 ভেরিফিকেশন আছে।
- `html2canvas` ডায়নামিকভাবে ইমপোর্ট করা হয়েছে ([`receipt.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/receipt.ts#L180))।
- ডাটাবেসে `pg_trgm` সার্চ ইনডেক্স, পার্শিয়াল ইনডেক্স এবং `order_events` অডিট লগ আছে।

তবে কিছু **গুরুত্বপূর্ণ সিকিউরিটি ঝুঁকি, হিসাবের অসঙ্গতি (অফলাইন vs অনলাইন প্রফিট), ২১ MB অপ্রয়োজনীয় ফাইল, বিশাল "God Files" এবং শূন্য অটোমেটেড টেস্ট** দ্রুত সমাধান করা দরকার।

---

## ২. কোথায় কোথায় সমস্যা আছে (গুরুত্ব অনুসারে)

### 🔴 ক্রিটিক্যাল — সিকিউরিটি ও ডাটা সুরক্ষা

| # | সমস্যা | অবস্থান | প্রভাব |
|---|---|---|---|
| 1 | **`orders_update` RLS খুব ঢিলেঢালা (Direct Column Mutation)** | [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L71-L96) | যেকোনো স্টাফের `change_order_status` বা `edit_order_payment` পারমিশন থাকলেই (যা লাইন ৩৭-৩৮-এ সব পুরোনো স্টাফকে `true` করে দেওয়া হয়েছে) সে সরাসরি Supabase API দিয়ে `orders` টেবিলের `total`, `discount`, `created_by`, `deleted_at`, `phone`, `address` বদলে দিতে পারবে। `WITH CHECK`-এ কলাম লক বা `created_by` অপরিবর্তিত রাখার শর্ত নেই। |
| 2 | **`is_belal()` ফাংশনে ইমেইল হার্ডকোড ও ডিসপ্লে নেম দিয়ে অ্যাক্সেস চেক** | [`018_feedback_belal_only.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/018_feedback_belal_only.sql#L7-L33) | ব্যক্তিগত Gmail অ্যাড্রেস SQL ফাইলে হার্ডকোড করা আছে। আরও বড় বাগ: `s.role = 'owner' and s.name like 'belal %'` — অর্থাৎ ডিসপ্লে নাম `"Belal ..."` হলেই প্রাইভেট ফিডব্যাক দেখা যাবে, আর নাম বদলালে বা ইমেইল বদলালে অ্যাক্সেস নষ্ট হবে। |
| 3 | **বিপজ্জনক `add_staff.sql` ও হার্ডকোড ইমেইল** | [`supabase/add_staff.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/add_staff.sql#L1-L81), [`useAuth.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAuth.tsx#L179) | ৩টি নির্দিষ্ট ইমেইল বাদে বাকি সব `staff` ও `auth.users` ডিলিট করে দেয়। অথচ অ্যাপের এরর মেসেজেই ওনারকে `add_staff.sql` চালাতে বলা হচ্ছে। |
| 4 | **`update_order_status` RPC-তে Dead Code ও লজিক দ্বন্দ্ব** | [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L122-L136) | লাইন ১২২-এ প্রথমেই `if not staff_has_permission('change_order_status')` ব্লক করে দেওয়ায় লাইন ১৩১-১৩৬-এর `created_by <> v_uid` এবং `edit_all_orders` চেকটি কখনোই পৌঁছাবে না। |
| 5 | **সিকিউরিটি হেডার নেই (Vercel)** | [`vercel.json`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/vercel.json#L1-L39) | `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` কিছুই সেট করা নেই। |
| 6 | **DM প্রাইভেসি পলিসি** | [`016_team_chat_notes_feedback.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/016_team_chat_notes_feedback.sql#L28-L38) | `team_messages_select` পলিসিতে `or public.is_owner()` থাকায় যেকোনো owner সব স্টাফের ব্যক্তিগত ১-টু-১ মেসেজ পড়তে পারে। এটি UI-তে স্পষ্ট না থাকলে প্রাইভেসি প্রত্যাশার সঙ্গে অমিল তৈরি করবে। |
| 7 | **Sign-out-এ কিছু লোকাল ডাটা থেকে যাওয়া** | [`useAuth.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAuth.tsx#L290-L304) | `signOut()`-এ `sheveils_staff_profiles_v2`, `daily_notes`, `studio_drafts` ইত্যাদি লোকাল ক্যাশ পরিষ্কার হয় না—একই ডিভাইসে অন্য অ্যাকাউন্ট লগইন করলে আগের ডাটা দেখা যেতে পারে। |

---

### 🟠 হাই — হিসাবের বাগ (Analytics Accuracy) ও অফলাইন সমস্যা

| # | সমস্যা | অবস্থান | প্রভাব |
|---|---|---|---|
| 8 | **অফলাইন প্রফিট ক্যালকুলেশনে `expense.entries` বাদ পড়েছে** | [`localAnalytics.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/localAnalytics.ts#L468-L476) vs [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L273-L286) | SQL `profit_summary` কাস্টম খরচ (`entries`) যোগ করে, কিন্তু `computeLocalProfitSummary` শুধু `adCost + wageCost` নেয়। ফলে অফলাইন/লোকাল মোডে **Net Profit বেশি দেখাবে**। |
| 9 | **অফলাইন প্রফিট ক্যালকুলেশনে রিটার্ন কুরিয়ার চার্জ বাদ পড়েছে** | [`localAnalytics.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/localAnalytics.ts#L502-L505) vs [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L289-L292) | SQL RPC রিটার্ন অর্ডারের কুরিয়ার খরচ হিসাব করে (শুধু `order_cancelled` বাদ দেয়), কিন্তু লোকাল কোড `isExcludedFromRevenueStatus` দিয়ে `order_returned`-ও বাদ দেয়। এতে কুরিয়ার খরচ কম ও লাভ বেশি দেখাবে। |
| 10 | **`view_all_orders` পারমিশন লোকাল অ্যানালিটিক্সে মানা হয় না** | [`localAnalytics.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/localAnalytics.ts#L34) | `if (!isOwner && o.created_by !== userId) continue;` থাকায় যে স্টাফের `view_all_orders` আছে সেও অফলাইনে শুধু নিজের অর্ডারের হিসাব দেখবে। |
| 11 | **`partly_delivered` অর্ডারে পূর্ণ রেভিনিউ ও COGS ধরা হচ্ছে** | [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L290-L292), [`orderStatus.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/orderStatus.ts#L304-L307) | আংশিক ডেলিভারি হওয়া অর্ডারে কিছু প্রোডাক্ট রিটার্ন এলেও পুরো অর্ডারের দাম ও ক্রয়মূল্য হিসাব হচ্ছে। |
| 12 | **Single JSONB blob Race Condition (`owner_settings`)** | [`015_audit_security_and_analytics_fixes.sql`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/supabase/migrations/015_audit_security_and_analytics_fixes.sql#L246-L284) | সব বেতন ও খরচ এন্ট্রি একটি মাত্র `owner_settings.expense` JSONB রো-তে (`id=1`) রাখা আছে। দুইজন মালিক বা দুইটি ট্যাব একসাথে সেভ করলে একজনের এন্ট্রি মুছে যেতে পারে। |
| 13 | **Receipt প্রিন্ট ও HTML সিঙ্ক সমস্যা** | [`receipt.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/receipt.ts#L43), [`receipt.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/receipt.ts#L223-L249) | লাইন ৪৩-এ ইনলাইন `onerror="..."` আছে (CSP ব্লক করবে); লাইন ২২৩-এ `order.order_no` unescaped; `!doc` হলে `iframe` DOM-এ লিক হয়; আর `setTimeout(450)` দিয়ে প্রিন্ট করলে ধীর নেটওয়ার্কে লোগো লোড হওয়ার আগেই প্রিন্ট হতে পারে। |
| 14 | **ডাটাবেস প্রোফাইল লোডে `2.5s` সেফটি টাইমআউট** | [`useAuth.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAuth.tsx#L214-L216) | স্লো মোবাইল নেটওয়ার্কে `getSession()` শেষ হওয়ার আগেই `loading = false` হয়ে ব্যবহারকারীকে হঠাৎ `/login`-এ পাঠিয়ে দিতে পারে। |

---

### 🟡 মিডিয়াম — পারফরম্যান্স, বান্ডেল সাইজ ও অ্যাসেট বোট

| # | সমস্যা | অবস্থান | পরিমাণ / প্রভাব |
|---|---|---|---|
| 15 | **২১ MB অব্যবহৃত ফাইল `public/assets/aistudio/`-তে** | `public/assets/aistudio/` | পুরো রিপোজিটরি **২৮ MB**, তার মধ্যে শুধু `public/assets/aistudio/`-ই **২১ MB**! এর মধ্যে মাত্র **১টি ছবি** (`FB_IMG_1795019834565_d362cabf.jpg`) [`AboutDeveloperModal.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/components/AboutDeveloperModal.tsx#L29)-এ ব্যবহৃত। বাকি ~২০ MB স্ক্রিনশট, ক্যাটালগ ডাম্প, CSV ও HTML প্রতিটি বিল্ড, APK এবং PWA-তে অকারণে চলে যাচ্ছে। |
| 16 | **PWA Workbox প্রিক্যাশে অপ্রয়োজনীয় বড় PNG ঢুকে পড়া** | [`vite.config.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/vite.config.ts#L55-L56) | `globPatterns: ['**/*.{...,png,...}']` এবং `maximumFileSizeToCacheInBytes: 5MB` থাকায় `aistudio/`-র সব বড় PNG (৩.৫ MB, ২.৬ MB, ১.৬ MB, ১.৫ MB, ১.২ MB...) এবং `catalog/`-এর **৫.৪ MB** আনঅপ্টিমাইজড PNG ইউজারের ব্রাউজার ক্যাশে ডাউনলোড হয়ে যাচ্ছে। |
| 17 | **Unhashed `/assets/` ফাইলে ১ বছরের `immutable` ক্যাশ** | [`vercel.json`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/vercel.json#L4-L12) | `public/assets/catalog/sv-niq-01.png`-এর মতো ফাইলগুলোতে হ্যাশ নেই, তাই ছবি আপডেট করলেও ব্রাউজার ১ বছর পুরোনো ছবি দেখাবে। (হ্যাশড JS/CSS-এর জন্য `immutable` ঠিক আছে, কিন্তু `public/assets/catalog/`-এর জন্য নয়।) |
| 18 | **সব মেইন পেজ Eagerly Bundled** | [`App.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/App.tsx#L5-L23) | শুধু `PhotoStudioPage` lazy-loaded। `AnalyticsPage`, `OrdersPage`, `NewOrderPage`, `SettingsPage` সব মূল বান্ডেলে থাকায় প্রথম লোড ভারী হয়। (`preloadRouteModule` ফাংশন দুটি খালি stub)। |
| 19 | **অব্যবহৃত ডিপেন্ডেন্সি (`package.json`)** | [`package.json`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/package.json#L14-L55) | `@google/genai`, `jspdf`, `motion`, `@tanstack/react-query-persist-client` (এবং `idbPersister` ডেড কোড [`queryClient.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/queryClient.ts#L44)), `autoprefixer` — এগুলো `src/`-এ ব্যবহৃত হচ্ছে না। আর `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite` `dependencies`-এ না থেকে `devDependencies`-এ থাকা উচিত। |
| 20 | **`dev-dist/` গিটে ট্র্যাক করা আছে** | `dev-dist/`, [`.gitignore`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/.gitignore) | জেনারেটেড সার্ভিস ওয়ার্কার ফাইল রিপোতে কমিট করা উচিত নয়। |

---

### 🔵 কোড কোয়ালিটি, আর্কিটেকচার ও CI/CD

| # | সমস্যা | অবস্থান | বিবরণ |
|---|---|---|---|
| 21 | **অত্যন্ত বড় "God Files"** | `src/` | মোট **৫৩,৬৭৮ লাইন** কোডের মধ্যে অনেক ফাইল ১,০০০–৫,০০০+ লাইনের: [`PhotoStudioPage.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/pages/PhotoStudioPage.tsx) (৫,০৬১), [`useAppData.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAppData.ts) (৪,০৩১), [`SettingsPage.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/pages/SettingsPage.tsx) (৩,৪৬৪), [`PhotoMagnifierModal.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/components/PhotoMagnifierModal.tsx) (৩,২৪৮), [`ProductCatalogTable.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/components/ProductCatalogTable.tsx) (২,৬৪৮), [`studioRenderer.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/studioRenderer.ts) (২,৪৯২)। এগুলো মেইনটেইন ও ডিবাগ করা কঠিন এবং অপ্রয়োজনীয় re-render তৈরি করে। |
| 22 | **শূন্য অটোমেটেড টেস্ট ও ESLint নেই** | রিপোজুড়ে | `*.test.*` / `*.spec.*` ফাইল একটিও নেই। `npm run lint` শুধু `tsc --noEmit` চালায়। |
| 23 | **TypeScript `strict: true` বন্ধ** | [`tsconfig.json`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/tsconfig.json) | `strict`, `strictNullChecks`, `noUnusedLocals`, `noUnusedParameters` নেই — এতে runtime `null`/`undefined` বাগ লুকিয়ে থাকে। |
| 24 | **পুরোনো মাইগ্রেশন fallback কোডের জটিলতা ও নম্বরিং সমস্যা** | `supabase/migrations/`, [`offlineQueue.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/offlineQueue.ts#L635-L676), [`useAuth.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAuth.tsx#L142-L167), [`orderStatus.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/orderStatus.ts#L175-L234) | দুটি `004_*.sql` ফাইল, `017` নেই। সব মাইগ্রেশন প্রোডাকশনে চালানো হলে ৩-লেয়ার কলাম রিট্রাই ও `storage_fallback` কোড বাদ দিয়ে কোডবেস অনেক হালকা করা সম্ভব। |
| 25 | **হার্ডকোডেড বাংলা/ইংরেজি টেক্সট (i18n বাইপাস)** | `src/pages/`, `src/components/` | `bn.json`/`en.json` সমান থাকলেও `PhotoStudioPage.tsx`-এ ২৮৭ লাইন, `SettingsPage.tsx`-এ ১৪৬ লাইন, `AnalyticsDrilldownModal.tsx`-এ ১৩৬ লাইন, `ProductCatalogTable.tsx`-এ ১৩৩ লাইন, `PhotoMagnifierModal.tsx`-এ ১৩২ লাইনে সরাসরি বাংলা স্ট্রিং হার্ডকোড করা আছে। |
| 26 | **CI/CD ও Android APK ওয়ার্কফ্লো সমস্যা** | [`build-android-apk.yml`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/.github/workflows/build-android-apk.yml) | (ক) `bun.lock` থাকলেও CI-তে `npm install --legacy-peer-deps` চালায় (non-reproducible)। (খ) লাইন ৬৩-এ আনপিনড ভার্সন দিয়ে `@capacitor/*` পুনরায় ইনস্টল করে। (গ) লাইন ৩২-এ `env.ANDROID_KEYSTORE_BASE64` job-level-এ ডিফাইন নেই, তাই শর্তটি সবসময় `true`। (ঘ) রিলিজ সিক্রেট না থাকলে নীরবে `assembleDebug` বিল্ড করে দেয়। (ঙ) কোনো `lint`/test গেট নেই। (চ) `--iconBackgroundColor '#000000'` বনাম `capacitor.config.ts`-এ `'#eef3ff'`। |
| 27 | **`server.ts` স্টার্ট স্ক্রিপ্ট ও অপ্রয়োজনীয় ইমপোর্ট** | [`server.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/server.ts#L3), [`package.json`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/package.json#L8) | `fs` অব্যবহৃত। `"start": "NODE_ENV=production node server.ts"` Node.js ভার্সনভেদে টাইপ-স্ট্রিপিং ছাড়া ফেইল করতে পারে। |
| 28 | **`vite.config.ts`-এ `hmr: false` হার্ডকোড ও ১১২টি খালি `catch {}`** | [`vite.config.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/vite.config.ts#L130), `src/` | লোকাল ডেভেলপমেন্টে Hot Reload কাজ করবে না। `catch {}` ব্লকগুলোর বেশিরভাগ নিরাপদ হলেও সিঙ্ক/অফলাইন/আপডেট ফ্লোর এররগুলো লগ বা রিপোর্ট করা ভালো। |

---

## ৩. ধাপে ধাপে ইমপ্রুভমেন্ট প্লান (Roadmap)

### ধাপ ১ — জরুরি ফিক্স ও ক্লিনআপ (১–২ দিন, সর্বোচ্চ প্রভাব)

1. **অ্যাসেট ক্লিনআপ (~২০ MB+ কমবে):**
   - `FB_IMG_1795019834565_d362cabf.jpg` ছবিটি `public/assets/developer-avatar.jpg`-এ সরিয়ে [`AboutDeveloperModal.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/components/AboutDeveloperModal.tsx#L29) আপডেট করুন।
   - বাকি পুরো `public/assets/aistudio/` ফোল্ডার ডিলিট করুন।
   - `public/assets/catalog/`-এর বড় PNG গুলো (১.৫ MB+) **WebP**-তে কনভার্ট করে ২০০–৪০০ KB-এর মধ্যে আনুন।
   - `dev-dist/` গিট থেকে রিমুভ করে `.gitignore`-এ যোগ করুন।
2. **অব্যবহৃত প্যাকেজ ও ফাইল ক্লিনআপ:**
   - `@google/genai`, `jspdf`, `motion`, `autoprefixer`, `@tanstack/react-query-persist-client` আনইনস্টল করুন (অথবা আসলেই অফলাইন query persistence দরকার হলে [`main.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/main.tsx)-এ `PersistQueryClientProvider` সঠিকভাবে যুক্ত করুন এবং `signOut()`-এ `idbPersister.removeClient()` কল করুন)।
   - `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`, `tailwindcss` → `devDependencies`-এ সরান।
   - `server.ts`-এ অব্যবহৃত `fs` ইমপোর্ট মুছুন এবং `build` / `start` স্ক্রিপ্ট ঠিক করুন (বা `esbuild` দিয়ে বান্ডেল করুন)।
   - `GEMINI_API_KEY` ও `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` রেফারেন্স (`.env.example`, `metadata.json`) পরিষ্কার করুন।
3. **সিকিউরিটি ও ডাটাবেস জরুরি ফিক্স (নতুন Migration `020_...sql`):**
   - `orders_update` RLS টাইট করুন: সরাসরি টেবিল `UPDATE` শুধু owner বা সুনির্দিষ্ট RPC-তে সীমাবদ্ধ করুন (অথবা column-level trigger দিয়ে স্টাফ যেন `created_by`, `deleted_at`, `total`, `discount` বাইপাস করে বদলাতে না পারে)।
   - `update_order_status` RPC-এর লাইন ১২২–১৩৬-এর dead code / permission লজিক ঠিক করুন।
   - `is_belal()`-এ নাম/ইমেইল ম্যাচিং বাদ দিয়ে `staff` টেবিলে `is_feedback_admin boolean` ফ্ল্যাগ ব্যবহার করুন।
   - `supabase/add_staff.sql` ডিলিট/আর্কাইভ করুন এবং `useAuth.tsx`-এর এরর মেসেজ আপডেট করুন।
   - `vercel.json`-এ সিকিউরিটি হেডার যোগ করুন এবং unhashed `/assets/catalog/`-এর জন্য `max-age=3600` বা শর্ট ক্যাশ সেট করুন।
   - `signOut()`-এ সব `sheveils_*` ইউজার-স্কোপড `localStorage` কী পরিষ্কার করুন।

### ধাপ ২ — হিসাবের নির্ভুলতা, নির্ভরযোগ্যতা ও টেস্ট (৩–৫ দিন)

1. **অফলাইন ও অনলাইন প্রফিট হিসাব ১০০% এক করুন:**
   - [`localAnalytics.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/localAnalytics.ts)-এ `expense.entries` যোগ করুন।
   - `order_returned` অর্ডারের কুরিয়ার খরচ যোগ করুন (শুধু `order_cancelled` বাদ দিন)।
   - `mergeOrdersWithPendingQueue`-তে `view_all_orders` পারমিশন সাপোর্ট করুন।
   - **বিজনেস ডিসিশন:** `partly_delivered` অর্ডারে কত টাকা রেভিনিউ/COGS ধরা হবে তা চূড়ান্ত করে SQL ও লোকাল উভয় জায়গায় একই লজিক রাখুন।
2. **অটোমেটেড টেস্ট সেটআপ (`Vitest`):**
   - প্রথমেই পিওর বিজনেস লজিকগুলোর ইউনিট টেস্ট লিখুন:
     - `src/lib/localAnalytics.ts` (ad cost, prorated wages, entries, returned courier cost)
     - `src/lib/smartParser.ts` ও `src/lib/bdLocations.ts` (ঢাকা ভিতর/বাইরে ডিটেকশন)
     - `src/lib/phone.ts` (নম্বর নরমালাইজেশন)
     - `src/lib/format.ts` (paid/due/exchange হিসাব)
     - `src/lib/orderStatus.ts` (নরমালাইজেশন ও fallback)
     - `src/lib/permissions.ts` (fail-closed রোল চেক)
3. **রিসিপ্ট ও Auth হার্ডেনিং:**
   - [`receipt.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/lib/receipt.ts)-এ ইনলাইন `onerror` সরিয়ে DOM ইভেন্ট লিসেনার ব্যবহার করুন, `order_no` escape করুন, `!doc` হলে `iframe` রিমুভ করুন এবং ইমেজ `onload` পর্যন্ত অপেক্ষা করে প্রিন্ট কল করুন।
   - [`useAuth.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAuth.tsx)-এ ২.৫ সেকেন্ডে ফোর্স-লগআউট না করে অফলাইন ক্যাশ রেখে রিট্রাই/ব্যানার দেখান।
4. **ডাটাবেস স্কিমা ইম্প্রুভমেন্ট:**
   - `owner_settings.expense.entries` এবং `wages` আলাদা নরম্যালাইজড টেবিলে (`expenses`, `staff_wages`) নিলে concurrent edit conflict দূর হবে।
   - `staff_notes` ও `app_feedback`-এ `updated_at` ট্রিগার নিশ্চিত করুন এবং `team_messages.read_by` অব্যবহৃত হলে পরিষ্কার করুন বা আপডেট RPC যোগ করুন।

### ধাপ ৩ — CI/CD, বিল্ড ও পারফরম্যান্স অপ্টিমাইজেশন (৩–৪ দিন)

1. **Lockfile ও CI ঠিক করা:**
   - পুরো প্রজেক্টে একটি প্যাকেজ ম্যানেজার চূড়ান্ত করুন (`bun.lock` থাকলে CI-তে `oven-sh/setup-bun` + `bun install --frozen-lockfile`, অথবা `package-lock.json` জেনারেট করে `npm ci`)।
   - [`build-android-apk.yml`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/.github/workflows/build-android-apk.yml)-এ:
     - `npm run lint` + টেস্ট গেট যোগ করুন।
     - আনপিনড `npm install @capacitor/*` লাইন সরান (`package.json`-এর ভার্সনই ব্যবহার করুন)।
     - `ANDROID_KEYSTORE_BASE64` চেক ঠিক করুন এবং ট্যাগ রিলিজে সিক্রেট না থাকলে ফেইল করান (নীরবে debug APK রিলিজ করবেন না)।
     - আইকন/স্প্ল্যাশ ব্যাকগ্রাউন্ড কালার (`#000000` vs `#eef3ff`) মিলিয়ে নিন।
2. **PWA ও কোড-স্প্লিটিং:**
   - [`vite.config.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/vite.config.ts)-এ `globPatterns` সীমিত করুন ও `maximumFileSizeToCacheInBytes` ১–২ MB-এ নামান।
   - `hmr` শুধুমাত্র `process.env.DISABLE_HMR === 'true'` হলে বন্ধ রাখুন।
   - `AnalyticsPage`, `SettingsPage` ও বড় মোডালগুলো (`PhotoMagnifierModal`, `ProductCatalogTable`) `React.lazy` করে মেইন বান্ডেল ছোট করুন।
3. **কোড কোয়ালিটি গেট:**
   - ESLint + Prettier সেটআপ করুন (`react-hooks/exhaustive-deps`, unused vars)।
   - `tsconfig.json`-এ ধাপে ধাপে `strictNullChecks`, `noUnusedLocals`, এবং শেষে `strict: true` চালু করুন।

### ধাপ ৪ — আর্কিটেকচার রিফ্যাক্টর ও দীর্ঘমেয়াদি উন্নতি (১–২ সপ্তাহ)

1. **বড় ফাইলগুলো ভেঙে মডুলার করা:**
   - [`PhotoStudioPage.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/pages/PhotoStudioPage.tsx) (৫,০৬১ লাইন) → ক্যানভাস, টুলবার, লেয়ার প্যানেল, এক্সপোর্ট, স্টেট হুক (`useStudioState`) আলাদা করুন।
   - [`useAppData.ts`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/hooks/useAppData.ts) (৪,০৩১ লাইন) → ডোমেইনভিত্তিক হুকে ভাগ করুন: `useOrders`, `useProducts`, `useAnalytics`, `useSettings`, `useSyncStatus`, `useStaff`.
   - [`SettingsPage.tsx`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/src/pages/SettingsPage.tsx) (৩,৪৬৪ লাইন) → ট্যাব অনুযায়ী আলাদা কম্পোনেন্ট করুন।
2. **পুরোনো মাইগ্রেশন fallback পরিষ্কার করা:**
   - প্রোডাকশন ডাটাবেসে `001`–`019` সব চালানো নিশ্চিত করে `useAuth.tsx`, `offlineQueue.ts`, `orderStatus.ts`-এর লিগ্যাসি fallback কোড সরান।
   - মাইগ্রেশনগুলোর নম্বরিং ডকুমেন্ট করুন (দুটি `004`, মিসিং `017`)।
3. **সম্পূর্ণ i18n ও Native Android স্থিতিশীলতা:**
   - হার্ডকোড করা বাংলা টেক্সটগুলো ধীরে ধীরে `bn.json`/`en.json`-এ সরিয়ে নিন।
   - ১,১১৫ লাইনের [`patch-android-print.mjs`](file:///home/antigravity/mdbelalhosenofficial/SheVeils-Order-/scripts/patch-android-print.mjs)-এর বদলে কাস্টম লোকাল Capacitor প্লাগইন (বা ট্র্যাক করা `android/` ফোল্ডার) ব্যবহার করলে আপগ্রেডে কম ভাঙবে।
4. **Error Monitoring:**
   - প্রোডাকশন বাগ দ্রুত ধরতে ফ্রি টিয়ার Sentry (বা লাইটওয়েট এরর লগার) যোগ করুন।

---

## ৪. আপনার কাছ থেকে যে সিদ্ধান্তগুলো দরকার

কাজ শুরু করার আগে এই ৪টি বিষয়ে আপনার মতামত জানালে সুবিধা হবে:
1. **`partly_delivered` হিসাব:** আংশিক ডেলিভারি অর্ডারে লাভ-ক্ষতি ও রেভিনিউ কীভাবে হিসাব করতে চান (সম্পূর্ণ অর্ডার, নাকি ডেলিভারি হওয়া আইটেম/কালেক্টেড অ্যামাউন্ট অনুযায়ী)?
2. **প্যাকেজ ম্যানেজার:** `bun.lock` নাকি `npm` (`package-lock.json`) — কোনটি দিয়ে লোকাল ও CI চালাবেন?
3. **DM প্রাইভেসি:** Owner-রা কি সব স্টাফের ব্যক্তিগত ১-টু-১ মেসেজ দেখতে পারবেন (বর্তমানের মতো), নাকি শুধু প্রেরক ও প্রাপক দেখবে?
4. **অফলাইন কোয়েরি ক্যাশ:** `idbPersister` কি সম্পূর্ণ সরিয়ে দেবেন (বর্তমানে `offlineOrdersStore` আলাদাভাবে কাজ করছে), নাকি TanStack Query persist-ও চালু করবেন?
