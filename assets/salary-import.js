// นำเข้าตัวเลขจากไฟล์ Excel "บัญชีข้าราชการครูฯ ประกอบการพิจารณาเลื่อนเงินเดือน" (ชีท "คำนวณรวม")
// อ่านไฟล์ในเบราว์เซอร์เท่านั้น ไม่ส่งไฟล์ไปที่ใด และหาคอลัมน์จากข้อความหัวตาราง
// (ไม่ผูกกับตำแหน่งคอลัมน์ตายตัว เพราะแบบฟอร์มแต่ละปีอาจเพิ่ม/ลดคอลัมน์)

export const PREFERRED_SHEET = 'คำนวณรวม';
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const text = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = text(v).replace(/,/g, '');
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
};
const round2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
// รหัสที่เก็บเป็นตัวเลขยาว (เลขประจำตัวประชาชน) แปลงเป็นข้อความเต็ม ไม่ให้เป็นรูป 3.7e+12
const codeText = (v) => (typeof v === 'number' ? String(Math.round(v)) : text(v));

// อ่านไฟล์ใน Web Worker (assets/xlsx-worker.js) → [{ name, rows, merges }]
export function readWorkbook(file, { timeoutMs = 20000 } = {}) {
  if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error('ไฟล์ใหญ่เกิน 5 MB'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./xlsx-worker.js', import.meta.url));
    const done = (fn, value) => { clearTimeout(timer); worker.terminate(); fn(value); };
    const timer = setTimeout(() => done(reject, new Error('อ่านไฟล์นานเกินไป ไฟล์อาจเสียหาย')), timeoutMs);
    worker.onmessage = (e) => (e.data?.ok
      ? done(resolve, e.data.sheets)
      : done(reject, new Error('อ่านไฟล์ไม่ได้ กรุณาตรวจว่าเป็นไฟล์ Excel (.xls/.xlsx)')));
    worker.onerror = () => done(reject, new Error('อ่านไฟล์ไม่ได้ กรุณาตรวจว่าเป็นไฟล์ Excel (.xls/.xlsx)'));
    file.arrayBuffer().then((buf) => worker.postMessage(buf, [buf]), (err) => done(reject, err));
  });
}

function findHeaderRow(rows) {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const c = (rows[r] ?? []).findIndex((v) => /ชื่อ\s*-?\s*(นาม)?\s*สกุล/.test(text(v)));
    if (c >= 0) return { nameRow: r, nameCol: c };
  }
  return null;
}

// ป้ายหัวตาราง 4 แถว (กลุ่ม/หัวข้อ/หัวข้อย่อย/หน่วย) ต่อคอลัมน์ โดยเติมค่าเซลล์ที่ผสานไว้ให้ทุกคอลัมน์ในช่วง
function headerLabels(sheet, nameRow) {
  const top = Math.max(0, nameRow - 2);
  const bottom = nameRow + 1;
  const width = Math.max(...sheet.rows.slice(top, bottom + 1).map((row) => row?.length ?? 0), 0);
  const grid = [];
  for (let r = top; r <= bottom; r++) {
    grid.push(Array.from({ length: width }, (_, c) => text(sheet.rows[r]?.[c])));
  }
  for (const m of sheet.merges ?? []) {
    for (let r = Math.max(m.s.r, top); r <= Math.min(m.e.r, bottom); r++) {
      const value = text(sheet.rows[m.s.r]?.[m.s.c]);
      for (let c = m.s.c; c <= Math.min(m.e.c, width - 1); c++) grid[r - top][c] = value;
    }
  }
  return { width, at: (level, c) => grid[level]?.[c] ?? '', group: grid[0] };
}

