const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */

// @vietmap/vietmap-gl-react-native phát hành bản JS đã biên dịch (lib/) mà các
// tệp specs/*NativeComponent.js mất kiểu props → bộ sinh mã của RN báo "Could
// not find component config for native component". Gói có kèm mã nguồn TS gốc
// (src/, khai báo ở trường "source") — cho Metro đọc thẳng mã nguồn đó.
const VIETMAP = '@vietmap/vietmap-gl-react-native';
const VIETMAP_SRC = path.join(__dirname, 'node_modules', VIETMAP, 'src', 'index.ts');

const config = {
  resolver: {
    resolveRequest: (context, moduleName, platform) => {
      if (moduleName === VIETMAP) {
        return { type: 'sourceFile', filePath: VIETMAP_SRC };
      }
      return context.resolveRequest(context, moduleName, platform);
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
