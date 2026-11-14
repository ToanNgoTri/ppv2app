import { supabase } from '../screen/lib.js';
import FaceRecognizer from '../specs/NativeFaceRecognizer';

// Nhận diện khuôn mặt KHÔNG cần máy chủ:
//  - điện thoại tự tìm mặt + tính vector (native module FaceRecognizer, model
//    buffalo_s trong APK) — ảnh không rời khỏi máy
//  - chỉ gửi vector (512 số) lên Supabase, hàm tim_khuon_mat so với kho bằng
//    pgvector. Chạy bằng phiên đăng nhập của người dùng nên RLS vẫn áp dụng:
//    tài khoản chưa duyệt không tìm được gì.

const BUCKET = 'imageCrime';

function ensureModule() {
  if (!FaceRecognizer) {
    throw new Error('Nhận diện khuôn mặt hiện chỉ có trên Android.');
  }
  return FaceRecognizer;
}

const toVector = emb => `[${emb.map(v => v.toFixed(6)).join(',')}]`;

/**
 * Trả về { rong, cao, mat: [{ khung:[x1,y1,x2,y2], diem,
 *   ket_qua: [{ CCCD, HOTEN, NAMSINH, NOITHTRU, do_giong, anh }] }] }
 */
export async function searchFace(uri) {
  const { width, height, faces } = await ensureModule().detect(uri, 5);

  const mat = [];
  for (const f of faces) {
    const { data, error } = await supabase.rpc('tim_khuon_mat', {
      vec: toVector(f.embedding),
      so_luong: 5,
    });
    if (error) {
      throw new Error(
        /Failed to fetch|Network request failed/i.test(error.message)
          ? 'Không có mạng — cần mạng để tra cứu kho đối tượng.'
          : `Lỗi tra cứu: ${error.message}`,
      );
    }
    mat.push({
      khung: f.box,
      diem: f.score,
      ket_qua: (data || []).map(k => ({
        ...k,
        anh: supabase.storage.from(BUCKET).getPublicUrl(k.duong_dan).data.publicUrl,
      })),
    });
  }
  return { rong: width, cao: height, mat };
}

/**
 * Sau khi tải ảnh đối tượng mới lên: tính vector từ ảnh trong máy rồi ghi vào
 * kho (hàm luu_khuon_mat — chỉ người đã duyệt mới ghi được). Lỗi thì bỏ qua:
 * lần quét kho kế tiếp trên máy tính sẽ bù.
 */
export async function reindexFace(cccd, localUri) {
  try {
    if (!cccd || !localUri || !FaceRecognizer) return;
    const { faces } = await FaceRecognizer.detect(localUri, 10);
    const { error } = await supabase.rpc('luu_khuon_mat', {
      p_cccd: cccd.trim(),
      p_mat: faces.map(f => ({
        khung: f.box,
        diem: f.score,
        vector: toVector(f.embedding),
      })),
    });
    if (error) throw error;
  } catch (e) {
    console.log('Lưu khuôn mặt lỗi (bỏ qua):', e.message);
  }
}
