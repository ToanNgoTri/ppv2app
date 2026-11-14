package com.ppapp.face;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Nhận diện khuôn mặt trên máy, chép đúng quy trình của InsightFace (gói
 * buffalo_s) để vector tính ở điện thoại khớp với vector face-server đã quét
 * từ kho ảnh:
 *
 *   1. SCRFD-500M (det_500m.onnx) tìm mặt + 5 điểm mốc (2 mắt, mũi, 2 khoé miệng)
 *   2. Căn mặt về khung chuẩn 112x112 của ArcFace (biến đổi đồng dạng)
 *   3. MobileFaceNet (w600k_mbf.onnx) → vector 512 chiều, chuẩn hoá độ dài 1
 *
 * Java thuần, không dùng API Android, để chạy thử được trên máy tính (JVM) và
 * so với kết quả Python. Ảnh vào là mảng ARGB (như Bitmap.getPixels).
 */
public final class FacePipeline {

  public static final class Face {
    public final float[] box; // x1, y1, x2, y2 theo toạ độ ảnh gốc
    public final float score;
    public final float[] kps; // 5 điểm (x, y)
    public float[] embedding; // 512, độ dài 1

    Face(float[] box, float score, float[] kps) {
      this.box = box;
      this.score = score;
      this.kps = kps;
    }
  }

  private static final int DET_SIZE = 640;
  private static final int[] STRIDES = {8, 16, 32};
  private static final int NUM_ANCHORS = 2;
  private static final float DET_THRESH = 0.5f;
  private static final float NMS_THRESH = 0.4f;

  /** Khung chuẩn 5 điểm của ArcFace cho ảnh 112x112. */
  private static final float[] ARCFACE_DST = {
    38.2946f, 51.6963f, 73.5318f, 51.5014f, 56.0252f, 71.7366f, 41.5493f, 92.3655f, 70.7299f, 92.2041f,
  };

  private final OrtEnvironment env;
  private final OrtSession det;
  private final OrtSession rec;

  public FacePipeline(OrtEnvironment env, OrtSession det, OrtSession rec) {
    this.env = env;
    this.det = det;
    this.rec = rec;
  }

  /** Cạnh dài tối đa của ảnh đưa vào bước phát hiện (SCRFD chạy ở 640x640). */
  private static final int DET_MAX_SIDE = 640;

  /**
   * Tìm mọi khuôn mặt (to trước) và tính vector cho tối đa {@code maxFaces} mặt.
   *
   * Chống vân lưới (ảnh chụp lại màn hình) ở bước phát hiện: thu nhỏ theo khối
   * về cạnh dài <= 640, rồi làm mờ Gauss σ=1 bản dùng để phát hiện; vector tính
   * trên ảnh chưa làm mờ. Không thấy mặt thì thử: đệm viền 50% (mặt chiếm gần
   * hết khung), rồi làm mờ + đệm viền. GIỐNG detect_faces() trong
   * face-server/face_core.py.
   */
  public List<Face> run(int[] argb, int w, int h, int maxFaces) throws OrtException {
    int k = Math.max(1, (Math.max(w, h) + DET_MAX_SIDE - 1) / DET_MAX_SIDE);
    int bw = w / k, bh = h / k;
    int[] base = k > 1 ? areaDownscale(argb, w, h, k, bw, bh) : argb;

    int[] src = base;
    List<Face> faces = detect(gaussian(base, bw, bh, 1.0), bw, bh);
    if (faces.isEmpty()) faces = detectPadded(base, bw, bh);
    if (faces.isEmpty()) {
      src = blur(base, bw, bh);
      faces = detectPadded(src, bw, bh);
    }

    faces.sort((a, b) -> Float.compare(area(b.box), area(a.box)));
    if (faces.size() > maxFaces) faces = new ArrayList<>(faces.subList(0, maxFaces));
    for (Face f : faces) {
      f.embedding = embed(src, bw, bh, f.kps);
      // trả khung + điểm mốc theo toạ độ ảnh gốc
      for (int i = 0; i < 4; i++) f.box[i] *= k;
      for (int i = 0; i < 10; i++) f.kps[i] *= k;
    }
    return faces;
  }

