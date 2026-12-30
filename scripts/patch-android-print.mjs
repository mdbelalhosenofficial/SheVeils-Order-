import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgPath = path.resolve(process.cwd(), 'package.json');
function cleanSemver(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '').replace(/^v+/i, '');
  const m = s.match(/(\d+(?:\.\d+)*)/);
  return m ? m[1] : '';
}

let appVersion = '3.2.1';
try {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const pkgVer = cleanSemver(pkg?.version);
  if (pkgVer && pkgVer !== '0.0.0') {
    appVersion = pkgVer;
  }
} catch {
  // fallback to default
}

const envVer =
  cleanSemver(process.env.RESOLVED_APP_VERSION) ||
  cleanSemver(process.env.GITHUB_REF_NAME);
if (envVer && envVer !== '0.0.0') {
  appVersion = envVer;
}

const parts = appVersion.split('.').map((n) => Number.parseInt(n, 10) || 0);
const [maj = 3, min = 2, pat = 0] = parts;
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
const runOffset = Number.isFinite(runNumber) && runNumber > 0 ? Math.min(9999, runNumber) : 0;
// Keep v3.x.x on the 300M series; if restarting versionName at v1.x/v2.x, start at 400M+
// so Android never rejects installing over existing v3.x.x devices (INSTALL_FAILED_VERSION_DOWNGRADE).
const computedVersionCode =
  maj < 3
    ? 400000000 + maj * 10000000 + min * 500000 + pat * 10000 + runOffset
    : maj * 100000000 + min * 1000000 + pat * 10000 + runOffset;

// 1. Patch AndroidManifest.xml with VIBRATE, INTERNET, REQUEST_INSTALL_PACKAGES, FileProvider, DutyAlarmReceiver, and ApkInstallReceiver
const manifestPath = path.resolve(
  process.cwd(),
  'android/app/src/main/AndroidManifest.xml',
);

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const permissionsToEnsure = [
    'android.permission.INTERNET',
    'android.permission.VIBRATE',
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.POST_NOTIFICATIONS',
  ];

  const missingPermissions = permissionsToEnsure.filter((perm) => !manifest.includes(perm));
  let extraPermTags = missingPermissions
    .map((perm) => `    <uses-permission android:name="${perm}" />`)
    .join('\n');
  if (!manifest.includes('android.permission.WRITE_EXTERNAL_STORAGE')) {
    const legacyWriteTag =
      '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />';
    extraPermTags = extraPermTags ? `${extraPermTags}\n${legacyWriteTag}` : legacyWriteTag;
  }
  if (extraPermTags) {
    manifest = manifest.replace('<application', `${extraPermTags}\n\n    <application`);
  }

  if (!manifest.includes('androidx.core.content.FileProvider')) {
    const providerTag = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/sheveils_file_paths" />
        </provider>`;
    manifest = manifest.replace('</application>', `${providerTag}\n    </application>`);
  } else {
    manifest = manifest.replace(
      /android:resource="@xml\/file_paths"/g,
      'android:resource="@xml/sheveils_file_paths"',
    );
  }

  if (!manifest.includes('.DutyAlarmReceiver')) {
    const receiverTag = `
        <receiver
            android:name=".DutyAlarmReceiver"
            android:exported="false" />`;
    manifest = manifest.replace('</application>', `${receiverTag}\n    </application>`);
  }

  if (!manifest.includes('.ApkInstallReceiver')) {
    const installReceiverTag = `
        <receiver
            android:name=".ApkInstallReceiver"
            android:exported="false" />`;
    manifest = manifest.replace('</application>', `${installReceiverTag}\n    </application>`);
  }

  if (!manifest.includes('com.google.mlkit.vision.DEPENDENCIES')) {
    const mlkitMetaTag = `
        <meta-data
            android:name="com.google.mlkit.vision.DEPENDENCIES"
            android:value="subject_segment" />`;
    manifest = manifest.replace('</application>', `${mlkitMetaTag}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('[patch-android] Ensured permissions, FileProvider, DutyAlarmReceiver, ApkInstallReceiver, and ML Kit metadata in AndroidManifest.xml.');
}

