import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sheveils.orders',
  appName: 'SheVeils',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#eef3ff',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#eef3ff',
    },
  },
};

export default config;
