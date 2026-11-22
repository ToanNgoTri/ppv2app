// Đăng nhập bằng tài khoản Google (Gmail) → phiên Supabase qua signInWithIdToken.
//
// Cấu hình một lần (xem README hoặc ghi chú ở GOOGLE_WEB_CLIENT_ID, screen/lib.js):
//  1. Google Cloud Console → APIs & Services → Credentials:
//     - OAuth client "Web application"  → lấy Client ID (dán vào GOOGLE_WEB_CLIENT_ID)
//     - OAuth client "Android": package của app + SHA-1 khoá ký (debug.keystore)
//  2. Supabase → Authentication → Sign In / Providers → Google: bật, dán Web
//     Client ID + Secret; ô "Authorized Client IDs" thêm Web Client ID.
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { supabase, GOOGLE_WEB_CLIENT_ID } from '../screen/lib.js';

let daCauHinh = false;
function cauHinh() {
  if (daCauHinh) return;
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error(
      'Chưa cấu hình đăng nhập Google (GOOGLE_WEB_CLIENT_ID trong screen/lib.js).',
    );
  }
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  daCauHinh = true;
}

/**
 * Mở hộp chọn tài khoản Google rồi đăng nhập Supabase.
 * Trả user Supabase, hoặc null nếu người dùng bấm huỷ.
 */
export async function dangNhapGoogle() {
  cauHinh();
  try {
    await GoogleSignin.hasPlayServices({
      showPlayServicesUpdateDialog: true,
    });
    // Luôn hiện hộp chọn tài khoản (không tự lấy tài khoản lần trước).
    await GoogleSignin.signOut().catch(() => {});
    const res = await GoogleSignin.signIn();
    if (!isSuccessResponse(res)) return null; // huỷ
    const idToken = res.data?.idToken;
    if (!idToken) throw new Error('Google không trả idToken');
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });
    if (error) throw error;
    return data.user;
  } catch (err) {
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) return null;
      if (err.code === statusCodes.IN_PROGRESS) return null;
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new Error('Máy không có Google Play Services');
      }
      if (String(err.code) === '10' || /DEVELOPER_ERROR/.test(err.message)) {
        throw new Error(
          'Google từ chối (DEVELOPER_ERROR): kiểm tra OAuth client Android (package + SHA-1) và Web Client ID.',
        );
      }
    }
    throw err;
  }
}

/** Gọi kèm khi đăng xuất để lần sau Google hỏi lại tài khoản. */
export async function dangXuatGoogle() {
  try {
    if (daCauHinh || GOOGLE_WEB_CLIENT_ID) {
      cauHinh();
      await GoogleSignin.signOut();
    }
  } catch {}
}
