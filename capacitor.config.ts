import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sheveils.orders',
  appName: 'SheVeils',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F0F2F5',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#F0F2F5',
    },
  },
};

export default config;