  private static float area(float[] b) {
    return (b[2] - b[0]) * (b[3] - b[1]);
  }

  // ─── Phát hiện ──────────────────────────────────────────────────────────

  private List<Face> detectPadded(int[] argb, int w, int h) throws OrtException {
    int p = (int) (Math.max(w, h) * 0.5);
    int pw = w + 2 * p, ph = h + 2 * p;
    int[] padded = new int[pw * ph];
    java.util.Arrays.fill(padded, 0xFF808080);
    for (int y = 0; y < h; y++) System.arraycopy(argb, y * w, padded, (y + p) * pw + p, w);
    List<Face> faces = detect(gaussian(padded, pw, ph, 1.0), pw, ph);
    for (Face f : faces) {
      for (int i = 0; i < 4; i++) f.box[i] -= p;
      for (int i = 0; i < 10; i++) f.kps[i] -= p;
    }
    return faces;
  }

  private List<Face> detect(int[] argb, int w, int h) throws OrtException {
    // Thu nhỏ giữ tỉ lệ cho vừa 640x640, đặt góc trên-trái, phần thừa để đen.
    float imRatio = (float) h / w;
    int nw, nh;
    if (imRatio > 1f) {
      nh = DET_SIZE;
      nw = (int) (DET_SIZE / imRatio);
    } else {
      nw = DET_SIZE;
      nh = (int) (DET_SIZE * imRatio);
    }
    float detScale = (float) nh / h;

    int plane = DET_SIZE * DET_SIZE;
    float[] input = new float[3 * plane];
    float zero = (0f - 127.5f) / 128f;
    java.util.Arrays.fill(input, zero);
    float sx = (float) w / nw, sy = (float) h / nh;
    for (int y = 0; y < nh; y++) {
      float fy = (y + 0.5f) * sy - 0.5f;
      for (int x = 0; x < nw; x++) {
        float fx = (x + 0.5f) * sx - 0.5f;
        int c = bilinear(argb, w, h, fx, fy, true);
        int o = y * DET_SIZE + x;
        input[o] = (((c >> 16) & 0xFF) - 127.5f) / 128f; // R
        input[plane + o] = (((c >> 8) & 0xFF) - 127.5f) / 128f; // G
        input[2 * plane + o] = ((c & 0xFF) - 127.5f) / 128f; // B
      }
    }

    List<Face> found = new ArrayList<>();
    try (OnnxTensor t =
            OnnxTensor.createTensor(env, FloatBuffer.wrap(input), new long[] {1, 3, DET_SIZE, DET_SIZE});
        OrtSession.Result out = det.run(Collections.singletonMap(det.getInputNames().iterator().next(), t))) {
      for (int s = 0; s < STRIDES.length; s++) {
        int stride = STRIDES[s];
        FloatBuffer scores = ((OnnxTensor) out.get(s)).getFloatBuffer();
        FloatBuffer boxes = ((OnnxTensor) out.get(s + 3)).getFloatBuffer();
        FloatBuffer kps = ((OnnxTensor) out.get(s + 6)).getFloatBuffer();
        int fw = DET_SIZE / stride;
        int n = scores.limit();
        for (int i = 0; i < n; i++) {
          float score = scores.get(i);
          if (score < DET_THRESH) continue;
          int loc = i / NUM_ANCHORS;
          float cx = (loc % fw) * stride, cy = (loc / fw) * stride;
          float[] b = {
            (cx - boxes.get(i * 4) * stride) / detScale,
            (cy - boxes.get(i * 4 + 1) * stride) / detScale,
            (cx + boxes.get(i * 4 + 2) * stride) / detScale,
            (cy + boxes.get(i * 4 + 3) * stride) / detScale,
          };
          float[] k = new float[10];
          for (int j = 0; j < 5; j++) {
            k[j * 2] = (cx + kps.get(i * 10 + j * 2) * stride) / detScale;
            k[j * 2 + 1] = (cy + kps.get(i * 10 + j * 2 + 1) * stride) / detScale;
          }
          found.add(new Face(b, score, k));
        }
      }
    }
    return nms(found);
  }

