// ทดสอบหน้าเว็บด้วย Playwright โดยจำลอง Supabase (ไม่ต่อฐานข้อมูลจริง)
// รัน: python3 -m http.server 8765 (ที่รากโปรเจกต์) แล้ว node tests/ui/notice-smoke.js <โฟลเดอร์ผลลัพธ์>
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2];
const SIG = fs.readFileSync(require('path').join(__dirname, '../../assets/sig_sample.png'));
const RID_PUB = '11111111-1111-4111-8111-111111111111';
const RID_DRAFT = '22222222-2222-4222-8222-222222222222';
// เลขที่คำสั่งยาว (สมมติ) เพื่อทดสอบว่าบรรทัดหมายเหตุที่ตัดคำยังตรงแนวเดิม
const PUB = { id: RID_PUB, start_year: 2568, round_no: 1, status: 'published', order_date: '2026-04-29', notice_date: '2026-05-28',
  order_no: 'ศธ 09999/ว9999 ครั้งที่ 99/2569 ลงวันที่ 30 กันยายน 2569 เรื่อง การเลื่อนขั้นเงินเดือนข้าราชการครูและบุคลากรทางการศึกษา',
  snap_signature_path: 'signature-1.png', snap_school_name: 'โรงเรียนบ้านหนองน้ำใส', snap_affiliation: 'สำนักงานเขตพื้นที่การศึกษาประถมศึกษาทดสอบ เขต 1',
  snap_order_issuer: 'สพป.ทดสอบ เขต 1', snap_director_name: 'นายผู้อำนวยการ ทดสอบ', snap_director_title: 'ผู้อำนวยการโรงเรียนบ้านหนองน้ำใส' };
const DRAFT = { ...PUB, id: RID_DRAFT, status: 'draft', round_no: 2, start_year: 2569, snap_signature_path: null, snap_school_name: null };
const mk = (o) => ({ round_id: RID_PUB, promoted: true, before_salary: 26490, base_amount: 30200, percent: 2.3, increment: 700, special_comp: 0, new_salary: 27190, reason: null, snap_position: 'ครู', ...o });
let NOTICES = [
  mk({ id: 'n1', teacher_id: 't1', teachers: { employee_code: 'T001' }, snap_full_name: 'นางสาวปิ่นมณี ศรีสุขใส', snap_academic_rank: 'ครูชำนาญการพิเศษ' }),
  mk({ id: 'n2', teacher_id: 't2', teachers: { employee_code: 'T002' }, snap_full_name: 'นายณัฏฐ์ ปู่ฎีกาฤทธิ์', snap_academic_rank: 'ครูชำนาญการ', before_salary: 30120.5, base_amount: 31000.25, percent: 2.95, increment: 920, special_comp: 1234.5, new_salary: 31040.5 }),
  mk({ id: 'n3', teacher_id: 't3', teachers: { employee_code: 'T003' }, snap_full_name: 'นางน้ำทิพย์ ญาณวุฒิ', snap_academic_rank: null, promoted: false, base_amount: null, percent: null, increment: null, new_salary: null, reason: 'ถูกลงโทษทางวินัยในรอบการประเมินนี้ และมีวันลาเกินกว่าที่ระเบียบกำหนด' }),
  mk({ id: 'n4', teacher_id: 't4', teachers: { employee_code: 'T004' }, snap_full_name: 'นายฐิติพงษ์ กิ่งก้อยผู้ใหญ่', snap_academic_rank: 'ครูเชี่ยวชาญ' }),
];
const state = { role: 'admin', rpc: [], printCalls: 0, round: PUB, lastNoticeQuery: '' };
const check = (name, ok, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);

