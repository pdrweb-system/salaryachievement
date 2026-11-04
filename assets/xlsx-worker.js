// อ่านไฟล์ Excel ใน Web Worker แยกจากหน้าเว็บ
// ไลบรารีอ่านไฟล์ (SheetJS 0.18.5 จาก npm) มีช่องโหว่ที่ทราบแล้วเมื่อเปิดไฟล์ที่ถูกดัดแปลง
// (prototype pollution, ReDoS) จึงให้ทำงานในพื้นที่แยกนี้: หน้าหลักรับกลับแค่ข้อมูลตารางล้วน
// และตัด worker ทิ้งถ้าใช้เวลานานเกิน
importScripts('vendor/xlsx-0.18.5.full.min.js');

self.onmessage = (event) => {
  try {
    const wb = XLSX.read(event.data, { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false });
    const hidden = new Set((wb.Workbook?.Sheets ?? []).filter((s) => s.Hidden).map((s) => s.name));
    const sheets = wb.SheetNames.filter((name) => !hidden.has(name)).map((name) => {
      const ws = wb.Sheets[name];
      return {
        name,
        rows: XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }),
        merges: (ws['!merges'] ?? []).map((m) => ({ s: { r: m.s.r, c: m.s.c }, e: { r: m.e.r, c: m.e.c } })),
      };
    });
    self.postMessage({ ok: true, sheets });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message ?? err) });
  }
};
