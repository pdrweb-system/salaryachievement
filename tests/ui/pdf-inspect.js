// อ่าน PDF ที่ Chrome สร้าง เฉพาะส่วนที่การทดสอบต้องใช้: ฟอนต์ที่ฝัง และวิธีวาดเส้นตาราง
const zlib = require('zlib');

// stream ทุกตัว (คลาย Flate ให้แล้ว) — Chrome เขียน /Length เป็นตัวเลขตรง ๆ
function streams(buf) {
  const s = buf.toString('latin1');
  const out = [];
  const re = /(\d+) 0 obj\s*<<((?:(?!>>)[\s\S])*)>>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const len = /\/Length (\d+)(?!\s+\d+\s+R)/.exec(m[2]);
    if (!len) continue;
    const start = re.lastIndex;
    let data = buf.subarray(start, start + Number(len[1]));
    if (m[2].includes('/FlateDecode')) {
      try { data = zlib.inflateSync(data); } catch { continue; }
    }
    out.push({ id: Number(m[1]), data });
    re.lastIndex = start + Number(len[1]);
  }
  return out;
}

// ฟอนต์ TrueType ที่ฝัง: ชื่อ + รายชื่อตารางในไฟล์ฟอนต์ (เช่น มี fpgm/cvt = ยังมี hinting)
function embeddedFonts(buf) {
  const s = buf.toString('latin1');
  const files = new Map(streams(buf).map((st) => [st.id, st.data]));
  const out = [];
  for (const m of s.matchAll(/<<((?:(?!>>)[\s\S])*\/Type \/FontDescriptor(?:(?!>>)[\s\S])*)>>/g)) {
    const name = /\/FontName \/(\S+)/.exec(m[1]);
    const ref = /\/FontFile2 (\d+) 0 R/.exec(m[1]);
    const data = ref && files.get(Number(ref[1]));
    if (!name || !data) continue;
    const n = data.readUInt16BE(4);
    const tables = Array.from({ length: n }, (_, i) => data.toString('latin1', 12 + 16 * i, 16 + 16 * i));
    out.push({ name: name[1].replace(/^[A-Z]{6}\+/, ''), tables });
  }
  return out;
}

// เส้นในหน้าเอกสาร: thinFills = สี่เหลี่ยมสีทึบบาง ≤1 หน่วย ยาว ≥10 หน่วย (แบบที่ viewer ปัดหนาไม่เท่ากัน)
// strokes = จำนวนคำสั่งลากเส้น (S); เส้นจุดของช่องเหตุผลเป็น pattern จึงไม่นับเป็น thinFills
function ruleStats(buf) {
  let thinFills = 0, strokes = 0;
  for (const { data } of streams(buf)) {
    const lines = data.toString('latin1').split('\n');
    if (!lines.some((l) => l.endsWith(' Tf'))) continue;   // เฉพาะเนื้อหาหน้ากระดาษ
    let fill = null;
    lines.forEach((l, i) => {
      if (l.endsWith(' rg')) fill = 'solid';
      else if (l.endsWith(' scn')) fill = 'pattern';
      const r = /^(\S+) (\S+) (\S+) (\S+) re$/.exec(l);
      if (r && lines[i + 1] === 'f' && fill === 'solid') {
        const w = Math.abs(Number(r[3])), h = Math.abs(Number(r[4]));
        if (Math.min(w, h) <= 1.01 && Math.max(w, h) >= 10) thinFills += 1;
      }
      if (l === 'S') strokes += 1;
    });
  }
  return { thinFills, strokes, strokeAdjust: buf.includes('/SA true') };
}

module.exports = { streams, embeddedFonts, ruleStats };
