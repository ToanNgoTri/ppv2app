import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { launchImageLibrary } from 'react-native-image-picker';
import { searchFace } from '../utils/faceApi';

const BOX_COLORS = ['#00e676', '#ffea00', '#40c4ff', '#ff6e40', '#e040fb'];

// Ngưỡng cosine (buffalo_s + làm mịn trước khi căn mặt), đo trên kho
// imageCrime: đúng người trung vị ~0.92; người KHÁC giống nhất tới ~0.51.
function level(sim) {
  if (sim >= 0.6) return { text: 'Rất giống', color: '#2e7d32' };
  if (sim >= 0.45) return { text: 'Có thể', color: '#ef6c00' };
  return { text: 'Ít giống', color: '#757575' };
}

export function FaceSearch() {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const [photo, setPhoto] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  async function run(uri) {
    setPhoto(uri);
    setResult(null);
    setLoading(true);
    try {
      setResult(await searchFace(uri));
    } catch (e) {
      Alert.alert('Không nhận diện được', e.message);
    } finally {
      setLoading(false);
    }
  }

  const takePhoto = () =>
    navigation.push('Camera', {
      onGoBack: ({ photo: uri }) => uri && run(uri),
    });

  // Ảnh chọn từ thư viện thường là ảnh to, có nhiều người hoặc nhiều chữ (ảnh
  // Zalo, ảnh chụp màn hình) → cho cắt lấy đúng khuôn mặt cần tìm trước khi
  // nhận diện, giống bước chụp (màn Camera có nút "Cắt ảnh").
  const pickPhoto = async () => {
    const r = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1 });
    const uri = r.assets?.[0]?.uri;
    if (!uri) return;
    navigation.push('CropImage', {
      uri,
      onDone: cropped => cropped && run(cropped),
    });
  };

  const openSubject = cccd =>
    navigation.navigate('HomeStack', {
      screen: 'Tìm đối tượng',
      params: { cccd, at: Date.now() },
    });

  const imgW = width - 32;
  const imgH = result ? (imgW * result.cao) / result.rong : imgW * 0.75;
  const scale = result ? imgW / result.rong : 1;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.btn, { backgroundColor: '#00c853' }]} onPress={takePhoto}>
          <Text style={styles.btnText}>📷 Chụp ảnh</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, { backgroundColor: '#546e7a' }]} onPress={pickPhoto}>
          <Text style={styles.btnText}>🖼 Chọn ảnh</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.note}>
        Kết quả chỉ là gợi ý. Cán bộ phải tự đối chiếu ảnh và giấy tờ trước khi
        kết luận.
      </Text>

      {photo && (
        <View style={{ width: imgW, height: imgH, marginTop: 12 }}>
          <Image source={{ uri: photo }} style={{ width: imgW, height: imgH }} resizeMode="contain" />
          {result?.mat.map((m, i) => {
            const [x1, y1, x2, y2] = m.khung;
            return (
              <View
                key={i}
                style={{
                  position: 'absolute',
                  left: x1 * scale,
                  top: y1 * scale,
                  width: (x2 - x1) * scale,
                  height: (y2 - y1) * scale,
                  borderWidth: 2,
                  borderColor: BOX_COLORS[i % BOX_COLORS.length],
                }}
              >
                <Text style={[styles.boxLabel, { backgroundColor: BOX_COLORS[i % BOX_COLORS.length] }]}>
                  {i + 1}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {loading && (
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <ActivityIndicator size="large" color="#00c853" />
          <Text style={{ color: '#bbb', marginTop: 8 }}>Đang nhận diện…</Text>
        </View>
      )}

      {result && result.mat.length === 0 && (
        <Text style={styles.empty}>Không thấy khuôn mặt nào trong ảnh. Hãy chụp gần, rõ mặt, đủ sáng.</Text>
      )}

      {result?.mat.map((m, i) => (
        <View key={i} style={{ marginTop: 16 }}>
          <Text style={[styles.faceTitle, { color: BOX_COLORS[i % BOX_COLORS.length] }]}>
            Khuôn mặt {i + 1}
          </Text>
          {m.ket_qua.length === 0 ? (
            <Text style={styles.empty}>Không có đối tượng nào đủ giống.</Text>
          ) : (
            m.ket_qua.map(k => {
              const lv = level(k.do_giong);
              return (
                <TouchableOpacity key={k.CCCD} style={styles.card} onPress={() => openSubject(k.CCCD)}>
                  <Image source={{ uri: k.anh }} style={styles.thumb} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.name}>{k.HOTEN || '(không có trong bảng đối tượng)'}</Text>
                    <Text style={styles.info}>CCCD: {k.CCCD}</Text>
                    {!!k.NAMSINH && <Text style={styles.info}>Ngày sinh: {k.NAMSINH}</Text>}
                    {!!k.NOITHTRU && <Text style={styles.info} numberOfLines={2}>{k.NOITHTRU}</Text>}
                  </View>
                  <View style={{ alignItems: 'center', marginLeft: 6 }}>
                    <Text style={[styles.pct, { color: lv.color }]}>{Math.round(k.do_giong * 100)}%</Text>
                    <Text style={{ fontSize: 11, color: lv.color }}>{lv.text}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111' },
  row: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  note: { color: '#999', fontSize: 12, marginTop: 10, fontStyle: 'italic' },
  boxLabel: { position: 'absolute', top: -2, left: -2, paddingHorizontal: 4, fontSize: 11, fontWeight: 'bold', color: '#000' },
  faceTitle: { fontWeight: 'bold', fontSize: 15, marginBottom: 6 },
  empty: { color: '#bbb', marginTop: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e1e1e',
    borderRadius: 10,
    padding: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2c2c2c',
  },
  thumb: { width: 64, height: 80, borderRadius: 6, backgroundColor: '#333' },
  name: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  info: { color: '#bbb', fontSize: 12, marginTop: 2 },
  pct: { fontSize: 18, fontWeight: 'bold' },
});
