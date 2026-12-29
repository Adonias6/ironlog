// Minimal, dependency-free OOXML workbook reader/writer. Uses ZIP stored entries for export;
// handles stored and deflated entries for imports from Excel. No remote services.
import { FIELDS } from "./model.js";
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const bytes = (s) => encoder.encode(s);
function concat(parts) {
  const total = parts.reduce((s, p) => s + p.length, 0),
    out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data) {
  let c = 0xffffffff;
  for (const x of data) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  let offset = 0;
  const local = [],
    central = [];
  for (const [name, value] of Object.entries(files)) {
    const ns = bytes(name),
      data = bytes(value),
      crc = crc32(data),
      l = new Uint8Array(30),
      c = new Uint8Array(46),
      lv = new DataView(l.buffer),
      cv = new DataView(c.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, ns.length, true);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, ns.length, true);
    cv.setUint32(42, offset, true);
    local.push(l, ns, data);
    central.push(c, ns);
    offset += l.length + ns.length + data.length;
  }
  const dir = concat(central),
    end = new Uint8Array(22),
    dv = new DataView(end.buffer);
  dv.setUint32(0, 0x06054b50, true);
  dv.setUint16(8, Object.keys(files).length, true);
  dv.setUint16(10, Object.keys(files).length, true);
  dv.setUint32(12, dir.length, true);
  dv.setUint32(16, offset, true);
  return concat([...local, dir, end]);
}
const xmlHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const escape = (s) =>
  String(s ?? "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const col = (n) => {
  let s = "";
  for (n++; n; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
function sheet(rows) {
  const body = rows
    .map(
      (r, i) =>
        `<row r="${i + 1}">${r
          .map((v, j) => {
            if (v === null || v === undefined || v === "") return "";
            const ref = `${col(j)}${i + 1}`;
            return typeof v === "number"
              ? `<c r="${ref}"><v>${v}</v></c>`
              : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  return `${xmlHead}<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="40" customWidth="1"/><col min="2" max="2" width="15" customWidth="1"/><col min="3" max="4" width="25" customWidth="1"/><col min="5" max="8" width="13" customWidth="1"/><col min="9" max="9" width="50" customWidth="1"/></cols><sheetData>${body}</sheetData><autoFilter ref="A1:${col(rows[0].length - 1)}${Math.max(1, rows.length)}"/></worksheet>`;
}
export function buildWorkbook(rows, sleepRows = []) {
  return zip({
    "[Content_Types].xml": `${xmlHead}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${xmlHead}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Raw Sets" sheetId="1" r:id="rId1"/><sheet name="Raw Sleep" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    "xl/worksheets/sheet2.xml": sheet([
      ["date","bedtime","wakeTime","durationMinutes","quality","headache","severity","notes"],
      ...sleepRows.map(r => [r.date,r.bedtime,r.wakeTime,r.durationMinutes,r.quality,
        r.headache == null ? "" : r.headache ? "Yes" : "No",r.severity ?? "",r.notes]),
    ]),
    "xl/worksheets/sheet1.xml": sheet([
      FIELDS,
      ...rows.map((r) => FIELDS.map((f) => r[f])),
    ]),
  });
}
async function unzip(buffer) {
  const a = new Uint8Array(buffer),
    dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
  if (a.length > 40_000_000)
    throw new Error("Workbook is too large (40 MB maximum).");
  let e = -1;
  for (let i = a.length - 22; i >= Math.max(0, a.length - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) {
      e = i;
      break;
    }
  if (e < 0) throw new Error("Not a valid XLSX file.");
  const result = new Map(),
    count = dv.getUint16(e + 10, true);
  let pos = dv.getUint32(e + 16, true);
  if (count > 1000) throw new Error("Too many workbook files.");
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(pos, true) !== 0x02014b50)
      throw new Error("Invalid workbook archive.");
    const method = dv.getUint16(pos + 10, true),
      len = dv.getUint32(pos + 20, true),
      uncompressed = dv.getUint32(pos + 24, true),
      nameLen = dv.getUint16(pos + 28, true),
      extra = dv.getUint16(pos + 30, true),
      comment = dv.getUint16(pos + 32, true),
      local = dv.getUint32(pos + 42, true),
      name = decoder.decode(a.slice(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extra + comment;
    if (!name.startsWith("xl/")) continue;
    if (uncompressed > 40_000_000)
      throw new Error("Workbook worksheet is too large.");
    if (dv.getUint32(local, true) !== 0x04034b50)
      throw new Error("Invalid ZIP entry.");
    const start =
      local +
      30 +
      dv.getUint16(local + 26, true) +
      dv.getUint16(local + 28, true);
    let data = a.slice(start, start + len);
    if (method === 8) {
      data = new Uint8Array(
        await new Response(
          new Blob([data])
            .stream()
            .pipeThrough(new DecompressionStream("deflate-raw")),
        ).arrayBuffer(),
      );
    } else if (method !== 0)
      throw new Error("Unsupported workbook compression.");
    result.set(name, decoder.decode(data));
  }
  return result;
}
const parse = (s) => {
  const doc = new DOMParser().parseFromString(s, "application/xml");
  if (doc.getElementsByTagName("parsererror").length)
    throw new Error("Invalid workbook XML.");
  return doc;
};
function textNodes(element) {
  return [...element.getElementsByTagNameNS("*", "t")]
    .map((e) => e.textContent)
    .join("");
}
const excelDate = (n) =>
  new Date(Date.UTC(1899, 11, 30) + Number(n) * 86400000)
    .toISOString()
    .slice(0, 10);
export async function readWorkbook(buffer) {
  const files = await unzip(buffer),
    wb = parse(files.get("xl/workbook.xml") || ""),
    rels = parse(files.get("xl/_rels/workbook.xml.rels") || ""),
    targetSheet = [...wb.getElementsByTagNameNS("*", "sheet")].find(
      (x) => x.getAttribute("name") === "Raw Sets",
    );
  if (!targetSheet)
    throw new Error("Workbook must contain a sheet named Raw Sets.");
  const rid =
      targetSheet.getAttributeNS(rel, "id") || targetSheet.getAttribute("r:id"),
    target = [...rels.getElementsByTagNameNS("*", "Relationship")]
      .find((x) => x.getAttribute("Id") === rid)
      ?.getAttribute("Target");
  const path = target?.startsWith("/") ? target.slice(1) : "xl/" + target;
  if (!files.has(path)) throw new Error("Raw Sets sheet is missing.");
  const shared = files.has("xl/sharedStrings.xml")
    ? [
        ...parse(files.get("xl/sharedStrings.xml")).getElementsByTagNameNS(
          "*",
          "si",
        ),
      ].map(textNodes)
    : [];
  const doc = parse(files.get(path)),
    matrix = [...doc.getElementsByTagNameNS("*", "row")].map((row) => {
      const values = [];
      for (const c of row.getElementsByTagNameNS("*", "c")) {
        const ref = c.getAttribute("r") || "",
          letters = ref.match(/^[A-Z]+/i)?.[0];
        if (!letters) continue;
        let idx = 0;
        for (const ch of letters.toUpperCase())
          idx = idx * 26 + ch.charCodeAt(0) - 64;
        idx--;
        const t = c.getAttribute("t"),
          v = c.getElementsByTagNameNS("*", "v")[0]?.textContent;
        values[idx] =
          t === "inlineStr"
            ? textNodes(c)
            : t === "s"
              ? shared[Number(v)]
              : (v ?? "");
      }
      return values;
    });
  const head = matrix.shift() || [],
    indexes = FIELDS.map((f) => head.indexOf(f));
  if (indexes.some((i) => i < 0))
    throw new Error("Raw Sets headers do not match the template.");
  return matrix
    .filter((r) => r.some((v) => v !== "" && v != null))
    .map((r) =>
      Object.fromEntries(
        FIELDS.map((f, i) => {
          let v = r[indexes[i]] ?? "";
          if (f === "date" && /^\d+(\.0+)?$/.test(v)) v = excelDate(v);
          return [f, v];
        }),
      ),
    );
}
