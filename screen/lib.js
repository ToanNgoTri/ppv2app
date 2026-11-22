// // hang gon
import { createClient } from '@supabase/supabase-js'
import 'react-native-url-polyfill/auto' // nếu bạn dùng React Native CLI
import AsyncStorage from '@react-native-async-storage/async-storage';
// hang gon
const NEXT_PUBLIC_SUPABASE_URL = 'https://cppilyhbusukcmrwpvfc.supabase.co'
const NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY = 'sb_publishable_nX03uX-GanUfJf3UCFRfhw_9XyM2vHs'

const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY, {
  auth: { storage: AsyncStorage },
});
export { supabase }

// Đăng nhập Google (utils/googleDangNhap.js): Client ID loại "Web application"
// trên Google Cloud Console, dạng xxxx.apps.googleusercontent.com. Để trống =
// nút Google báo chưa cấu hình. Cùng Client ID đó dán vào Supabase → Auth →
// Providers → Google.
export const GOOGLE_WEB_CLIENT_ID = '';

// // population
// import { createClient } from '@supabase/supabase-js'
// import 'react-native-url-polyfill/auto' // nếu bạn dùng React Native CLI
// import AsyncStorage from '@react-native-async-storage/async-storage';
// // population
// const SUPABASE_URL = 'https://feuakoaglemujpwsspie.supabase.co'
// const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZldWFrb2FnbGVtdWpwd3NzcGllIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTk1Njg5NjYsImV4cCI6MjA3NTE0NDk2Nn0.kduWT_6GWnSyXKNCLPzGn1zcUaYO24Rtnx7fN9wtoO0'

// const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
//   auth: { storage: AsyncStorage },
// });
// export { supabase }