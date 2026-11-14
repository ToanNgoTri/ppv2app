import AsyncStorage from '@react-native-async-storage/async-storage';

// Mỗi máy chỉ gắn với MỘT tài khoản. Lần đăng nhập thành công đầu tiên sẽ ghi
// tài khoản vào đây; từ đó về sau:
//  - mất mạng / không kiểm tra được phiên → vẫn vào thẳng app, không về Login
//  - nếu buộc phải về Login (phiên bị thu hồi thật) → chỉ đăng nhập lại đúng
//    tài khoản này, ẩn nút Đăng ký
const KEY = 'deviceBoundAccount';

export async function getBoundAccount() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function bindAccount(user) {
  if (!user?.id) return;
  const existing = await getBoundAccount();
  if (existing) return; // đã gắn thì không bao giờ ghi đè
  await AsyncStorage.setItem(
    KEY,
    JSON.stringify({ id: user.id, email: (user.email || '').toLowerCase() }),
  );
}