function findColumns(sheet, nameRow, nameCol) {
  const h = headerLabels(sheet, nameRow);
  const GROUP = 0, HEAD = 1, SUB = 2, UNIT = 3;
  const cols = [...Array(h.width).keys()];
  const joined = (c) => [h.at(HEAD, c), h.at(SUB, c), h.at(UNIT, c)].filter(Boolean).join(' ');

  const base = cols.find((c) => /ฐาน\s*ใน/.test(joined(c)));
  const before = base == null ? undefined
    : cols.filter((c) => c < base && h.at(UNIT, c) === 'เงินเดือน').pop();
  const find = (re) => cols.find((c) => re.test(joined(c)));

  // ชุดผลการเลื่อน: จบที่ "ให้ได้รับ เงินเดือน" และหาคอลัมน์อื่นทางซ้ายภายในชุดเดียวกัน
  const blocks = cols
    .filter((c) => h.at(SUB, c) === 'ให้ได้รับ' && h.at(UNIT, c) === 'เงินเดือน')
    .map((end) => {
      const inBlock = (pred) => { for (let c = end - 1; c >= Math.max(0, end - 7); c--) if (pred(c)) return c; return undefined; };
      const percent = inBlock((c) => h.at(UNIT, c) === 'ร้อยละ');
      let title = '';
      for (let c = Math.min(percent ?? end, end); c >= 0 && !title; c--) title = h.group[c] ?? '';
      return {
        newSalary: end,
        percent,
        increment: inBlock((c) => h.at(SUB, c) === 'ใช้เงิน' && h.at(UNIT, c) === 'เลื่อน'),
        special: inBlock((c) => h.at(SUB, c) === 'ค่าตอบแทน' && h.at(UNIT, c) === 'พิเศษ'),
        level: inBlock((c) => h.at(UNIT, c) === 'ระดับ'),
        title: title || `ชุดที่สิ้นสุดคอลัมน์ ${end + 1}`,
      };
    })
    .filter((b) => b.percent != null && b.increment != null);

  return {
    name: nameCol,
    before,
    base,
    blocks,
    positionNo: cols.find((c) => joined(c) === 'ตำแหน่ง เลขที่'),
    payrollNo: find(/ตำแหน่ง เลขที่ จ่ายตรง/),
    citizenId: find(/ประจำตัวประชาชน/),
    note: find(/หมายเหตุ/),
  };
}

// "ครั้งที่ 2 (1 ตุลาคม 2569)" → รอบที่ 2 ปีที่เริ่ม 2569 / "ครั้งที่ 1 (1 เมษายน 2570)" → รอบที่ 1 ปีที่เริ่ม 2569
function findFileRound(rows, nameRow) {
  for (let r = 0; r < nameRow; r++) {
    for (const v of rows[r] ?? []) {
      const m = text(v).match(/ครั้งที่\s*([12])\s*\(\s*1\s*(เมษายน|ตุลาคม)\s*(\d{4})\s*\)/);
      if (m) {
        const roundNo = Number(m[1]);
        const year = Number(m[3]);
        return { round_no: roundNo, start_year: roundNo === 1 ? year - 1 : year, label: m[0] };
      }
    }
  }
  return null;
}

const NOT_PROMOTED_LEVEL = /ไม่เลื่อน|ไม่ได้เลื่อน|ต้องปรับปรุง/;

