import { useCallback, useEffect, useRef, useState } from 'react';

// Hoàn tác / làm lại các thay đổi trên bộ lọc của màn tìm kiếm: nội dung ô
// nhập, đổi tiêu chí, bấm Thêm / Đóng trường, bật tắt phân loại... Chỉ điền
// lại ô lọc, KHÔNG tự bấm Tìm — việc tìm do người dùng tự bấm.
//
// `snapshot` là trạng thái bộ lọc hiện tại (object thuần), `apply(snap)` đặt
// lại state theo snapshot. Gõ chữ được gộp thành một bước sau khi ngừng gõ
// `delay` ms; thay đổi khác (thêm/bớt trường, đổi tiêu chí) thành bước ngay.
const LIMIT = 100;
const key = s => JSON.stringify(s);

export function useFormUndo(snapshot, apply, { delay = 700, isTyping } = {}) {
  const k = key(snapshot);
  const st = useRef(null);
  if (!st.current) st.current = { list: [snapshot], index: 0, skipKey: null };
  const prev = useRef(snapshot); // snapshot của lần render trước
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const timer = useRef(null);
  const [, rerender] = useState(0);

  const commit = useCallback(snap => {
    clearTimeout(timer.current);
    timer.current = null;
    const s = st.current;
    if (key(s.list[s.index]) === key(snap)) return;
    const list = [...s.list.slice(0, s.index + 1), snap].slice(-LIMIT);
    st.current = { ...s, list, index: list.length - 1 };
    rerender(n => n + 1);
  }, []);

  useEffect(() => {
    const before = prev.current;
    prev.current = snapshot;
    const s = st.current;
    if (s.skipKey === k) {
      s.skipKey = null; // thay đổi do chính undo/redo gây ra
      return;
    }
    if (isTyping && isTyping(before, snapshot)) {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => commit(latest.current), delay);
    } else {
      // Đang gõ dở mà bấm Thêm/Đóng/đổi tiêu chí: chốt phần gõ thành một bước
      // riêng trước, để hoàn tác lùi từng việc một.
      if (timer.current) commit(before);
      commit(snapshot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const go = target => {
    const s = st.current;
    const snap = s.list[target];
    st.current = { ...s, index: target, skipKey: key(snap) === k ? null : key(snap) };
    apply(snap);
    rerender(n => n + 1);
  };

  const undo = () => {
    if (timer.current) commit(latest.current); // chốt phần đang gõ dở
    const s = st.current;
    if (s.index > 0) go(s.index - 1);
  };

  const redo = () => {
    const s = st.current;
    if (timer.current || s.index + 1 >= s.list.length) return;
    go(s.index + 1);
  };

  const s = st.current;
  const dirty = key(s.list[s.index]) !== k;
  return {
    undo,
    redo,
    canUndo: s.index > 0 || dirty,
    canRedo: !dirty && s.index + 1 < s.list.length,
  };
}

// Mặc định: chỉ ô nhập (inputs) đổi, các phần khác giữ nguyên → đang gõ.
export const onlyInputsChanged = (a, b) => {
  const { inputs: ia, ...ra } = a;
  const { inputs: ib, ...rb } = b;
  return key(ra) === key(rb) && key(ia) !== key(ib);
};
