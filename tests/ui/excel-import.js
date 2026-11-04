// ทดสอบปุ่ม "นำเข้าจาก Excel" ในหน้าแอดมินด้วย Playwright โดยจำลอง Supabase (ไม่ต่อฐานข้อมูลจริง)
// ใช้ไฟล์ข้อมูลสมมติ tests/fixtures/salary-sample.xls
// รัน: python3 -m http.server 8765 (ที่รากโปรเจกต์) แล้ว node tests/ui/excel-import.js <โฟลเดอร์ผลลัพธ์>
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { newPage, report } = require('./mock');

const OUT = process.argv[2] || '.';
const FIXTURE = path.join(__dirname, '../fixtures/salary-sample.xls');
const T = (id, code, prefix, first, last) => ({ id, employee_code: code, prefix, first_name: first, last_name: last, position: 'ครู', academic_rank: null, active: true });
const tables = {
  teachers: [
    T('t1', 'T001', 'นาย', 'สมชาย', 'ใจดี'), T('t2', 'T002', 'นางสาว', 'สมหญิง', 'รักเรียน'), T('t3', '3508', 'นาง', 'สมศรี', 'มั่นคง'),
    T('t4', 'T004', 'นาย', 'ปิติ', 'ยินดี'), T('t5', 'T005', 'นางสาว', 'มานี', 'มีนา'), T('t6', 'T006', 'นาย', 'ชูใจ', 'ใจงาม'),
  ],
  rounds: [
    { id: 'r1', start_year: 2569, round_no: 1, status: 'draft', order_no: '200/2569', order_date: '2026-04-29', notice_date: '2026-05-28' },
    { id: 'r0', start_year: 2568, round_no: 2, status: 'published', order_no: '1/2568', order_date: '2025-10-01', notice_date: '2025-10-05' },
  ],
  salary_notices: [{ id: 'n1', round_id: 'r1', teacher_id: 't1', promoted: true, before_salary: 1, base_amount: 1, percent: 1, increment: 10, special_comp: 0, new_salary: 11, reason: null }],
  audit_log: [],
  profiles: [],
};

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(() => chromium.launch());
  const pg = await newPage(b, { role: 'admin', tables, width: 1280 });
  const dialogs = [];
  pg.on('dialog', (d) => dialogs.push(d.message()));
  await pg.goto('http://localhost:8765/admin.html');
  await pg.waitForSelector('#roundRows tr button');
  await pg.click('#roundRows tr:first-child button');
  await pg.waitForSelector('table.grid tbody tr');

  report('ปุ่มนำเข้าแสดงในรอบที่เป็นร่าง', await pg.isVisible('.importer button'));
  await pg.setInputFiles('.importer input[type=file]', FIXTURE);
  await pg.waitForFunction(() => /นำเข้าจากชีท|นำเข้าไม่สำเร็จ/.test(document.querySelector('.importer .msg')?.textContent ?? ''), null, { timeout: 20000 });
  const summary = await pg.textContent('.importer .msg');
  report('สรุปการนำเข้า 5 คนจากชีทคำนวณรวม', summary.includes('นำเข้าจากชีท "คำนวณรวม" แล้ว 5 คน'), summary.split('\n')[0]);
  report('ถามยืนยันก่อนทับตัวเลขที่มีอยู่', dialogs.some((m) => m.includes('ต้องการแทนที่')));
  report('เตือนว่าไฟล์คนละรอบกับที่เปิดอยู่', summary.includes('ครั้งที่ 2 (1 ตุลาคม 2569)') && summary.includes('รอบที่ 1'));
  report('รายงานชื่อที่ไม่มีในระบบ', summary.includes('ไม่พบในระบบ 1 รายการ') && summary.includes('วีระ'));
  report('รายงานครูที่ไม่มีในไฟล์', summary.includes('ครูที่ไม่มีในไฟล์') && summary.includes('นายปิติ ยินดี'));

  const row = (name) => `table.grid tbody tr:has-text("${name}")`;
  const val = (name, field) => pg.inputValue(`${row(name)} [name=${field}]`);
  report('ชุดเพิ่มเติม: ร้อยละ 3 ได้เลื่อน 910 เงินเดือนใหม่ 27400',
    (await val('สมชาย', 'percent')) === '3' && (await val('สมชาย', 'increment')) === '910' && (await val('สมชาย', 'new_salary')) === '27400');
  report('ไม่มีคำเตือนเมื่อค่าตรงกับสูตร', await pg.isHidden(`${row('สมชาย')} td:nth-child(6) .warn`));
  report('เงินเดือนเต็มขั้น: ได้เลื่อน 0 ค่าตอบแทนพิเศษ 1465.1',
    (await val('มานี', 'increment')) === '0' && (await val('มานี', 'special_comp')) === '1465.1' && (await val('มานี', 'new_salary')) === '69040');
  report('เต็มขั้น: เตือนว่าต่างจากค่าที่ระบบคำนวณ (1,470)', (await pg.textContent(`${row('มานี')} td:nth-child(6) .warn`)).includes('1,470')
    && await pg.isVisible(`${row('มานี')} td:nth-child(6) .warn`));
  report('ไม่ได้เลื่อน: เลือก "ไม่ได้เลื่อน" พร้อมเหตุผล และปิดช่องตัวเลข',
    (await val('ชูใจ', 'promoted')) === '0' && (await val('ชูใจ', 'reason')) === 'มีวันลาเกินกำหนด' && await pg.isDisabled(`${row('ชูใจ')} [name=base_amount]`));
  report('จับคู่ด้วยเลขที่ตำแหน่ง (ชื่อในไฟล์สะกดต่าง)', (await val('สมศรี', 'increment')) === '820');
  report('"น.ส." จับคู่กับ "นางสาว"', (await val('สมหญิง', 'increment')) === '860');
  report('ครูที่ไม่มีในไฟล์ไม่ถูกแตะ', (await val('ปิติ', 'before_salary')) === '');
  report('ไฮไลต์แถวที่นำเข้า 5 แถว', (await pg.$$('table.grid tr.imported')).length === 5);
  await pg.screenshot({ path: `${OUT}/excel-import.png`, fullPage: true });

  pg.calls.length = 0;
  await pg.click('#roundEditor .button-row button.primary');
  await pg.waitForFunction(() => document.getElementById('roundMsg').textContent === 'บันทึกแล้ว', null, { timeout: 10000 });
  const up = pg.calls.find((c) => c.table === 'salary_notices' && c.method === 'POST');
  const sent = (id) => up?.body.find((x) => x.teacher_id === id);
  report('บันทึก: ส่ง 5 แถว (ข้ามครูที่ไม่มีข้อมูล)', up?.body.length === 5, `(${up?.body.length})`);
  report('บันทึก: ค่าตอบแทนพิเศษของคนเต็มขั้น', sent('t5')?.special_comp === 1465.1 && sent('t5')?.increment === 0);
  report('บันทึก: ไม่ได้เลื่อน ส่งตัวเลขว่างพร้อมเหตุผล', sent('t6')?.promoted === false && sent('t6')?.base_amount === null && sent('t6')?.reason === 'มีวันลาเกินกำหนด');

  // ไฟล์เสีย
  await pg.click('#roundRows tr:first-child button');
  await pg.waitForSelector('.importer input[type=file]', { state: 'attached' });
  await pg.setInputFiles('.importer input[type=file]', { name: 'broken.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('ไม่ใช่ไฟล์ excel') });
  await pg.waitForFunction(() => /นำเข้าไม่สำเร็จ/.test(document.querySelector('.importer .msg')?.textContent ?? ''), null, { timeout: 20000 });
  report('ไฟล์เสีย: แจ้งข้อผิดพลาด ไม่แตะตาราง', (await pg.$$('table.grid tr.imported')).length === 0, await pg.textContent('.importer .msg'));

  // รอบที่เผยแพร่แล้ว: ไม่มีปุ่มนำเข้า
  await pg.click('#roundRows tr:nth-child(2) button');
  await pg.waitForFunction(() => document.querySelector('#roundEditor h2')?.textContent.includes('2568'));
  report('รอบที่เผยแพร่แล้วไม่มีปุ่มนำเข้า', !(await pg.$('.importer')));
  report('ไม่มี JS error', pg.errs.length === 0, JSON.stringify(pg.errs));
  await b.close();
})();
