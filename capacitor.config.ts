import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.swar.music',
  appName: 'SWAR',
  webDir: 'dist',
  backgroundColor: '#0B0D14',
  android: {
    allowMixedContent: true,
    backgroundColor: '#0B0D14',
  },
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#0B0D14',
    },
  },
};

export default config;
