/**
 * Vá @vietmap/vietmap-gl-react-native cho React Native 0.88 — chạy tự động sau
 * `npm install` (postinstall). Chạy lại nhiều lần cũng không sao.
 *
 * AnimatedPoint (dùng cho chấm "vị trí của tôi") kế thừa AnimatedWithChildren
 * nhưng gán `this._listeners = {}`, đè lên `_listeners` (Map) của RN 0.88
 * → "undefined is not a function" ở AnimatedNode.__callListeners. Đổi sang tên
 * riêng `_pointListeners`.
 *
 * EventEmitter.java (gửi sự kiện vị trí lên JS) gọi getReactNativeHost() của
 * kiến trúc cũ → RN 0.88 ném "You should not use ReactNativeHost directly in
 * the New Architecture" mỗi lần có vị trí GPS mới → app tự thoát. Dùng
 * getReactHost() (kiến trúc mới), không được thì dùng context của module.
 */
const fs = require('fs');
const path = require('path');

const goc = path.join(__dirname, '..', 'node_modules', '@vietmap', 'vietmap-gl-react-native');
const tep = [
  'src/utils/animated/AnimatedPoint.ts',
  'lib/module/utils/animated/AnimatedPoint.js',
  'lib/commonjs/utils/animated/AnimatedPoint.js',
];

let sua = 0;
for (const t of tep) {
  const p = path.join(goc, t);
  if (!fs.existsSync(p)) continue;
  const cu = fs.readFileSync(p, 'utf8');
  const moi = cu.replace(/this\._listeners\b/g, 'this._pointListeners');
  if (moi !== cu) {
    fs.writeFileSync(p, moi);
    sua++;
  }
}
const emitter = path.join(goc, 'android/src/main/java/org/maplibre/reactnative/events/EventEmitter.java');
if (fs.existsSync(emitter)) {
  const cu = fs.readFileSync(emitter, 'utf8');
  const moi = cu.replace(
    /return reactApplication\s*\.getReactNativeHost\(\)\s*\.getReactInstanceManager\(\)\s*\.getCurrentReactContext\(\);/,
    `// [va-vietmap] kiến trúc mới: không dùng ReactNativeHost
            try {
                com.facebook.react.ReactHost host = reactApplication.getReactHost();
                ReactContext ctx = host != null ? host.getCurrentReactContext() : null;
                if (ctx != null) return ctx;
            } catch (Throwable ignored) {
            }
            return reactApplicationContext;`,
  );
  if (moi !== cu) {
    fs.writeFileSync(emitter, moi);
    sua++;
  }
}

console.log(`va-vietmap: đã vá ${sua} tệp`);
