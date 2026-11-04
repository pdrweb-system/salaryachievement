// ตรวจตัวนำเข้า Excel (assets/salary-import.js) กับไฟล์ทดสอบ tests/fixtures/salary-sample.xls (ข้อมูลสมมติ)
// รัน: node tests/salary-import.test.mjs
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { parseSalarySheet, matchTeachers, nameKey } from '../assets/salary-import.js';

const require = createRequire(import.meta.url);
const XLSX = require('../assets/vendor/xlsx-0.18.5.full.min.js');

let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
};

// แปลงไฟล์แบบเดียวกับ assets/xlsx-worker.js
function sheetsOf(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellHTML: false, cellStyles: false });
  const hidden = new Set((wb.Workbook?.Sheets ?? []).filter((s) => s.Hidden).map((s) => s.name));
  return wb.SheetNames.filter((n) => !hidden.has(n)).map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }),
    merges: wb.Sheets[name]['!merges'] ?? [],
  }));
}

const parsed = parseSalarySheet(sheetsOf(readFileSync(new URL('./fixtures/salary-sample.xls', import.meta.url))));
const byName = (n) => parsed.rows.find((r) => r.name.includes(n));

check('เลือกชีท "คำนวณรวม" และข้ามชีทซ่อน', parsed.sheetName === 'คำนวณรวม');
check('อ่านครบ 6 คน (ข้ามแถวรวม/หมายเหตุ)', parsed.rows.length === 6, `(${parsed.rows.length})`);
check('อ่านรอบจากหัวไฟล์', parsed.fileRound?.round_no === 2 && parsed.fileRound?.start_year === 2569);
check('ใช้ผลชุด "เพิ่มเติม" (ชุดสุดท้าย)', parsed.blockTitles.length === 1 && parsed.blockTitles[0].includes('เพิ่มเติม'));
check('นับแถวที่ชุดแรกต่างจากชุดเพิ่มเติม', parsed.blockDiffers === 1);

const a = byName('สมชาย');
check('ชุดเพิ่มเติม: ร้อยละ/เงินที่ได้เลื่อน/เงินเดือนใหม่', a.percent === 3 && a.increment === 910 && a.newSalary === 27400,
  JSON.stringify([a.percent, a.increment, a.newSalary]));
check('เงินเดือนก่อนเลื่อนและฐาน', a.before === 26490 && a.base === 30200);

const cap = byName('มานี');
check('เงินเดือนเต็มขั้น: ได้เลื่อน 0 + ค่าตอบแทนพิเศษ', cap.promoted && cap.increment === 0 && cap.special === 1465.1 && cap.newSalary === 69040,
  JSON.stringify([cap.increment, cap.special, cap.newSalary]));

const np = byName('ชูใจ');
check('ระดับ "ไม่เลื่อน" → ไม่ได้เลื่อน พร้อมเหตุผลจากหมายเหตุ', !np.promoted && np.reason === 'มีวันลาเกินกำหนด');
check('ทุกแถว: เงินเดือนก่อนเลื่อน + ได้เลื่อน = เงินเดือนใหม่', parsed.rows.every((r) => r.before + r.increment === r.newSalary));
check('เลขประจำตัวประชาชนแปลงเป็นข้อความเต็ม', byName('สมชาย').codes.includes('1000000000000'));

check('nameKey ตัดคำนำหน้า/ช่องว่าง/จุด', nameKey('น.ส.สมหญิง  รักเรียน') === nameKey('สมหญิง รักเรียน')
  && nameKey('นางสาวสมหญิง รักเรียน') === 'สมหญิงรักเรียน' && nameKey('ว่าที่ ร.ต.หญิง สมใจ ดี') === 'สมใจดี');

const teachers = [
  { id: 't1', employee_code: 'T001', first_name: 'สมชาย', last_name: 'ใจดี' },
  { id: 't2', employee_code: 'T002', first_name: 'สมหญิง', last_name: 'รักเรียน' },
  { id: 't3', employee_code: '3508', first_name: 'สมศรี', last_name: 'มั่นคง' },
  { id: 't4', employee_code: 'T004', first_name: 'ปิติ', last_name: 'ยินดี' },
  { id: 't5', employee_code: 'T005', first_name: 'มานี', last_name: 'มีนา' },
  { id: 't6', employee_code: 'T006', first_name: 'ชูใจ', last_name: 'ใจงาม' },
];
const m = matchTeachers(parsed.rows, teachers);
const matchedId = (n) => m.matches.find((x) => x.row.name.includes(n))?.teacher.id;
check('จับคู่ได้ 5 คน', m.matches.length === 5, `(${m.matches.length})`);
check('"น.ส." + ช่องว่างซ้อน จับคู่กับ "นางสาว"', matchedId('สมหญิง') === 't2');
check('ชื่อสะกดต่างแต่เลขที่ตำแหน่งตรงรหัส → จับคู่ด้วยรหัส', matchedId('สมศรี') === 't3');
check('คนที่ไม่มีในระบบถูกรายงาน', m.unmatched.length === 1 && m.unmatched[0].name.includes('วีระ'));

const dup = matchTeachers([...parsed.rows, { ...byName('สมชาย'), excelRow: 99 }], teachers);
check('ชื่อซ้ำในไฟล์: ใช้แถวแรก รายงานแถวที่ซ้ำ', dup.duplicates.length === 1 && dup.duplicates[0].excelRow === 99);
const sameName = matchTeachers(parsed.rows, [...teachers, { id: 't9', employee_code: 'X9', first_name: 'สมชาย', last_name: 'ใจดี' }]);
check('ชื่อซ้ำในระบบ: ไม่จับคู่ด้วยชื่อ (กันใส่ผิดคน)', !sameName.matches.some((x) => x.row.name.includes('สมชาย')));

let err = '';
try { parseSalarySheet([{ name: 'อื่น', rows: [['ไม่มีหัวตาราง']], merges: [] }]); } catch (e) { err = e.message; }
check('ไฟล์ผิดแบบ: แจ้งข้อผิดพลาดภาษาไทย', err.includes('ไม่พบชีท'), `(${err})`);
const broken = sheetsOf(readFileSync(new URL('./fixtures/salary-sample.xls', import.meta.url)));
const main = broken.find((s) => s.name === 'คำนวณรวม');
main.rows = main.rows.map((row) => (row ?? []).map((v) => (v === 'ฐานใน' ? 'อื่น' : v)));
err = '';
try { parseSalarySheet(broken); } catch (e) { err = e.message; }
check('ขาดคอลัมน์ฐานในการคำนวณ: บอกชื่อคอลัมน์ที่ขาด', err.includes('ฐานในการคำนวณ'), `(${err})`);

process.exit(failures ? 1 : 0);