  private static List<Face> nms(List<Face> faces) {
    faces.sort((a, b) -> Float.compare(b.score, a.score));
    List<Face> keep = new ArrayList<>();
    for (Face f : faces) {
      boolean ok = true;
      for (Face k : keep) {
        float xx1 = Math.max(f.box[0], k.box[0]), yy1 = Math.max(f.box[1], k.box[1]);
        float xx2 = Math.min(f.box[2], k.box[2]), yy2 = Math.min(f.box[3], k.box[3]);
        float inter = Math.max(0, xx2 - xx1 + 1) * Math.max(0, yy2 - yy1 + 1);
        float a1 = (f.box[2] - f.box[0] + 1) * (f.box[3] - f.box[1] + 1);
        float a2 = (k.box[2] - k.box[0] + 1) * (k.box[3] - k.box[1] + 1);
        if (inter / (a1 + a2 - inter) > NMS_THRESH) {
          ok = false;
          break;
        }
      }
      if (ok) keep.add(f);
    }
    return keep;
  }

  // ─── Căn mặt + vector ───────────────────────────────────────────────────

  /** Khoảng cách 2 mắt trong khung chuẩn 112x112. */
  private static final double TEMPLATE_EYE =
      Math.hypot(ARCFACE_DST[2] - ARCFACE_DST[0], ARCFACE_DST[3] - ARCFACE_DST[1]);

  /**
   * Làm mịn trước khi căn mặt: thu nhỏ theo khối k x k (k = mặt to gấp mấy lần
   * khung chuẩn) rồi làm mờ Gauss nhẹ. Căn mặt chỉ nội suy song tuyến, không lọc
   * trước, nên mặt to bị răng cưa và ảnh chụp lại màn hình giữ nguyên vân lưới —
   * vector lệch hẳn so với ảnh chụp người thật. GIỐNG HỆT embed_face() trong
   * face-server/face_core.py (cv2.resize INTER_AREA + GaussianBlur 5x5 sigma 0.6).
   */
  private float[] embed(int[] argb, int w, int h, float[] kps) throws OrtException {
    double eye = Math.hypot(kps[2] - kps[0], kps[3] - kps[1]);
    int k = Math.max(1, (int) Math.floor(eye / TEMPLATE_EYE));
    int[] img = argb;
    int iw = w, ih = h;
    if (k > 1) {
      iw = w / k;
      ih = h / k;
      img = areaDownscale(argb, w, h, k, iw, ih);
    }
    img = gaussian(img, iw, ih, 0.6);
    float[] sk = new float[10];
    for (int i = 0; i < 10; i++) sk[i] = kps[i] / k;
    return embedAligned(img, iw, ih, sk);
  }

  /** Trung bình từng khối k x k (đúng như cv2.resize INTER_AREA với hệ số nguyên). */
  private static int[] areaDownscale(int[] src, int w, int h, int k, int nw, int nh) {
    int[] out = new int[nw * nh];
    int n = k * k;
    for (int y = 0; y < nh; y++) {
      for (int x = 0; x < nw; x++) {
        int r = 0, g = 0, b = 0;
        for (int dy = 0; dy < k; dy++) {
          int row = (y * k + dy) * w + x * k;
          for (int dx = 0; dx < k; dx++) {
            int c = src[row + dx];
            r += (c >> 16) & 0xFF;
            g += (c >> 8) & 0xFF;
            b += c & 0xFF;
          }
        }
        out[y * nw + x] =
            0xFF000000 | (((r + n / 2) / n) << 16) | (((g + n / 2) / n) << 8) | ((b + n / 2) / n);
      }
    }
    return out;
  }

