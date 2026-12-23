import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.retromedia.simulator',
  appName: '旧影模拟器',
  webDir: 'dist',
  android: {
    backgroundColor: '#121417',
    allowMixedContent: true,
  },
};

export default config;