async function page(b, width = 1000) {
  const pg = await b.newPage({ viewport: { width, height: 1200 } });
  pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message));
  await pg.addInitScript((role) => {
    sessionStorage.setItem('sb-xepwiaxxuzgcmossejbx-auth-token', JSON.stringify({ access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u-' + role, email: role + '@school.invalid', aud: 'authenticated' } }));
    window.print = () => { window.__printed = (window.__printed || 0) + 1; };
  }, state.role);
  await pg.route('**/*.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const one = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    if (url.pathname.startsWith('/storage/v1/object/sign/') && req.method() === 'POST') return json({ signedURL: '/object/sign/signatures/signature-1.png?token=abc' });
    if (url.pathname.startsWith('/storage/v1/object/sign/')) return route.fulfill({ status: 200, contentType: 'image/png', body: SIG });
    if (url.pathname.startsWith('/rest/v1/rpc/')) { state.rpc.push({ fn: url.pathname.split('/').pop(), body: req.postDataJSON(), printedBefore: await pg.evaluate(() => window.__printed || 0) }); return json(null); }
    const table = url.pathname.replace('/rest/v1/', ''); const q = decodeURIComponent(url.search);
    let rows = [];
    if (table === 'profiles') rows = [{ role: state.role, must_change_password: false, teacher_id: state.role === 'teacher' ? 't1' : null }];
    if (table === 'rounds') rows = state.round && q.includes(`id=eq.${state.round.id}`) ? [state.round] : [];
    if (table === 'salary_notices') { state.lastNoticeQuery = q; rows = NOTICES.filter((n) => !q.includes('teacher_id=eq.') || q.includes(`teacher_id=eq.${n.teacher_id}`)); }
    if (table === 'school_settings') rows = [{ id: true, school_name: 'โรงเรียนตั้งค่าปัจจุบัน', affiliation: 'สพป.ปัจจุบัน', order_issuer: 'สพป.ปัจจุบัน', director_prefix: 'นาง', director_name: 'ผอ ปัจจุบัน', director_title: 'ผู้อำนวยการโรงเรียนตั้งค่าปัจจุบัน', signature_path: 'x.png' }];
    return json(one ? rows[0] ?? null : rows);
  });
  return pg;
}

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(() => chromium.launch());
  const base = 'http://localhost:8765/notice.html';

  // A: แอดมิน รอบเผยแพร่แล้ว ทั้งรอบ
  let pg = await page(b);
  await pg.goto(`${base}?round=${RID_PUB}&all=1`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled, null, { timeout: 15000 });
  check('A 4 sheets rendered', (await pg.$$('.sheet')).length === 4);
  check('A signature images loaded', await pg.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0) && document.images.length === 4));
  check('A no watermark on published', (await pg.$$('.watermark')).length === 0);
  check('A uses snapshot issuer', (await pg.textContent('.sheet')).includes('โรงเรียนบ้านหนองน้ำใส'));
  const t2 = await pg.textContent('.sheet:nth-child(2) table');
  check('A satang amounts kept', t2.includes('31,000.25') && t2.includes('2.95') && t2.includes('1,234.50') && t2.includes('31,040.50'), t2.replace(/\s+/g, ' '));
  const t1 = await pg.textContent('.sheet:nth-child(1) table');
  check('A integer amounts without decimals', t1.includes('30,200') && t1.includes('700') && t1.includes('0.00') && t1.includes('27,190'));
  const s3 = await pg.textContent('.sheet:nth-child(3)');
  check('A not-promoted shows reason and dashes', s3.includes('ถูกลงโทษทางวินัย') && (await pg.textContent('.sheet:nth-child(3) table')).includes('–'));
  check('A title for PDF filename', (await pg.title()).includes('2568 รอบ 1 ทั้งรอบ'), await pg.title());
  check('A no overflow warning', await pg.isHidden('#status'));
  check('A notice uses TH Sarabun New (regular + bold loaded)', await pg.evaluate(() => {
    const loaded = [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'TH Sarabun New' && f.status === 'loaded');
    return loaded.length === 2 && getComputedStyle(document.querySelector('.sheet')).fontFamily.startsWith('"TH Sarabun New"');
  }));
  check('A empty academic rank shows "-"', (await pg.textContent('.sheet:nth-child(3)')).includes('วิทยฐานะ - สังกัด'));
  const remark = await pg.$eval('.sheet .remark', (box) => {
    const label = box.querySelector('.remark-label').getBoundingClientRect();
    const lines = [...box.querySelectorAll('.remark-body > div')].map((d) => {
      const range = document.createRange();
      range.selectNodeContents(d);
      return { text: d.textContent, left: d.getBoundingClientRect().left, wraps: [...range.getClientRects()].map((r) => r.left) };
    });
    return { labelRight: label.right, lines };
  });
  const lefts = remark.lines.map((l) => l.left);
  check('A remark: 3 lines aligned after "หมายเหตุ :"',
    remark.lines.length === 3 && lefts.every((x) => Math.abs(x - lefts[0]) < 0.5) && lefts[0] > remark.labelRight, JSON.stringify(lefts));
  check('A remark: line 1/2/3 text', remark.lines[0].text.startsWith('เลื่อนเงินเดือน') && remark.lines[1].text.startsWith('ตามคำสั่ง')
    && !remark.lines[1].text.includes('สั่ง ณ วันที่') && remark.lines[2].text === 'สั่ง ณ วันที่ 29 เมษายน 2569');
  const wraps = remark.lines[1].wraps;
  check('A remark: wrapped order line stays aligned', wraps.length >= 2 && wraps.every((x) => Math.abs(x - lefts[0]) < 0.5), JSON.stringify(wraps));
  const wetHref = await pg.getAttribute('#wetLink', 'href');
  check('A staff sees wet-sign button', !(await pg.isHidden('#wetLink')) && (await pg.textContent('#wetLink')).includes('เซ็นสด')
    && wetHref.includes('wet=1') && wetHref.includes('print=1'), wetHref);
  await pg.click('#printBtn');
  await pg.waitForFunction(() => window.__printed === 1);
  check('A log_download before print', state.rpc.length === 1 && state.rpc[0].fn === 'log_download' && state.rpc[0].body.p_round === RID_PUB && state.rpc[0].printedBefore === 0);
  await pg.emulateMedia({ media: 'print' });
  // ตอนพิมพ์: เส้นตารางเป็นเส้น SVG ทับขอบช่องพอดี และไม่วาดเส้นขอบ CSS (viewer ปัดเส้นขอบหนาไม่เท่ากัน)
  const tableRules = () => pg.$eval('.sheet table', (t) => {
    const cells = [...t.querySelectorAll('td, th')];
    const svg = (c) => c.querySelector(':scope > svg.rules');
    return {
      cells: cells.length, lines: t.querySelectorAll('svg.rules line').length,
      svgShown: cells.every((c) => svg(c) && getComputedStyle(svg(c)).display !== 'none'),
      svgHidden: cells.every((c) => svg(c) && getComputedStyle(svg(c)).display === 'none'),
      cssBorders: [...new Set(cells.map((c) => getComputedStyle(c).borderTopColor))].join('|'),
      onCellEdges: cells.every((c) => {
        const a = c.getBoundingClientRect(), r = svg(c).getBoundingClientRect();
        return ['left', 'top', 'right', 'bottom'].every((k) => Math.abs(a[k] - r[k]) < 0.05);
      }),
    };
  });
  const printRules = await tableRules();
  check('A print: table rules are SVG lines on the cell edges, CSS borders not drawn',
    printRules.cells === 11 && printRules.lines === 28 && printRules.svgShown && printRules.onCellEdges
    && printRules.cssBorders === 'rgba(0, 0, 0, 0)', JSON.stringify(printRules));
  await pg.pdf({ path: `${OUT}/notice-all.pdf`, preferCSSPageSize: true, printBackground: true });
  await pg.emulateMedia({ media: 'screen' });
  const screenRules = await tableRules();
  check('A screen: CSS borders drawn, SVG rules hidden', screenRules.svgHidden && screenRules.cssBorders === 'rgb(51, 51, 51)', JSON.stringify(screenRules));

  // A2: ฉบับสำหรับ ผอ. เซ็นสด (ไม่มีภาพลายเซ็น และเปิดหน้าต่างพิมพ์ให้เอง)
  const rpcBefore = state.rpc.length;
  await pg.goto(`http://localhost:8765/${wetHref}`);
  await pg.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 });
  check('A2 wet-sign prints automatically', true);
  check('A2 wet-sign has no signature image', (await pg.$$('.sig-img img')).length === 0 && (await pg.$$('.sheet')).length === 4);
  const sig = await pg.textContent('.sheet .sig');
  check('A2 wet-sign keeps "ลงชื่อ" line and director name', sig.includes('ลงชื่อ') && sig.includes('(นายผู้อำนวยการ ทดสอบ)'));
  check('A2 wet-sign title and note', (await pg.title()).includes('สำหรับเซ็นสด') && (await pg.textContent('#status')).includes('ลงนามด้วยปากกา'));
  check('A2 wet-sign logs download before print',
    state.rpc.length === rpcBefore + 1 && state.rpc.at(-1).fn === 'log_download' && state.rpc.at(-1).printedBefore === 0);
  check('A2 link back to signed version',
    (await pg.textContent('#wetLink')) === 'แสดงแบบมีภาพลายเซ็น' && !(await pg.getAttribute('#wetLink', 'href')).includes('wet='));
  await pg.emulateMedia({ media: 'print' });
  await pg.pdf({ path: `${OUT}/notice-wet.pdf`, preferCSSPageSize: true, printBackground: true });
  check('A page errors', pg.errs.length === 0, JSON.stringify(pg.errs));
  await pg.close();

  // B: แอดมิน รอบร่าง
  state.round = DRAFT; NOTICES = NOTICES.map((n) => ({ ...n, round_id: RID_DRAFT }));
  pg = await page(b);
  await pg.goto(`${base}?round=${RID_DRAFT}&all=1`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled, null, { timeout: 15000 });
  check('B watermark on draft', (await pg.$$('.watermark')).length === 4);
  check('B no signature image on draft', (await pg.$$('.sig-img img')).length === 0);
  check('B uses current settings', (await pg.textContent('.sheet')).includes('โรงเรียนตั้งค่าปัจจุบัน') && (await pg.textContent('.sheet')).includes('(นางผอ ปัจจุบัน)'));
  check('B draft status shown', (await pg.textContent('#status')).includes('ฉบับร่าง'));
  check('B no wet-sign button on draft', await pg.isHidden('#wetLink'));
  await pg.emulateMedia({ media: 'print' });
  await pg.pdf({ path: `${OUT}/notice-draft.pdf`, preferCSSPageSize: true, printBackground: true });
  await pg.close();

  // C: ครู เห็นเฉพาะของตัวเอง แม้ส่ง teacher ของคนอื่นมา
  state.role = 'teacher'; state.round = PUB; NOTICES = NOTICES.map((n) => ({ ...n, round_id: RID_PUB }));
  pg = await page(b, 390);
  await pg.goto(`${base}?round=${RID_PUB}&teacher=33333333-3333-4333-8333-333333333333`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled, null, { timeout: 15000 });
  check('C teacher query filtered to own', state.lastNoticeQuery.includes('teacher_id=eq.t1'), state.lastNoticeQuery);
  check('C single sheet', (await pg.$$('.sheet')).length === 1);
  check('C mobile no horizontal scroll', await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await pg.evaluate(() => `${document.documentElement.scrollWidth}/${innerWidth}`));
  await pg.screenshot({ path: `${OUT}/notice-mobile.png` });
  check('C teacher has no wet-sign button', await pg.isHidden('#wetLink'));
  await pg.goto(`${base}?round=${RID_PUB}&wet=1`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled, null, { timeout: 15000 });
  check('C teacher ignores wet=1 (signature still shown)', (await pg.$$('.sig-img img')).length === 1 && await pg.isHidden('#wetLink'));
  await pg.close();

  // D: ไม่พบเอกสาร
  state.role = 'admin';
  pg = await page(b);
  await pg.goto(`${base}?round=not-a-uuid`);
  await pg.waitForSelector('.not-found');
  check('D invalid id -> not found', (await pg.textContent('.not-found')) === 'ไม่พบเอกสาร' && await pg.isHidden('#printBtn'));
  state.round = null;
  await pg.goto(`${base}?round=${RID_PUB}&all=1`);
  await pg.waitForSelector('.not-found');
  check('D missing round -> not found', true);
  await pg.close();

  // E: เหตุผลยาวจนล้นหน้า
  state.round = PUB;
  NOTICES = [mk({ id: 'n9', teacher_id: 't9', teachers: { employee_code: 'T009' }, snap_full_name: 'นายทดสอบ ยาวมาก', promoted: false, base_amount: null, percent: null, increment: null, new_salary: null, reason: 'เหตุผลยาวมาก '.repeat(160) })];
  pg = await page(b);
  await pg.goto(`${base}?round=${RID_PUB}`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled, null, { timeout: 15000 });
  check('E overflow warning shown', (await pg.textContent('#status')).includes('เกิน 1 หน้า'));
  await pg.close();

  // F: โหมดตัวอย่าง
  pg = await page(b);
  await pg.goto(`${base}?demo=1`);
  await pg.waitForFunction(() => !document.getElementById('printBtn').disabled);
  await pg.emulateMedia({ media: 'print' });
  await pg.pdf({ path: `${OUT}/notice-demo.pdf`, preferCSSPageSize: true, printBackground: true });
  check('F demo page errors', pg.errs.length === 0, JSON.stringify(pg.errs));
  await b.close();
})();