  /**
   * Làm mờ Gauss tách 2 chiều, cỡ nhân như cv2.GaussianBlur(ksize=0): 2*round(3σ)+1
   * (σ=0.6 → 5, σ=1 → 7), mép phản chiếu (BORDER_REFLECT_101 của OpenCV).
   */
  private static int[] gaussian(int[] src, int w, int h, double sigma) {
    int ks = ((int) Math.round(sigma * 6 + 1)) | 1;
    int rad = ks / 2;
    double[] kr = new double[ks];
    double sum = 0;
    for (int i = 0; i < ks; i++) {
      kr[i] = Math.exp(-((i - rad) * (i - rad)) / (2 * sigma * sigma));
      sum += kr[i];
    }
    for (int i = 0; i < ks; i++) kr[i] /= sum;
    float[][] tmp = new float[3][w * h];
    for (int y = 0; y < h; y++) {
      for (int x = 0; x < w; x++) {
        double r = 0, g = 0, b = 0;
        for (int i = -rad; i <= rad; i++) {
          int c = src[y * w + reflect(x + i, w)];
          r += kr[i + rad] * ((c >> 16) & 0xFF);
          g += kr[i + rad] * ((c >> 8) & 0xFF);
          b += kr[i + rad] * (c & 0xFF);
        }
        tmp[0][y * w + x] = (float) r;
        tmp[1][y * w + x] = (float) g;
        tmp[2][y * w + x] = (float) b;
      }
    }
    int[] out = new int[w * h];
    for (int y = 0; y < h; y++) {
      for (int x = 0; x < w; x++) {
        double r = 0, g = 0, b = 0;
        for (int i = -rad; i <= rad; i++) {
          int o = reflect(y + i, h) * w + x;
          r += kr[i + rad] * tmp[0][o];
          g += kr[i + rad] * tmp[1][o];
          b += kr[i + rad] * tmp[2][o];
        }
        out[y * w + x] =
            0xFF000000
                | (clamp255(r) << 16)
                | (clamp255(g) << 8)
                | clamp255(b);
      }
    }
    return out;
  }

  private static int reflect(int i, int n) {
    if (n == 1) return 0;
    while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i;
    return i;
  }

  private static int clamp255(double v) {
    return (int) Math.max(0, Math.min(255, Math.round(v)));
  }

  private float[] embedAligned(int[] argb, int w, int h, float[] kps) throws OrtException {
    // Biến đổi đồng dạng (xoay + co giãn + dời) đưa 5 điểm mốc về khung chuẩn,
    // nghiệm bình phương tối thiểu (Umeyama 2D, không lật ảnh).
    float smx = 0, smy = 0, dmx = 0, dmy = 0;
    for (int i = 0; i < 5; i++) {
      smx += kps[2 * i];
      smy += kps[2 * i + 1];
      dmx += ARCFACE_DST[2 * i];
      dmy += ARCFACE_DST[2 * i + 1];
    }
    smx /= 5; smy /= 5; dmx /= 5; dmy /= 5;
    double num1 = 0, num2 = 0, den = 0;
    for (int i = 0; i < 5; i++) {
      double sx = kps[2 * i] - smx, sy = kps[2 * i + 1] - smy;
      double dx = ARCFACE_DST[2 * i] - dmx, dy = ARCFACE_DST[2 * i + 1] - dmy;
      num1 += sx * dx + sy * dy;
      num2 += sx * dy - sy * dx;
      den += sx * sx + sy * sy;
    }
    double a = num1 / den, b = num2 / den;
    double tx = dmx - (a * smx - b * smy), ty = dmy - (b * smx + a * smy);
    // Nghịch đảo: điểm (u, v) của ảnh 112x112 lấy từ điểm nào của ảnh gốc.
    double det2 = a * a + b * b;
    double ia = a / det2, ib = b / det2;

    int size = 112, plane = size * size;
    float[] input = new float[3 * plane];
    for (int v = 0; v < size; v++) {
      for (int u = 0; u < size; u++) {
        double du = u - tx, dv = v - ty;
        float x = (float) (ia * du + ib * dv);
        float y = (float) (-ib * du + ia * dv);
        int c = bilinear(argb, w, h, x, y, false);
        int o = v * size + u;
        input[o] = (((c >> 16) & 0xFF) - 127.5f) / 127.5f;
        input[plane + o] = (((c >> 8) & 0xFF) - 127.5f) / 127.5f;
        input[2 * plane + o] = ((c & 0xFF) - 127.5f) / 127.5f;
      }
    }

    float[] emb = new float[512];
    try (OnnxTensor t = OnnxTensor.createTensor(env, FloatBuffer.wrap(input), new long[] {1, 3, size, size});
        OrtSession.Result out = rec.run(Collections.singletonMap(rec.getInputNames().iterator().next(), t))) {
      ((OnnxTensor) out.get(0)).getFloatBuffer().get(emb);
    }
    double norm = 0;
    for (float e : emb) norm += e * e;
    norm = Math.sqrt(norm);
    for (int i = 0; i < emb.length; i++) emb[i] /= (float) norm;
    return emb;
  }

