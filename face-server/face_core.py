"""Phần dùng chung: nạp model InsightFace, tách khuôn mặt + vector, đọc/ghi Supabase.

Model: buffalo_s (SCRFD-500M phát hiện + MobileFaceNet nhận diện), vector 512
chiều đã chuẩn hoá — ĐÚNG bộ model app ppv2 chạy trên điện thoại
(android/app/src/main/assets/face/), nên vector trong kho và vector điện thoại
tính ra so được với nhau. Đổi model ở đây thì phải đổi cả trong app và quét lại
toàn bộ (--tat-ca).
"""
from __future__ import annotations

import io
import os
import threading
from pathlib import Path

import cv2
import httpx
import numpy as np
from dotenv import load_dotenv
from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
load_dotenv(HERE / ".env")

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SERVICE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
BUCKET = os.environ.get("FACE_BUCKET", "imageCrime")
PREFIX = os.environ.get("FACE_PREFIX", "subject/")
MIN_DET_SCORE = float(os.environ.get("FACE_MIN_DET_SCORE", "0.5"))
MODEL_NAME = "buffalo_s"

_model = None
_model_lock = threading.Lock()


def model():
    global _model
    with _model_lock:
        if _model is None:
            from insightface.app import FaceAnalysis

            m = FaceAnalysis(
                name=MODEL_NAME,
                allowed_modules=["detection", "recognition"],
                providers=["CPUExecutionProvider"],
            )
            m.prepare(ctx_id=-1, det_size=(640, 640))
            _model = m
        return _model


def decode_image(data: bytes) -> np.ndarray:
    """bytes → ảnh BGR, đã xoay theo EXIF (ảnh điện thoại hay bị xoay ngang)."""
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("RGB")
    return cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2BGR)


_ROTATIONS = [
    (None, lambda b, w, h: b),
    (cv2.ROTATE_90_CLOCKWISE, lambda b, w, h: [b[1], h - b[2], b[3], h - b[0]]),
    (cv2.ROTATE_90_COUNTERCLOCKWISE, lambda b, w, h: [w - b[3], b[0], w - b[1], b[2]]),
    (cv2.ROTATE_180, lambda b, w, h: [w - b[2], h - b[3], w - b[0], h - b[1]]),
]


def _pad(img: np.ndarray, ratio: float):
    p = int(max(img.shape[:2]) * ratio)
    return cv2.copyMakeBorder(img, p, p, p, p, cv2.BORDER_CONSTANT, value=(128, 128, 128)), p


def _variants(bgr: np.ndarray, w: int, h: int):
    """Các cách thử lần lượt, kèm hàm đổi khung về toạ độ ảnh gốc.

    1. ảnh gốc
    2. đệm viền 50%: ảnh chân dung chụp sát / chụp lại màn hình có mặt chiếm
       gần hết khung, bộ phát hiện (huấn luyện trên mặt nhỏ hơn) bỏ sót
    3. làm mờ + đệm viền: xoá vân lưới (moiré) khi chụp lại màn hình máy tính
    4. xoay 90/270/180 độ (ảnh dọc lưu ngang mà mất EXIF)
    """
    yield bgr, lambda b: b
    for k in (0, 5, 9):
        src = bgr if k == 0 else cv2.GaussianBlur(bgr, (k, k), 0)
        img, p = _pad(src, 0.5)
        yield img, (lambda p: lambda b: [b[0] - p, b[1] - p, b[2] - p, b[3] - p])(p)
    for rot, unrotate in _ROTATIONS[1:]:
        img, p = _pad(cv2.rotate(bgr, rot), 0.25)
        yield img, (lambda p, u: lambda b: u([b[0] - p, b[1] - p, b[2] - p, b[3] - p], w, h))(p, unrotate)


_TEMPLATE_EYE = float(np.linalg.norm(np.array([73.5318, 51.5014]) - np.array([38.2946, 51.6963])))


