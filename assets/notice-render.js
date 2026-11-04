import { formatThaiDate, roundPeriod, roundPeriodNoYear } from './thai-date.js';
import { el } from './dom.js';

// เงินจำนวนเต็มแสดงแบบไม่มีทศนิยมตามใบจริง ถ้ามีสตางค์แสดง 2 ตำแหน่ง (ไม่ปัดทิ้ง)
const money = (n) => {
  const v = Number(n);
  const digits = Number.isInteger(v) ? 0 : 2;
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const fixed2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const box = (on) => el('span', { class: 'box' }, on ? '✓' : '');

// เส้นตารางตอนพิมพ์/บันทึก PDF วาดเป็นเส้น SVG (stroke) แทนเส้นขอบ CSS:
// Chrome บันทึกเส้นขอบตารางลง PDF เป็นสี่เหลี่ยมทึบบาง ๆ ซึ่ง Acrobat/Edge ปัดเป็นหนา 2–3 จุดไม่เท่ากัน
// ส่วนเส้น stroke ได้ stroke adjustment จึงหนาเท่ากันทุกเส้นเหมือนกรอบช่องติ๊ก (บนจอยังใช้เส้นขอบ CSS ดู notice.css)
// แต่ละช่องวาดขอบขวาและล่างของตัวเอง ช่องแถวบนสุดวาดขอบบน ช่องคอลัมน์ซ้ายสุดวาดขอบซ้าย จึงไม่มีเส้นซ้อน
const SVG_NS = 'http://www.w3.org/2000/svg';
function rules({ top = false, left = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'rules');
  svg.setAttribute('aria-hidden', 'true');
  const line = (x1, y1, x2, y2) => {
    const l = document.createElementNS(SVG_NS, 'line');
    for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) l.setAttribute(k, v);
    svg.append(l);
  };
  if (top) line(0, 0, '100%', 0);
  if (left) line(0, 0, 0, '100%');
  line(0, '100%', '100%', '100%');
  line('100%', 0, '100%', '100%');
  return svg;
}
const dot = (text) => el('span', { class: 'dot' }, text || ' '.repeat(10));
const orBlank = (v) => v || '……………';

// issuer = { school_name, affiliation, order_issuer, director_name (รวมคำนำหน้า), director_title }
// signatureUrl: เฉพาะรอบที่เผยแพร่แล้ว; draft = true ใส่ลายน้ำ "ฉบับร่าง"; label = ข้อความมุมขวาบน
export function renderNotice({ issuer, round, notice, signatureUrl = null, draft = false, label = null }) {
  const sheet = el('section', { class: 'sheet' });
  const p = notice.promoted;

  if (draft) sheet.append(el('div', { class: 'watermark', 'aria-hidden': 'true' }, el('span', {}, 'ฉบับร่าง — ยังไม่อนุมัติ')));
  if (label) sheet.append(el('div', { class: 'corner-label' }, label));
  sheet.append(el('div', { class: 'secret' }, 'ลับ'));
  sheet.append(el('h1', {}, 'หนังสือแจ้งผลการเลื่อนเงินเดือน'));

  const r1 = round.round_no === 1, r2 = round.round_no === 2;
  sheet.append(el('p', {}, 'รอบการประเมิน',
    el('span', { class: 'round-row' }, box(r1),
      `รอบที่ 1 (${r1 ? roundPeriod(round.start_year, 1) : roundPeriodNoYear(1)})`),
    el('span', { class: 'round-row' }, box(r2),
      `รอบที่ 2 (${r2 ? roundPeriod(round.start_year, 2) : roundPeriodNoYear(2)})`)));

  sheet.append(el('p', {},
    'ชื่อ ', dot(notice.snap_full_name), ' ตำแหน่ง ', dot(notice.snap_position),
    ' โรงเรียน ', dot(issuer.school_name), el('br'),
    'วิทยฐานะ ', dot(notice.snap_academic_rank?.trim() || '-'), ' สังกัด ', dot(issuer.affiliation), el('br'),   // ไม่มีวิทยฐานะ แสดง "-"
    'เงินเดือนก่อนเลื่อน ', dot(notice.before_salary != null ? money(notice.before_salary) : ''), ' บาท'));

  sheet.append(el('p', {}, box(p), 'ได้รับการเลื่อนเงินเดือน'));

  const th = (text, attrs = {}, edge) => el('th', attrs, ...text.split('\n').flatMap((t, i) => (i ? [el('br'), t] : [t])), rules(edge));
  const cell = (v, f, edge) => el('td', {}, p && v != null ? f(v) : '–', rules(edge));
  const topEdge = { top: true };
  sheet.append(el('table', {},
    el('tr', {},
      th('ฐานในการคำนวณ\n(บาท)', { rowspan: 2 }, { top: true, left: true }), th('ร้อยละ\nที่ได้เลื่อน', { rowspan: 2 }, topEdge),
      th('จำนวนเงินที่ได้เพิ่ม', { colspan: 2 }, topEdge), th('เงินเดือนที่ได้รับ\n(บาท)', { rowspan: 2 }, topEdge)),
    el('tr', {}, th('เงินเดือน\nที่ได้เลื่อน (บาท)'), th('เงินค่าตอบแทน\nพิเศษ (บาท)')),
    el('tr', {},
      cell(notice.base_amount, money, { left: true }), cell(notice.percent, fixed2), cell(notice.increment, money),
      cell(notice.special_comp ?? 0, fixed2), cell(notice.new_salary, money))));

  sheet.append(el('p', { class: 'not-promoted' }, box(!p), 'กรณีไม่ได้รับการเลื่อนเงินเดือน เนื่องจาก (เหตุผล)'));
  sheet.append(el('div', { class: 'reason' }, !p && notice.reason ? notice.reason : ''));

  const sigImg = el('div', { class: 'sig-img' });
  if (signatureUrl) sigImg.append(el('img', { src: signatureUrl, alt: '' }));
  sheet.append(el('div', { class: 'sig' }, sigImg,
    'ลงชื่อ......................................................', el('br'),
    `(${orBlank(issuer.director_name)})`, el('br'),
    orBlank(issuer.director_title), el('br'),
    `วันที่ ${orBlank(formatThaiDate(round.notice_date))}`));

  // ข้อความหมายเหตุทุกบรรทัดเริ่มตรงกันหลัง "หมายเหตุ :" (บรรทัดที่ยาวจนตัดคำก็ยังตรงแนวเดิม)
  sheet.append(el('div', { class: 'remark' },
    el('span', { class: 'remark-label' }, 'หมายเหตุ :'),
    el('div', { class: 'remark-body' },
      el('div', {}, 'เลื่อนเงินเดือนข้าราชการครูและบุคลากรทางการศึกษา'),
      el('div', {}, `ตามคำสั่ง ${orBlank(issuer.order_issuer)} ที่ ${orBlank(round.order_no)}`),
      el('div', {}, `สั่ง ณ วันที่ ${orBlank(formatThaiDate(round.order_date))}`))));

  sheet.append(el('div', { class: 'secret foot' }, 'ลับ'));
  return sheet;
}

// เนื้อหาล้นลงไปทับคำว่า "ลับ" ด้านล่าง = เกิน 1 หน้า A4
export function overflows(sheet) {
  const foot = sheet.querySelector('.secret.foot');
  const last = foot.previousElementSibling;
  return last.getBoundingClientRect().bottom > foot.getBoundingClientRect().top;
}
