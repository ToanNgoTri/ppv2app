// Login.js
import 'react-native-url-polyfill/auto';
import { useEffect, useState } from 'react';
import {
  TouchableOpacity,
  Text,
  TextInput,
  Alert,
  ActivityIndicator,
  StyleSheet,
  Keyboard,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Image,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from './lib.js';
import { getBoundAccount, bindAccount } from '../utils/deviceAccount';
import { dangNhapGoogle, dangXuatGoogle } from '../utils/googleDangNhap';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loadingLogin, setLoadingLogin] = useState(false);
  const [loadingSignup, setLoadingSignup] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);

  // Tài khoản đã gắn với máy (null = máy mới, cho phép đăng ký/đăng nhập tự do)
  const [bound, setBound] = useState(null);

  const navigation = useNavigation();
  const dangBan = loadingLogin || loadingSignup || loadingGoogle;

  useEffect(() => {
    getBoundAccount().then(acc => {
      if (acc) {
        setBound(acc);
        setEmail(acc.email);
      }
    });
  }, []);

  // 🔧 FIX: Bỏ onAuthStateChange ở đây hoàn toàn
  //    Session check đã được xử lý ở StackNavigator (initialRouteName)
  //    → không còn risk navigate khi navigator chưa mount

  async function signIn() {
    try {
      setLoadingLogin(true);
      const acc = await getBoundAccount();
      if (acc && email.trim().toLowerCase() !== acc.email) {
        throw new Error(`Máy này chỉ dùng được tài khoản ${acc.email}`);
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      if (acc && data?.user?.id !== acc.id) {
        await supabase.auth.signOut({ scope: 'local' });
        throw new Error(`Máy này chỉ dùng được tài khoản ${acc.email}`);
      }
      await bindAccount(data.user);

      // Navigate sau khi login thành công — navigator đã mount sẵn rồi nên an toàn
      try {
        navigation.reset({
          index: 0,
          routes: [{ name: 'HomeStack' }],
        });
      } catch (navErr) {
        console.error('Navigation reset failed:', navErr);
        Alert.alert('Lỗi', 'Không thể chuyển trang. Vui lòng thử lại.');
      }
    } catch (err) {
      Alert.alert(
        'Lỗi đăng nhập',
        err.message === 'Invalid login credentials'
          ? 'Thông tin đăng nhập không đúng'
          : err.message,
      );
    } finally {
      setLoadingLogin(false);
    }
  }

  // Google (Gmail): cùng email với tài khoản đã có → Supabase gộp về đúng
  // tài khoản đó. Máy đã gắn chỉ nhận đúng tài khoản đã gắn.
  async function signInGoogle() {
    try {
      setLoadingGoogle(true);
      const user = await dangNhapGoogle();
      if (!user) return; // bấm huỷ
      const acc = await getBoundAccount();
      if (acc && user.id !== acc.id) {
        await supabase.auth.signOut({ scope: 'local' });
        await dangXuatGoogle();
        throw new Error(`Máy này chỉ dùng được tài khoản ${acc.email}`);
      }
      await bindAccount(user);
      navigation.reset({ index: 0, routes: [{ name: 'HomeStack' }] });
    } catch (err) {
      Alert.alert('Lỗi đăng nhập Google', err.message);
    } finally {
      setLoadingGoogle(false);
    }
  }

  async function signUp() {
    try {
      setLoadingSignup(true);
      if (await getBoundAccount()) {
        throw new Error('Máy này đã gắn với một tài khoản, không thể đăng ký thêm');
      }
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      Alert.alert('Thông báo', 'Kiểm tra email để xác nhận đăng ký');
    } catch (err) {
      Alert.alert(
        'Lỗi đăng ký',
        err.message === 'Password should be at least 6 characters.'
          ? 'Password phải có ít nhất 6 ký tự'
          : err.message,
      );
    } finally {
      setLoadingSignup(false);
      setPassword('');
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <TouchableOpacity
        style={{ flex: 1 }}
        activeOpacity={1}
        onPress={() => Keyboard.dismiss()}
      >
        <ImageBackground
          source={require('../asset/BG.jpg')}
          style={styles.container}
          resizeMode="cover"
        >
          <Text style={styles.title}>Đăng nhập</Text>

          <TextInput
            style={styles.input}
            placeholder="Nhập Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            placeholderTextColor="gray"
            editable={!bound}
          />

          <TextInput
            style={styles.input}
            placeholder="Nhập Mật khẩu"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            placeholderTextColor="gray"
            textContentType="none"
          />

          <TouchableOpacity
            style={styles.button}
            onPress={signIn}
            disabled={dangBan}
          >
            {loadingLogin ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Đăng nhập</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.google]}
            onPress={signInGoogle}
            disabled={dangBan}
          >
            {loadingGoogle ? (
              <ActivityIndicator color="#333" />
            ) : (
              <View style={styles.googleRow}>
                <Image
                  source={require('../asset/google-g.png')}
                  style={styles.googleIcon}
                />
                <Text style={styles.googleText}>Đăng nhập bằng Google</Text>
              </View>
            )}
          </TouchableOpacity>

          {!bound && (
            <TouchableOpacity
              style={[styles.button, styles.secondary]}
              onPress={signUp}
              disabled={dangBan}
            >
              {loadingSignup ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>Đăng ký</Text>
              )}
            </TouchableOpacity>
          )}
        </ImageBackground>
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 20,
    textAlign: 'center',
    color: '#ffffff',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    color: 'black',
  },
  button: {
    backgroundColor: '#0066FF',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  secondary: { backgroundColor: '#444' },
  google: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#dadce0' },
  googleText: { color: '#333', fontWeight: '600' },
  googleRow: { flexDirection: 'row', alignItems: 'center' },
  googleIcon: { width: 20, height: 20, marginRight: 10 },
  buttonText: { color: '#fff', fontWeight: '600' },
});