def embed_face(img: np.ndarray, kps: np.ndarray) -> np.ndarray:
    """Căn mặt về 112x112 rồi tính vector — có LÀM MỊN trước khi thu nhỏ.

    norm_crop của InsightFace thu nhỏ bằng nội suy song tuyến, không lọc trước:
    mặt to (vài trăm px) bị răng cưa, và ảnh chụp lại màn hình giữ nguyên vân
    lưới → vector "bẩn", so với ảnh chụp người thật lệch hẳn. Thu nhỏ theo khối
    (INTER_AREA) về gần cỡ khung chuẩn + làm mờ nhẹ trước khi căn: độ giống đúng
    người tăng từ ~0.70 lên ~0.92 (đo trên kho imageCrime).

    PHẢI giống hệt FacePipeline.embed() bên app Android.
    """
    from insightface.utils import face_align

    k = max(1, int(np.floor(np.linalg.norm(kps[1] - kps[0]) / _TEMPLATE_EYE)))
    if k > 1:
        # cắt cho chia hết k để INTER_AREA là trung bình khối k x k đúng nghĩa
        nh, nw = img.shape[0] // k, img.shape[1] // k
        img = cv2.resize(img[: nh * k, : nw * k], (nw, nh), interpolation=cv2.INTER_AREA)
    img = cv2.GaussianBlur(img, (5, 5), 0.6)
    crop = face_align.norm_crop(img, kps / k)
    rec = model().models["recognition"]  # lấy trước khi khoá: model() cũng dùng _model_lock
    with _model_lock:
        e = rec.get_feat(crop)[0]
    return (e / np.linalg.norm(e)).astype(np.float32)


def _area_downscale(img: np.ndarray, k: int) -> np.ndarray:
    """Trung bình khối k x k (cắt cho chia hết k) — thu nhỏ có làm mịn."""
    if k <= 1:
        return img
    nh, nw = img.shape[0] // k, img.shape[1] // k
    return cv2.resize(img[: nh * k, : nw * k], (nw, nh), interpolation=cv2.INTER_AREA)


DET_MAX_SIDE = 640
DET_BLUR_SIGMA = 1.0