// แปลงชีทเป็นรายการตัวเลขต่อครู; ข้อผิดพลาดเป็นข้อความภาษาไทย
export function parseSalarySheet(sheets) {
  const candidates = [...sheets].sort((a, b) => (b.name === PREFERRED_SHEET) - (a.name === PREFERRED_SHEET));
  for (const sheet of candidates) {
    const header = findHeaderRow(sheet.rows);
    if (!header) continue;
    const cols = findColumns(sheet, header.nameRow, header.nameCol);
    const missing = [
      cols.before == null && 'เงินเดือนก่อนเลื่อน',
      cols.base == null && 'ฐานในการคำนวณ',
      !cols.blocks.length && 'ผลการเลื่อน (ร้อยละ / ใช้เงินเลื่อน / ให้ได้รับเงินเดือน)',
    ].filter(Boolean);
    if (missing.length) {
      if (sheet.name === PREFERRED_SHEET) throw new Error(`ชีท "${sheet.name}" ไม่มีคอลัมน์: ${missing.join(', ')}`);
      continue;
    }

    const rows = [];
    let blockDiffers = 0;
    for (let r = header.nameRow + 2; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] ?? [];
      const name = text(row[cols.name]);
      const before = num(row[cols.before]);
      if (!name || before == null || !/[ก-๙]/.test(name)) continue;

      // ใช้ชุดผลการเลื่อนชุดสุดท้ายที่มีตัวเลข (เช่น "เพิ่มเติม" หลังได้รับจัดสรรเพิ่ม)
      const filled = cols.blocks.filter((b) => num(row[b.newSalary]) != null || num(row[b.percent]) != null);
      const block = filled[filled.length - 1] ?? cols.blocks[cols.blocks.length - 1];
      const values = (b) => ({
        percent: num(row[b.percent]), increment: num(row[b.increment]),
        special: b.special == null ? 0 : (num(row[b.special]) ?? 0), newSalary: num(row[b.newSalary]),
      });
      const v = values(block);
      if (filled.length > 1 && JSON.stringify(values(filled[0])) !== JSON.stringify(v)) blockDiffers++;

      const level = block.level == null ? '' : text(row[block.level]);
      const promoted = !NOT_PROMOTED_LEVEL.test(level) && Boolean(v.percent || v.increment || v.special);
      rows.push({
        excelRow: r + 1,
        name,
        codes: [cols.positionNo, cols.payrollNo, cols.citizenId]
          .filter((c) => c != null).map((c) => codeText(row[c])).filter(Boolean),
        promoted,
        level,
        before: round2(before),
        base: round2(num(row[cols.base])),
        percent: round2(v.percent),
        increment: round2(v.increment ?? 0),
        special: round2(v.special),
        newSalary: round2(v.newSalary ?? before),
        reason: cols.note == null ? '' : text(row[cols.note]),
        blockTitle: block.title,
      });
    }
    if (!rows.length) throw new Error(`ไม่พบรายชื่อครูในชีท "${sheet.name}"`);
    const used = new Map();
    for (const row of rows) used.set(row.blockTitle, (used.get(row.blockTitle) ?? 0) + 1);
    return {
      sheetName: sheet.name,
      blockTitles: [...used.keys()],
      blockCount: cols.blocks.length,
      blockDiffers,
      fileRound: findFileRound(sheet.rows, header.nameRow),
      rows,
    };
  }
  throw new Error(`ไม่พบชีทที่มีหัวตาราง "ชื่อ - นามสกุล" และผลการเลื่อนเงินเดือน (ควรเป็นชีท "${PREFERRED_SHEET}")`);
}

// เทียบชื่อโดยตัดคำนำหน้า (นาย/นาง/นางสาว/น.ส./ว่าที่ ร.ต./ดร.) ช่องว่าง และจุดออก
const PREFIX = /^(ว่าที่\s*(ร้อยตรี|ร\.ต\.)\s*(หญิง)?|นางสาว|น\.ส\.|นาง|นาย|ดร\.)\s*/;
export function nameKey(s) {
  let t = text(s);
  for (let i = 0; i < 3; i++) {
    const next = t.replace(PREFIX, '');
    if (next === t) break;
    t = next;
  }
  return t.replace(/[\s.]/g, '');
}

// จับคู่แถวในไฟล์กับครูในระบบ: รหัสประจำตัวตรงกับเลขที่ตำแหน่ง/เลขจ่ายตรง/เลขประจำตัวประชาชน ก่อน แล้วจึงเทียบชื่อ
export function matchTeachers(rows, teachers) {
  const byCode = new Map(teachers.map((t) => [text(t.employee_code).toLowerCase(), t]));
  const byName = new Map();
  for (const t of teachers) {
    const key = nameKey(`${t.first_name} ${t.last_name}`);
    byName.set(key, byName.has(key) ? null : t);   // ชื่อซ้ำในระบบ → ไม่จับคู่ด้วยชื่อ
  }
  const used = new Set();
  const matches = [];
  const unmatched = [];
  const duplicates = [];
  for (const row of rows) {
    const teacher = row.codes.map((c) => byCode.get(c.toLowerCase())).find(Boolean) ?? byName.get(nameKey(row.name));
    if (!teacher) unmatched.push(row);
    else if (used.has(teacher.id)) duplicates.push(row);
    else { used.add(teacher.id); matches.push({ row, teacher }); }
  }
  return { matches, unmatched, duplicates };
}
