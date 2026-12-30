import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sheveils.orders',
  appName: 'SheVeils',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#f0f2f5',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#f0f2f5',
    },
  },
};

export default config;
