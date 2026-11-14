"""Quét mọi ảnh trong bucket imageCrime/subject/, ghi khuôn mặt vào bảng khuon_mat.

Chạy:   .venv\\Scripts\\python index_faces.py            # chỉ ảnh mới / ảnh đã đổi
        .venv\\Scripts\\python index_faces.py --tat-ca   # quét lại toàn bộ

Ảnh đã quét mà file không đổi (eTag/updated_at) thì bỏ qua, nên chạy lại bao
nhiêu lần cũng được. Dòng của ảnh đã bị xoá khỏi bucket cũng được dọn.
"""
from __future__ import annotations

import sys
import time

import httpx

import face_core as fc


def main() -> int:
    tat_ca = "--tat-ca" in sys.argv
    with httpx.Client(timeout=60) as client:
        images = fc.list_images(client)
        done = {} if tat_ca else fc.indexed_versions(client)
        if "--khong-mat" in sys.argv:
            r = client.get(f"{fc.SUPABASE_URL}/rest/v1/khuon_mat", headers=fc.admin_headers(),
                           params={"select": "duong_dan", "mat_so": "eq.-1"})
            r.raise_for_status()
            for row in r.json():
                done.pop(row["duong_dan"], None)
        todo = [im for im in images if done.get(im["path"]) != im["version"]]
        print(f"Bucket có {len(images)} ảnh; cần quét {len(todo)}.", flush=True)

        print("Nạp model InsightFace (lần đầu sẽ tải model)...", flush=True)
        fc.model()

        t0, faces, no_face, errors = time.time(), 0, [], []
        for i, im in enumerate(todo, 1):
            try:
                res = fc.index_one(client, im["path"], im["version"])
                faces += res["faces"]
                if res["faces"] == 0:
                    no_face.append(im["path"])
            except Exception as e:  # một ảnh hỏng không làm dừng cả lượt
                errors.append((im["path"], repr(e)))
            if i % 20 == 0 or i == len(todo):
                rate = i / max(time.time() - t0, 1e-6)
                print(f"  {i}/{len(todo)}  ({rate:.1f} ảnh/s)  mặt: {faces}", flush=True)

        # Dọn dòng của ảnh không còn trong bucket
        current = {im["path"] for im in images}
        stale = [p for p in (done or fc.indexed_versions(client)) if p not in current]
        for p in stale:
            client.delete(f"{fc.SUPABASE_URL}/rest/v1/khuon_mat", headers=fc.admin_headers(),
                          params={"duong_dan": f"eq.{p}"}).raise_for_status()

        print(f"\nXong: {faces} khuôn mặt từ {len(todo) - len(errors)} ảnh; "
              f"{len(no_face)} ảnh không thấy mặt; {len(errors)} lỗi; dọn {len(stale)} ảnh đã xoá.")
        if no_face:
            print("Ảnh không thấy mặt:", ", ".join(p.rsplit('/', 1)[-1] for p in no_face[:50]),
                  "..." if len(no_face) > 50 else "")
        for p, e in errors[:20]:
            print("LỖI", p, e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
