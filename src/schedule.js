// Chọn nhóm ảnh nào được dịch tiếp theo.
(() => {
  const MT = (globalThis.MT ||= {});
  MT.AHEAD = 6;

  // groups theo thứ tự đọc: {id, first, last, top, bottom, ready}; top/bottom tính từ mép trên khung nhìn,
  // null khi trang chưa dựng ảnh. ready = chưa dịch và được phép chạy ngay.
  MT.pickGroups = ({ groups, viewH, limit, running, ahead = MT.AHEAD }) => {
    const known = groups.filter((g) => g.top !== null);
    const visible = known.filter((g) => g.bottom > 0 && g.top < viewH);
    const anchor = visible.at(-1) || known.find((g) => g.top >= viewH) || known.at(-1) || groups[0];
    if (!anchor) return [];
    const start = groups.indexOf(anchor);
    const next = groups.slice(start + 1).filter((g) =>
      g.first <= anchor.last + ahead || (g.top !== null && g.top < viewH * (1 + MT.AHEAD)));
    const wantedNow = visible.filter((g) => g.ready);
    const wanted = [...wantedNow, ...(visible.length ? [] : [anchor]).filter((g) => g.ready), ...next.filter((g) => g.ready)];
    // Phần đang xem được thêm một lượt để không phải đợi các lượt dịch trước chạy xong.
    const slots = Math.max(0, limit - running) || (wantedNow.length && limit > 1 && running === limit ? 1 : 0);
    return wanted.slice(0, slots).map((g) => g.id);
  };

  // Hai bản vai vế không chung từ xưng hô nào nghĩa là quan hệ đã được hiểu khác hẳn: bản dịch theo bản cũ phải làm lại.
  MT.outdated = (used, now) => now.length > 0 && !used.some((w) => now.includes(w));
})();
