import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/** Một khuôn mặt tìm thấy trong ảnh. */
export type DetectedFace = {
  /** [x1, y1, x2, y2] theo toạ độ ảnh đã xoay đúng chiều (width x height bên dưới). */
  box: number[];
  /** Độ chắc chắn đây là khuôn mặt, 0..1. */
  score: number;
  /** Vector 512 chiều (MobileFaceNet, buffalo_s), độ dài 1. */
  embedding: number[];
};

export type DetectResult = {
  /** Kích thước ảnh sau khi xoay theo EXIF (có thể đã thu nhỏ). */
  width: number;
  height: number;
  /** Mặt to trước. */
  faces: DetectedFace[];
};

export interface Spec extends TurboModule {
  /**
   * Tìm khuôn mặt và tính vector NGAY TRÊN MÁY (onnxruntime, không gửi ảnh đi
   * đâu). uri: file://... hoặc content://... Chạy ở luồng nền.
   */
  detect(uri: string, maxFaces: number): Promise<DetectResult>;
}

// Chỉ có trên Android; iOS chưa làm nên trả null thay vì làm sập app.
export default TurboModuleRegistry.get<Spec>('FaceRecognizer');
