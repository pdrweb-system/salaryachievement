"""สร้าง TH Sarabun New แบบไม่มี hinting (WOFF2) จากไฟล์ TTF ต้นฉบับของ SIPA

ไฟล์ต้นฉบับมีคำสั่ง hinting แบบเก่าสำหรับจอ Windows สมัยก่อน และตาราง gasp สั่งให้ "จัดเส้นตามพิกเซลโดยไม่ลบรอยหยัก"
ที่ขนาด 9–45 พิกเซล โปรแกรมอ่าน PDF (Acrobat, Edge) ทำตามคำสั่งนี้ แต่เบราว์เซอร์ไม่ทำ ตัวอักษรใน PDF จึงดูบาง/หยักต่างจากบนเว็บ
สคริปต์นี้ตัดเฉพาะส่วน hinting ออก รูปอักษร ระยะห่าง และตาราง OpenType (GSUB/GPOS) คงเดิมทุกตัว

ใช้: python3 -I tools/unhint-font.py THSarabunNew.ttf assets/fonts/THSarabunNew.woff2
ต้องมี fonttools และ brotli (pip install fonttools brotli)
"""
import sys

from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import ttProgram

# GPL-2 ข้อ 2(a): ไฟล์ที่แก้ต้องระบุว่าแก้อะไรและเมื่อไร (ถ้าแก้เพิ่มให้ปรับข้อความนี้และ assets/fonts/THSarabunNew-LICENSE.txt)
NOTE = ('Modified 2026-11-04 for the salary notice web app: TrueType hinting removed (unhinted, gasp/prep set '
        'for smooth rendering) and converted to WOFF2. Original: TH Sarabun New 1.35 (SIPA).')


def unhint(src, dst):
    font = TTFont(src)
    # คำสั่ง hinting ทั้งหมด + ตารางที่ใช้กับ hinting เท่านั้น (DSIG ใช้ไม่ได้อยู่แล้วเมื่อไฟล์เปลี่ยน)
    for tag in ('fpgm', 'cvt ', 'prep', 'hdmx', 'VDMX', 'LTSH', 'DSIG'):
        if tag in font:
            del font[tag]
    glyf = font['glyf']
    for name in font.getGlyphOrder():
        glyph = glyf[name]
        if hasattr(glyph, 'program'):
            glyph.program = ttProgram.Program()
            glyph.program.fromBytecode(b'')
    # แบบเดียวกับ gftools fix-unhinted: ลบรอยหยักทุกขนาด + prep เปิดแค่ dropout control
    gasp = newTable('gasp')
    gasp.gaspRange = {0xFFFF: 0x000F}
    font['gasp'] = gasp
    prep = newTable('prep')
    prep.program = ttProgram.Program()
    prep.program.fromAssembly(['PUSHW[]', '511', 'SCANCTRL[]', 'PUSHB[]', '4', 'SCANTYPE[]'])
    font['prep'] = prep
    maxp = font['maxp']
    maxp.maxZones, maxp.maxTwilightPoints, maxp.maxStorage = 1, 0, 0
    maxp.maxFunctionDefs, maxp.maxInstructionDefs = 0, 0
    maxp.maxStackElements, maxp.maxSizeOfInstructions = 1, 0
    # ไม่มี hinting แล้ว: ไม่ต้องบังคับ ppem เป็นจำนวนเต็ม (bit 3) และความกว้างตัวอักษรไม่เปลี่ยนตามคำสั่ง (bit 4)
    font['head'].flags &= ~((1 << 3) | (1 << 4))
    names = font['name']
    for pid, eid, lid in {(r.platformID, r.platEncID, r.langID) for r in names.names if r.nameID == 1}:
        if pid in (1, 3):
            names.setName(NOTE, 10, pid, eid, lid)
    font.flavor = 'woff2' if dst.endswith('.woff2') else None
    font.save(dst)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    unhint(sys.argv[1], sys.argv[2])