def detect_faces(bgr: np.ndarray, max_faces: int = 10) -> list[dict]:
    """Trả về các mặt (to trước): khung [x1,y1,x2,y2] theo ảnh gốc, điểm, vector.

    Chống vân lưới (ảnh chụp lại màn hình) ở bước PHÁT HIỆN: SCRFD tự thu ảnh về
    640 bằng nội suy không lọc, vân lưới còn nguyên làm khung lệch / mất mặt.
    Nên: thu nhỏ theo khối về ~640 trước, rồi làm mờ σ=1 bản dùng để phát hiện.
    Vector vẫn tính trên ảnh chưa làm mờ (embed_face tự làm mịn theo cỡ mặt).
    Không thấy mặt thì thử các biến thể ở _variants (đệm viền, làm mờ, xoay).

    PHẢI giống FacePipeline.run() bên app Android.
    """
    k = max(1, -(-max(bgr.shape[:2]) // DET_MAX_SIDE))  # làm tròn lên: cạnh dài <= 640
    base = _area_downscale(bgr, k)
    h, w = base.shape[:2]
    det = model().det_model
    for img, unmap in _variants(base, w, h):
        det_img = cv2.GaussianBlur(img, (0, 0), DET_BLUR_SIGMA)
        with _model_lock:
            bboxes, kpss = det.detect(det_img, max_num=0, metric="default")
        idx = [i for i in range(len(bboxes)) if float(bboxes[i][4]) >= MIN_DET_SCORE]
        if not idx:
            continue
        idx.sort(key=lambda i: (bboxes[i][2] - bboxes[i][0]) * (bboxes[i][3] - bboxes[i][1]), reverse=True)
        out = []
        for i in idx[:max_faces]:
            box = [v * k for v in unmap([float(v) for v in bboxes[i][:4]])]
            out.append(
                {
                    "khung": [round(v, 1) for v in box],
                    "diem": round(float(bboxes[i][4]), 4),
                    "vector": embed_face(img, kpss[i]),
                }
            )
        return out
    return []


def vec_literal(v: np.ndarray) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v.tolist()) + "]"


# ─── Supabase ────────────────────────────────────────────────────────────────

def admin_headers() -> dict:
    return {"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}"}


def cccd_from_path(path: str) -> str:
    return Path(path).stem


def list_images(client: httpx.Client) -> list[dict]:
    """Mọi ảnh trong BUCKET/PREFIX: [{path, version}]."""
    out, offset = [], 0
    while True:
        r = client.post(
            f"{SUPABASE_URL}/storage/v1/object/list/{BUCKET}",
            headers=admin_headers(),
            json={"prefix": PREFIX, "limit": 1000, "offset": offset,
                  "sortBy": {"column": "name", "order": "asc"}},
        )
        r.raise_for_status()
        batch = r.json()
        for o in batch:
            if not o.get("id"):  # thư mục con
                continue
            name = o["name"]
            if not name.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                continue
            meta = o.get("metadata") or {}
            out.append({
                "path": PREFIX + name,
                "version": meta.get("eTag") or o.get("updated_at") or "",
            })
        if len(batch) < 1000:
            return out
        offset += 1000


def file_version(client: httpx.Client, path: str) -> str:
    folder, _, name = path.rpartition("/")
    r = client.post(
        f"{SUPABASE_URL}/storage/v1/object/list/{BUCKET}",
        headers=admin_headers(),
        json={"prefix": folder + "/", "limit": 100, "search": name},
    )
    r.raise_for_status()
    for o in r.json():
        if o.get("name") == name:
            meta = o.get("metadata") or {}
            return meta.get("eTag") or o.get("updated_at") or ""
    return ""


def download(client: httpx.Client, path: str) -> bytes | None:
    r = client.get(f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{path}", headers=admin_headers())
    if r.status_code in (400, 404):
        return None
    r.raise_for_status()
    return r.content


def indexed_versions(client: httpx.Client) -> dict[str, str]:
    """duong_dan → phien_ban của những ảnh đã quét."""
    out, start = {}, 0
    while True:
        r = client.get(
            f"{SUPABASE_URL}/rest/v1/khuon_mat",
            headers={**admin_headers(), "Range": f"{start}-{start + 999}"},
            params={"select": "duong_dan,phien_ban", "order": "id"},
        )
        r.raise_for_status()
        rows = r.json()
        for row in rows:
            out[row["duong_dan"]] = row["phien_ban"] or ""
        if len(rows) < 1000:
            return out
        start += 1000


def index_one(client: httpx.Client, path: str, version: str | None = None) -> dict:
    """Quét một ảnh: xoá dòng cũ của ảnh đó rồi ghi các mặt mới."""
    if version is None:
        version = file_version(client, path)
    data = download(client, path)
    client.delete(f"{SUPABASE_URL}/rest/v1/khuon_mat", headers=admin_headers(),
                  params={"duong_dan": f"eq.{path}"}).raise_for_status()
    if data is None:
        return {"path": path, "faces": 0, "missing": True}

    faces = detect_faces(decode_image(data))
    cccd = cccd_from_path(path)
    rows = [
        {"CCCD": cccd, "duong_dan": path, "phien_ban": version, "mat_so": i,
         "khung": f["khung"], "diem_phat_hien": f["diem"], "vector": vec_literal(f["vector"])}
        for i, f in enumerate(faces)
    ] or [{"CCCD": cccd, "duong_dan": path, "phien_ban": version, "mat_so": -1}]
    r = client.post(f"{SUPABASE_URL}/rest/v1/khuon_mat",
                    headers={**admin_headers(), "Prefer": "return=minimal"}, json=rows)
    r.raise_for_status()
    return {"path": path, "faces": len(faces)}
