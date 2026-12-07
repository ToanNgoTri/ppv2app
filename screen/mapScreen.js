import React, { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Modal,
  View,
  TouchableOpacity,
  Text,
  Platform,
  ScrollView,
  ActivityIndicator,
  PermissionsAndroid,
  StatusBar,
} from 'react-native';
import {
  MapView,
  Camera,
  ShapeSource,
  CircleLayer,
  SymbolLayer,
  UserLocation,
} from '@vietmap/vietmap-gl-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, VIETMAP_KEY } from './lib.js';
import { Item } from './component/itemCrime.js';

// Bản đồ đối tượng — nền Vietmap qua SDK riêng của Vietmap
// (@vietmap/vietmap-gl-react-native, nhánh của MapLibre). KHÔNG dùng MapLibre
// gốc được: ô vector của Vietmap mã hoá riêng → MapLibre báo "invalid tag" ở
// lớp Bản đồ (lớp Vệ tinh là ảnh nên vẫn chạy). Google Maps thì không bán dịch
// vụ cho tài khoản ở Việt Nam.
// Mỗi đối tượng có LOCATION ("lat, lng") là một chấm đỏ kèm tên; bấm → xem thông tin.

const kieuBanDo = ma => `https://maps.vietmap.vn/maps/styles/${ma}/style.json?apikey=${VIETMAP_KEY}`;
const LOP = [
  ['tm', 'Bản đồ'], // street
  ['hm', 'Vệ tinh'], // hybrid: ảnh vệ tinh + tên đường
];
const HANG_GON = [107.217, 10.883]; // [kinh độ, vĩ độ]

function parseLocation(s) {
  const [lat, lng] = String(s || '')
    .split(',')
    .map(x => parseFloat(x.trim()));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lng, lat];
}

