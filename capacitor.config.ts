import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.swar.music',
  appName: 'SWAR',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