// 2. Write res/xml/sheveils_file_paths.xml (and file_paths.xml) for APK FileProvider installs
const filePathsDir = path.resolve(process.cwd(), 'android/app/src/main/res/xml');
if (fs.existsSync(path.resolve(process.cwd(), 'android/app/src/main/res'))) {
  fs.mkdirSync(filePathsDir, { recursive: true });
  const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="apk_updates" path="." />
    <files-path name="apk_files" path="." />
    <external-cache-path name="apk_ext_cache" path="." />
    <external-files-path name="apk_ext_files" path="." />
    <external-path name="apk_ext" path="." />
</paths>
`;
  fs.writeFileSync(path.join(filePathsDir, 'sheveils_file_paths.xml'), filePathsXml, 'utf8');
  fs.writeFileSync(path.join(filePathsDir, 'file_paths.xml'), filePathsXml, 'utf8');
  console.log('[patch-android] Wrote res/xml/sheveils_file_paths.xml and file_paths.xml.');
}

// 3. Patch variables.gradle & android/app/build.gradle(.kts) for versionCode, versionName, minSdk >= 24, and ML Kit Subject Segmentation
const varsGradlePath = path.resolve(process.cwd(), 'android/variables.gradle');
if (fs.existsSync(varsGradlePath)) {
  let varsGradle = fs.readFileSync(varsGradlePath, 'utf8');
  varsGradle = varsGradle.replace(/minSdkVersion\s*=\s*(\d+)/, (full, numStr) => {
    const cur = Number.parseInt(numStr, 10) || 0;
    return cur < 24 ? 'minSdkVersion = 24' : full;
  });
  fs.writeFileSync(varsGradlePath, varsGradle, 'utf8');
  console.log('[patch-android] Ensured minSdkVersion >= 24 in android/variables.gradle.');
}

const mlkitDepCoord = 'com.google.android.gms:play-services-mlkit-subject-segmentation:16.0.0-beta1';
for (const gradleRel of ['android/app/build.gradle', 'android/app/build.gradle.kts']) {
  const appGradlePath = path.resolve(process.cwd(), gradleRel);
  if (!fs.existsSync(appGradlePath)) continue;
  let gradle = fs.readFileSync(appGradlePath, 'utf8');
  const existingMatch = gradle.match(/versionCode\s*=?\s*(\d+)/);
  const existingCode = existingMatch ? Number.parseInt(existingMatch[1], 10) : 1;
  const finalVersionCode = Math.max(computedVersionCode, existingCode + 1);
  const isKts = gradleRel.endsWith('.kts');
  gradle = gradle
    .replace(/versionCode\s*=?\s*\d+/, isKts ? `versionCode = ${finalVersionCode}` : `versionCode ${finalVersionCode}`)
    .replace(/versionName\s*=?\s*["'][^"']*["']/, isKts ? `versionName = "${appVersion}"` : `versionName "${appVersion}"`)
    .replace(/minSdk(?:Version)?\s*=?\s*(\d+)/, (full, numStr) => {
      const cur = Number.parseInt(numStr, 10) || 0;
      if (cur >= 24) return full;
      return isKts ? 'minSdk = 24' : full.replace(numStr, '24');
    });

  if (!gradle.includes('play-services-mlkit-subject-segmentation')) {
    const depLine = isKts
      ? `    implementation("${mlkitDepCoord}")`
      : `    implementation '${mlkitDepCoord}'`;
    if (/dependencies\s*\{/.test(gradle)) {
      gradle = gradle.replace(/dependencies\s*\{/, (m) => `${m}\n${depLine}`);
    } else {
      gradle += `\ndependencies {\n${depLine}\n}\n`;
    }
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(
    `[patch-android] Patched ${gradleRel} versionCode=${finalVersionCode}, versionName="${appVersion}", minSdk>=24, ML Kit Subject Segmentation.`,
  );
}

// 4. Write DutyAlarmReceiver.java, ApkInstallReceiver.java & Patch MainActivity.java with bridges
const javaPackageDir = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/sheveils/orders',
);
const mainActivityPath = path.join(javaPackageDir, 'MainActivity.java');

if (!fs.existsSync(mainActivityPath)) {
  console.warn('[patch-android] MainActivity.java not found, skipping:', mainActivityPath);
  process.exit(0);
}

const androidTemplatesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'android-templates');
const dutyReceiverSource = fs.readFileSync(path.join(androidTemplatesDir, "DutyAlarmReceiver.java"), "utf8");

fs.writeFileSync(path.join(javaPackageDir, 'DutyAlarmReceiver.java'), dutyReceiverSource, 'utf8');
console.log('[patch-android] Wrote DutyAlarmReceiver.java.');

const apkInstallReceiverSource = fs.readFileSync(path.join(androidTemplatesDir, "ApkInstallReceiver.java"), "utf8");

fs.writeFileSync(path.join(javaPackageDir, 'ApkInstallReceiver.java'), apkInstallReceiverSource, 'utf8');
console.log('[patch-android] Wrote ApkInstallReceiver.java.');

const javaSource = fs.readFileSync(path.join(androidTemplatesDir, "MainActivity.java"), "utf8");

fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
console.log('[patch-android] Patched MainActivity.java with Print, Haptics, Updater, DutyAlert, Media, and ML Kit BgRemove bridges.');
