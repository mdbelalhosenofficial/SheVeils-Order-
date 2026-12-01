# SheVeils Order Management App

সুপার-ফাস্ট মোবাইল-ফার্স্ট অর্ডার ম্যানেজমেন্ট, টিম সেলস অ্যানালিটিক্স, রিসিপ্ট ও কুরিয়ার ম্যানিফেস্ট অ্যাপ (PWA + Android APK)।

- **Frontend**: Vite + React 19 + TypeScript + Tailwind CSS v4
- **Backend / Realtime / Auth / Storage**: Supabase (Singapore / Mumbai)
- **Offline Cache & Queue**: TanStack Query + IndexedDB (`idb-keyval`)
- **PWA & Android**: `vite-plugin-pwa` + Capacitor Android

---

## ১. লোকাল সেটআপ

1. ডিপেন্ডেন্সি ইনস্টল:
   ```bash
   npm install
   ```
2. `.env.example` কপি করে `.env.local` বানান এবং Supabase URL ও Anon Key বসান:
   ```env
   VITE_SUPABASE_URL="https://YOUR_PROJECT_ID.supabase.co"
   VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
   ```
   *(কখনোই `SUPABASE_SERVICE_ROLE_KEY` ফ্রন্টএন্ড বা GitHub-এ দেবেন না)*
3. ডেভ সার্ভার চালু করুন:
   ```bash
   npm run dev
   ```

---

## ২. Supabase ডাটাবেস ও স্টাফ সেটআপ

1. Supabase Dashboard -> **SQL Editor** খুলুন।
2. `/supabase/full_setup.sql` ফাইলের পুরো কোড পেস্ট করে **Run** করুন।
3. **Authentication -> Users -> Add user** থেকে Owner এবং Staff-দের ইমেইল-পাসওয়ার্ড তৈরি করুন।
4. `/supabase/add_staff.sql`-এ তাদের UUID ও নাম বসিয়ে **Run** করুন।

---

## ৩. GitHub + Vercel অটো ডিপ্লয়

1. আপনার রিপোজিটরি GitHub-এ push করুন (`main` ব্রাঞ্চে):
   ```bash
   git add .
   git commit -m "SheVeils Supabase + PWA"
   git push -u origin main
   ```
2. **Vercel Dashboard -> Add New Project** থেকে GitHub রিপোজিটরি সিলেক্ট করুন।
3. **Framework Preset**: `Vite` | **Build Command**: `npm run build` | **Output Directory**: `dist`
4. **Environment Variables**-এ যোগ করুন:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. **Deploy** চাপুন। এরপর থেকে `main` ব্রাঞ্চে push করলেই অটো ডিপ্লয় হবে।

### ফোনে PWA হিসেবে ইনস্টল
- **Android (Chrome)**: লাইভ Vercel লিংক খুলুন -> উপরের `অ্যাপ ইনস্টল করুন` বাটন বা ব্রাউজার মেনু -> `Add to Home screen` / `Install app`।
- **iPhone (Safari)**: Share আইকন -> `Add to Home Screen`।

---

## ৪. Android অ্যাপ / APK তৈরি (মোবাইল থেকেই — পিসি ছাড়া)

আপনি শুধু মোবাইল ব্যবহার করলে পিসি বা Android Studio ছাড়াই নিচের যেকোনো একটি উপায়ে ফোনে অ্যাপ বানাতে পারবেন:

### উপায় ক: Vercel লিংক থেকে সরাসরি ফোনে ইনস্টল (সবচেয়ে সহজ ও দ্রুত)
1. Vercel-এ লাইভ হওয়া লিংক ফোনের **Chrome** ব্রাউজারে খুলুন।
2. উপরের **অ্যাপ ইনস্টল করুন** বাটন চাপুন (অথবা Chrome মেনু ⋮ -> **Add to Home screen / Install app**)।
3. হোম স্ক্রিনে একদম আসল অ্যাপের মতো ফুল-স্ক্রিন ও অফলাইন সাপোর্টসহ চলবে।

### উপায় খ: মোবাইল থেকে GitHub Actions দিয়ে ফ্রি `.apk` ফাইল বানানো
এই প্রজেক্টে `.github/workflows/build-android-apk.yml` যুক্ত করা আছে:
1. GitHub রিপোজিটরিতে যান -> **Settings -> Secrets and variables -> Actions -> New repository secret**।
2. নিচের দুটি Secret যোগ করুন:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. এরপর GitHub-এ **Actions** ট্যাব খুলুন -> **Build SheVeils Android APK** সিলেক্ট করুন -> **Run workflow** চাপুন।
4. ২–৩ মিনিট পর বিল্ড শেষ হলে নিচে **Artifacts -> SheVeils-Android-APK** থেকে রেডি `.apk` ফাইল ডাউনলোড করে ফোনে ইনস্টল করুন!

### উপায় গ: PWABuilder দিয়ে `.apk` বানানো
1. মোবাইল ব্রাউজারে `pwabuilder.com` খুলুন।
2. আপনার Vercel লাইভ লিংক দিয়ে **Start** চাপুন -> **Package For Stores -> Android -> Generate Package** থেকে `.apk` ডাউনলোড করুন।

---

### (ঐচ্ছিক) পিসিতে Android Studio থাকলে:
```bash
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
এরপর Android Studio থেকে **Build -> Generate Signed Bundle / APK -> APK -> release** চালান।