export function MapScreen() {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lop, setLop] = useState('tm');
  const [subject, setSubject] = useState(null);
  // Nhiều đối tượng cùng một chỗ (cùng nhà): bấm chấm → chọn người cần xem.
  const [chon, setChon] = useState(null);
  // Chấm "vị trí của tôi" chỉ bật khi đã có quyền vị trí (bật khi chưa có quyền
  // thì lớp vị trí của MapLibre có thể lỗi).
  const [coQuyenViTri, setCoQuyenViTri] = useState(Platform.OS === 'ios');

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION)
      .then(r => setCoQuyenViTri(r === PermissionsAndroid.RESULTS.GRANTED))
      .catch(() => {});
  }, []);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from('crime').select('LOCATION, CCCD, HOTEN');
      if (error) console.error('Lỗi khi lấy dữ liệu:', error);
      setRows(data || []);
      setLoading(false);
    })();
  }, []);

  // Gộp các đối tượng TRÙNG TOẠ ĐỘ thành một chấm (thường là người cùng nhà):
  // nếu để riêng, các chấm chồng khít lên nhau, nhãn sau bị ẩn vì đè nhãn trước
  // và bấm vào chỉ ra một người.
  const geojson = useMemo(() => {
    const nhom = new Map();
    for (const r of rows) {
      const toaDo = parseLocation(r.LOCATION);
      if (!toaDo) continue;
      const khoa = toaDo.map(v => v.toFixed(6)).join(',');
      if (!nhom.has(khoa)) nhom.set(khoa, { toaDo, ds: [] });
      nhom.get(khoa).ds.push({ cccd: r.CCCD, ten: r.HOTEN || '' });
    }
    return {
      type: 'FeatureCollection',
      features: [...nhom.entries()].map(([khoa, { toaDo, ds }]) => {
        const ten = ds.map(d => d.ten);
        return {
          type: 'Feature',
          id: khoa,
          properties: {
            so: ds.length,
            ds: JSON.stringify(ds),
            ten:
              ten.length <= 3
                ? ten.join('\n')
                : `${ten.slice(0, 2).join('\n')}\n+${ten.length - 2} người khác`,
          },
          geometry: { type: 'Point', coordinates: toaDo },
        };
      }),
    };
  }, [rows]);

  async function moDoiTuong(cccd) {
    setChon(null);
    const { data } = await supabase.from('crime').select('*').eq('CCCD', cccd).maybeSingle();
    if (data) setSubject(data);
  }

  function onPressDoiTuong(e) {
    let ds = [];
    try {
      ds = JSON.parse(e.features?.[0]?.properties?.ds || '[]');
    } catch {}
    if (ds.length === 1) moDoiTuong(ds[0].cccd);
    else if (ds.length > 1) setChon(ds);
  }

  return (
    <View style={styles.container}>
      <MapView
        style={StyleSheet.absoluteFill}
        mapStyle={kieuBanDo(lop)}
        logoEnabled={false}
        attributionPosition={{ bottom: 8, right: 8 }}
        compassEnabled
        compassViewMargins={{ x: 12, y: insets.top + 60 }}
      >
        <Camera defaultSettings={{ centerCoordinate: HANG_GON, zoomLevel: 13 }} />
        {coQuyenViTri && <UserLocation />}
        <ShapeSource
          id="doi-tuong"
          shape={geojson}
          onPress={onPressDoiTuong}
          hitbox={{ width: 24, height: 24 }}
        >
          {/* SDK Vietmap không nhận circleStrokeColor/Width → viền trắng vẽ bằng
              một chấm trắng lớn hơn đặt dưới chấm đỏ. */}
          <CircleLayer
            id="doi-tuong-vien"
            style={{
              circleRadius: ['case', ['>', ['get', 'so'], 1], 13, 9],
              circleColor: '#ffffff',
            }}
          />
          <CircleLayer
            id="doi-tuong-cham"
            aboveLayerID="doi-tuong-vien"
            style={{
              circleRadius: ['case', ['>', ['get', 'so'], 1], 11, 7],
              circleColor: '#dc2626',
            }}
          />
          {/* Số người ở giữa chấm gộp */}
          <SymbolLayer
            id="doi-tuong-so"
            aboveLayerID="doi-tuong-cham"
            filter={['>', ['get', 'so'], 1]}
            style={{
              textField: ['to-string', ['get', 'so']],
              textFont: ['Roboto Medium'],
              textSize: 12,
              textColor: '#ffffff',
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
          <SymbolLayer
            id="doi-tuong-ten"
            style={{
              textField: ['get', 'ten'],
              // Font phải có trên máy chủ glyph của Vietmap (font mặc định
              // không có → nhãn không hiện).
              textFont: ['Roboto Medium'],
              textSize: 11,
              textOffset: [0, 1.3],
              textAnchor: 'top',
              textColor: '#111827',
              textHaloColor: '#ffffff',
              textHaloWidth: 1.5,
              textOptional: true,
            }}
          />
        </ShapeSource>
      </MapView>

      {/* Đổi lớp bản đồ */}
      <View style={[styles.layerBox, { top: insets.top + 10 }]}>
        {LOP.map(([ma, nhan]) => (
          <TouchableOpacity
            key={ma}
            onPress={() => setLop(ma)}
            style={[styles.layerBtn, lop === ma && styles.layerOn]}
          >
            <Text style={[styles.layerText, lop === ma && { color: 'white' }]}>{nhan}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading && (
        <View style={[styles.loading, { top: insets.top + 60 }]}>
          <ActivityIndicator color="#1d4ed8" />
          <Text style={{ marginLeft: 8, color: '#333' }}>Đang tải vị trí đối tượng…</Text>
        </View>
      )}

      {/* Chọn một người trong số các đối tượng cùng chỗ */}
      <Modal transparent animationType="fade" visible={!!chon} onRequestClose={() => setChon(null)}>
        <TouchableOpacity style={styles.chonNen} activeOpacity={1} onPress={() => setChon(null)}>
          <View style={styles.chonHop}>
            <Text style={styles.chonTieuDe}>{chon?.length} đối tượng ở cùng vị trí</Text>
            {chon?.map(d => (
              <TouchableOpacity key={d.cccd} style={styles.chonDong} onPress={() => moDoiTuong(d.cccd)}>
                <Text style={styles.chonTen}>{d.ten}</Text>
                <Text style={styles.chonCccd}>CCCD {d.cccd} ›</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        animationType="slide"
        visible={!!subject}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setSubject(null)}
      >
        <View style={{ flex: 1, backgroundColor: '#f0f4f4' }}>
          {/* Android vẽ tràn dưới status bar → chừa chiều cao status bar; iOS pageSheet thì không.
              Dùng StatusBar.currentHeight vì trong tab Tìm đối tượng insets.top bị đặt = 0. */}
          <View
            style={[
              styles.modalHeader,
              {
                height: 60 + (Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0),
                paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0,
              },
            ]}
          >
            <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#000' }}>Thông tin đối tượng</Text>
            <TouchableOpacity onPress={() => setSubject(null)} style={styles.closeBtn}>
              <Text style={{ fontSize: 20, fontWeight: 'bold' }}>X</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 16 }}
            keyboardShouldPersistTaps="handled"
          >
            {subject && <Item item={subject} index={1} />}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  layerBox: {
    position: 'absolute',
    left: 10,
    flexDirection: 'row',
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 3,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  layerBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  layerOn: { backgroundColor: '#1d4ed8' },
  layerText: { fontSize: 13, fontWeight: '600', color: '#333' },
  loading: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    elevation: 4,
  },
  chonNen: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 24 },
  chonHop: { backgroundColor: 'white', borderRadius: 12, paddingVertical: 8, elevation: 6 },
  chonTieuDe: { fontSize: 15, fontWeight: '700', color: '#111827', paddingHorizontal: 16, paddingVertical: 10 },
  chonDong: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  chonTen: { fontSize: 15, fontWeight: '600', color: '#111827' },
  chonCccd: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    backgroundColor: 'rgba(140, 184, 184, 1)',
    elevation: 2,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(187, 203, 203, 1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