  // ─── Xử lý ảnh ──────────────────────────────────────────────────────────

  /**
   * Nội suy song tuyến tại (x, y). clamp=true: bám mép (như cv2.resize);
   * clamp=false: ngoài ảnh là đen (như cv2.warpAffine borderValue=0).
   */
  private static int bilinear(int[] p, int w, int h, float x, float y, boolean clamp) {
    if (clamp) {
      x = Math.max(0, Math.min(x, w - 1));
      y = Math.max(0, Math.min(y, h - 1));
    }
    int x0 = (int) Math.floor(x), y0 = (int) Math.floor(y);
    float ax = x - x0, ay = y - y0;
    int c00 = px(p, w, h, x0, y0), c10 = px(p, w, h, x0 + 1, y0);
    int c01 = px(p, w, h, x0, y0 + 1), c11 = px(p, w, h, x0 + 1, y0 + 1);
    int r = 0;
    for (int sh = 16; sh >= 0; sh -= 8) {
      float top = ((c00 >> sh) & 0xFF) * (1 - ax) + ((c10 >> sh) & 0xFF) * ax;
      float bot = ((c01 >> sh) & 0xFF) * (1 - ax) + ((c11 >> sh) & 0xFF) * ax;
      int v = Math.round(top * (1 - ay) + bot * ay);
      r |= (Math.max(0, Math.min(255, v))) << sh;
    }
    return r;
  }

  /** Điểm ảnh tại (x, y); ngoài ảnh là đen (trọng số các điểm này thường bằng 0). */
  private static int px(int[] p, int w, int h, int x, int y) {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return p[y * w + x];
  }

  /** Làm mờ (hai lượt hộp 3x3 ≈ Gauss 5x5) để xoá vân lưới khi chụp lại màn hình. */
  private static int[] blur(int[] src, int w, int h) {
    int[] a = src, b = new int[src.length];
    for (int pass = 0; pass < 2; pass++) {
      for (int y = 0; y < h; y++) {
        for (int x = 0; x < w; x++) {
          int r = 0, g = 0, bl = 0, n = 0;
          for (int dy = -1; dy <= 1; dy++) {
            int yy = Math.max(0, Math.min(h - 1, y + dy));
            for (int dx = -1; dx <= 1; dx++) {
              int xx = Math.max(0, Math.min(w - 1, x + dx));
              int c = a[yy * w + xx];
              r += (c >> 16) & 0xFF;
              g += (c >> 8) & 0xFF;
              bl += c & 0xFF;
              n++;
            }
          }
          b[y * w + x] = 0xFF000000 | ((r / n) << 16) | ((g / n) << 8) | (bl / n);
        }
      }
      int[] t = a == src ? new int[src.length] : a;
      a = b;
      b = t;
    }
    return a;
  }
}
