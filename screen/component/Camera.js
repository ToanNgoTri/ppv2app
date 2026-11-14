import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Image,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useCodeScanner,
} from 'react-native-vision-camera';
import { useNavigation, useRoute } from '@react-navigation/native';
import ImageResizer from '@bam.tech/react-native-image-resizer';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { supabase } from '../lib.js';
import { useNetInfo } from '@react-native-community/netinfo';
import { launchImageLibrary } from 'react-native-image-picker';

export function CameraComponent() {
  const [qrValue, setQrValue] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [loading, setLoading] = useState(true);

  const [isCameraActive, setIsCameraActive] = useState(true);

  const { hasPermission, requestPermission } = useCameraPermission();
  const camera = useRef(null);
  const device = useCameraDevice('back');

  const navigation = useNavigation();
  const route = useRoute();

  // ✅ Hook quét mã QR
  const codeScanner = useCodeScanner({
    codeTypes: ['qr', 'ean-13', 'code-128'],
    onCodeScanned: codes => {
      if (codes.length > 0 && !qrValue) {
        const value = codes[0].value;
        // console.log('Mã quét được:', value);
        setQrValue(value);
        // console.log('value',value);
      }
    },
  });

  const netInfo = useNetInfo();
  let internetConnected = netInfo.isConnected;

  useFocusEffect(
    useCallback(() => {
      setIsCameraActive(true); // Activate camera on focus
      return () => setIsCameraActive(false); // Deactivate camera on blur
    }, []),
  );

  useEffect(() => {
    // setIsCameraActive(true);
    (async () => {
      if (!hasPermission) {
        await requestPermission();
      }
      setLoading(false);
    })();
    // return () => {
    //   setIsCameraActive(false);
    // };
  }, [hasPermission]);

  // ✅ Gửi QR về màn hình trước
  useEffect(() => {
    async function getHSHK(cc) {
      const { data, error } = await supabase
        .from('population')
        .select('SOHOK')
        .eq('CCCD', cc)
        .single();
      // .single(); // chỉ lấy 1 dòng

      if (error) {
        console.log('Lỗi Supabase:', error.message);
        return null;
      }
      return data?.SOHOK;
    }

    async function handleQR() {
      if (!qrValue) return;

      console.log('qrValue1', qrValue);

      const { data, error } = await supabase
        .from('qrvalue')
        .update({ value: qrValue })
        .eq('id', '12345678');

      const parseCitizenData = str => {
        const parts = str.split('|');
        return {
          CCCD: parts[0]?.toUpperCase() || '',
        };
      };

      const citizen = parseCitizenData(qrValue);
      // console.log('qrValue',qrValue);
      // console.log('citizen',citizen);

      if (route.params?.onGoBack) {
        // ✅ Trả dữ liệu về màn trước (callback)
        route.params.onGoBack({ qrValue });
        navigation.goBack();
      } else {
        // ✅ Lấy số hộ khẩu rồi chuyển sang màn getOneFamily
        const sohkNumber = await getHSHK(citizen.CCCD);
        // console.log('SOHOK:', sohkNumber);

        if (sohkNumber) {
          navigation.push('getOneFamily', {
            screen: sohkNumber,
            CCCD: citizen.CCCD,
          });
        } else {
          Alert.alert('Thông báo', `Không có thông tin công dân được tìm thấy`);
        }
      }
    }

    handleQR();
  }, [qrValue]);

  // ✅ Chụp ảnh và giảm dung lượng
  const capturePhoto = async () => {
    try {
      if (!camera.current) return;
      const photoData = await camera.current.takePhoto({
        qualityPrioritization: 'speed',
        flash: 'off',
        skipMetadata: true,
        enableShutterSound: false,
      });

      const originalPath = 'file://' + photoData.path;
      // console.log('Ảnh gốc:', originalPath);

      // ⚙️ Giảm kích thước ảnh
      const resized = await ImageResizer.createResizedImage(
        originalPath,
        800, // Chiều rộng tối đa
        600, // Chiều cao tối đa
        'JPEG',
        80, // Chất lượng
        0, // Xoay ảnh
        undefined,
        false,
        { mode: 'cover', onlyScaleDown: true },
      );

      // Kiểm tra dung lượng (tùy chọn)
      const stat = await RNFS.stat(resized.uri);
      // console.log('✅ Ảnh sau nén:', resized.uri, '≈', Math.round(stat.size / 1024), 'KB');

      setPhoto(resized.uri);
    } catch (e) {
      console.error('Lỗi chụp ảnh hoặc nén:', e);
    }
  };

  // ✅ Mở màn hình cắt ảnh cho ảnh vừa chụp / vừa chọn
  const openCrop = (uri = photo) => {
    if (!uri) return;
    navigation.push('CropImage', {
      uri,
      onDone: cropped => setPhoto(cropped),
    });
  };

  // ✅ Chọn ảnh và gửi về màn hình trước
  const choseImage = () => {
    if (route.params?.onGoBack && photo) {
      route.params.onGoBack({ photo });
    }
    navigation.goBack();
  };

  // Trạng thái xin quyền
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#007AFF" />
        <Text style={styles.text}>Đang kiểm tra quyền camera...</Text>
      </View>
    );
  }

  if (!hasPermission) {
    return (
      <View style={styles.center}>
        <Text style={styles.text}>Không có quyền truy cập camera</Text>
        <TouchableOpacity
          onPress={requestPermission}
          style={[
            styles.retryButton,
            { backgroundColor: '#007AFF', marginTop: 20 },
          ]}
        >
          <Text style={{ color: '#fff' }}>Cấp quyền</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.center}>
        <Text style={styles.text}>Không tìm thấy camera sau</Text>
      </View>
    );
  }

  const pickImageFromGallery = async () => {
    try {
      console.log('a');

      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        selectionLimit: 1,
      });

      if (result.didCancel) return;

      if (result.errorCode) {
        console.log('Lỗi chọn ảnh:', result.errorMessage);
        return;
      }

      const uri = result.assets?.[0]?.uri;
      if (uri) {
        setPhoto(uri); // dùng lại preview luôn
      }
    } catch (error) {
      console.log('Lỗi:', error);
    }
  };

  // ✅ Giao diện chính
  return (
    <View style={styles.container}>
      {!internetConnected ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            opacity: 0.7,
            backgroundColor: 'black',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 10,
          }}
        >
          <Text
            style={{
              color: 'white',
              marginBottom: 15,
              fontWeight: 'bold',
            }}
          >
            Vui lòng kiểm tra kết nối mạng ...
          </Text>
          <ActivityIndicator size="large" color="white"></ActivityIndicator>
        </View>
      ) : (
        <>
          {!photo ? (
            <>
              <Camera
                ref={camera}
                style={StyleSheet.absoluteFill}
                device={device}
                isActive={isCameraActive}
                codeScanner={codeScanner}
                photo={true}
                video={false}
                frameProcessorFps={5}
                photoQualityBalance={'speed'}
                focusable={true}
                enableZoomGesture
                focusDepth={0.5}
              />
              {route.params && (
                <View style={styles.bottomBar}>
                  {/* LEFT */}
                  <View style={{ flex: 1, alignItems: 'flex-start' }}>
                    <TouchableOpacity
                      style={styles.galleryButton}
                      onPress={pickImageFromGallery}
                    >
                      <Text style={{ color: '#fff' }}>Thư viện</Text>
                    </TouchableOpacity>
                  </View>

                  {/* CENTER */}
                  <View style={{ flex: 1, alignItems: 'center' }}>
                    <TouchableOpacity
                      style={styles.captureButton}
                      onPress={capturePhoto}
                    >
                      <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                        Chụp
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* RIGHT (để trống cho cân layout) */}
                  <View style={{ flex: 1 }} />
                </View>
              )}
              {/* Mở từ nút giữa thanh tab (chế độ quét QR): thêm lối vào nhận diện mặt */}
              {!route.params && (
                <View style={styles.bottomBar}>
                  <View style={{ flex: 1, alignItems: 'center' }}>
                    <TouchableOpacity
                      style={styles.faceButton}
                      onPress={() => navigation.replace('faceSearch')}
                    >
                      <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                        👤 Nhận diện khuôn mặt
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </>
          ) : (
            <View style={styles.preview}>
              <Image source={{ uri: photo }} style={styles.imagePreview} />

              <View style={styles.previewActions}>
                <TouchableOpacity
                  onPress={() => openCrop()}
                  style={styles.cropButton}
                >
                  <Text style={{ color: '#fff' }}>✂️ Cắt ảnh</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={choseImage}
                  style={styles.agreeButton}
                >
                  <Text style={{ color: '#fff' }}>Đồng ý</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.previewActions}>
                <TouchableOpacity
                  onPress={pickImageFromGallery}
                  style={styles.galleryButton}
                >
                  <Text style={{ color: '#fff' }}>Chọn ảnh khác</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setPhoto(null)}
                  style={styles.retryButton}
                >
                  <Text style={{ color: '#fff' }}>Chụp lại</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  text: { color: '#fff', marginTop: 10 },
  captureButton: {
    backgroundColor: 'red',
    padding: 20,
    borderRadius: 50, // 👉 làm nút tròn kiểu camera
    alignItems: 'center',
    justifyContent: 'center',
  },
  preview: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  imagePreview: { width: '90%', height: '60%', borderRadius: 10 },
  previewActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  cropButton: {
    backgroundColor: '#0EA5E9',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButton: {
    backgroundColor: '#FF3B30',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  agreeButton: {
    backgroundColor: '#0ACC00',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 40,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  faceButton: {
    backgroundColor: 'rgba(0, 200, 83, 0.9)',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 24,
  },
  galleryButton: {
    backgroundColor: '#888',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
});
