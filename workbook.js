"use strict";

const languageKeys = new Map([
  ["Chinese (Simplified, China)", "zh"], ["English US", "en"], ["Korean", "ko"], ["German", "de"],
]);
const rowFields = ["id", "module", ...columns.slice(2).map((label) => languageKeys.get(label) ?? label)];

function emptyLanguages() {
  return Object.fromEntries(rowFields.slice(2).map((field) => [field, ""]));
}
function makeTemplateRows(data) {
  const occurrences = new Map();
  return data.map((values) => {
    const row = Object.fromEntries(rowFields.map((field, index) => [field, values[index] ?? ""]));
    const signature = JSON.stringify([row.id, row.module]);
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    return { key: JSON.stringify([row.id, row.module, occurrence]), ...row };
  });
}
function columnName(index) {
  let letter = "";
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    letter = String.fromCharCode(65 + (number - 1) % 26) + letter;
  }
  return letter;
}
const spreadsheetNS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNS = "http://schemas.openxmlformats.org/package/2006/relationships";
const xmlStart = '<?xml version="1.0" encoding="UTF-8"?>';
const escapeXml = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/[&<>]/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;" })[char]);

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
  }
  return (crc ^ -1) >>> 0;
}

function makeZip(files) {
  const encoder = new TextEncoder();
  const chunks = [], directory = [];
  let offset = 0, directorySize = 0;
  function header(length, values) {
    const data = new Uint8Array(length);
    const view = new DataView(data.buffer);
    for (const [at, value, wide] of values) wide ? view.setUint32(at,value,true) : view.setUint16(at,value,true);
    return data;
  }
  for (const [name, content] of Object.entries(files)) {
    const path = encoder.encode(name), bytes = encoder.encode(content), crc = crc32(bytes);
    const local = header(30, [[0,0x04034b50,true],[4,20],[14,crc,true],[18,bytes.length,true],[22,bytes.length,true],[26,path.length]]);
    chunks.push(local,path,bytes);
    const central = header(46, [[0,0x02014b50,true],[4,20],[6,20],[16,crc,true],[20,bytes.length,true],[24,bytes.length,true],[28,path.length],[42,offset,true]]);
    directory.push(central,path);
    directorySize += central.length + path.length;
    offset += local.length + path.length + bytes.length;
  }
  const count = directory.length / 2;
  const end = header(22, [[0,0x06054b50,true],[8,count],[10,count],[12,directorySize,true],[16,offset,true]]);
  return new Blob([...chunks,...directory,end], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}

function createWorkbook(rows) {
  const data = [columns,...rows.map((row) => rowFields.map((field) => row[field]))];
  const sheet = data.map((row,i) => {
    const number = i + 1;
    return '<row r="' + number + '">' + row.map((value,j) => '<c r="' + columnName(j) + number
      + '" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(value) + '</t></is></c>').join("") + '</row>';
  }).join("");
  const link = (id, type, target) => '<Relationship Id="' + id + '" Type="' + relNS + "/" + type + '" Target="' + target + '"/>';
  return makeZip({
    "[Content_Types].xml": xmlStart + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": xmlStart + '<Relationships xmlns="' + packageNS + '">' + link("rId1","officeDocument","xl/workbook.xml") + '</Relationships>',
    "xl/workbook.xml": xmlStart + '<workbook xmlns="' + spreadsheetNS + '" xmlns:r="' + relNS + '"><sheets><sheet name="Master_DB" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": xmlStart + '<Relationships xmlns="' + packageNS + '">' + link("rId1","worksheet","worksheets/sheet1.xml") + '</Relationships>',
    "xl/worksheets/sheet1.xml": xmlStart + '<worksheet xmlns="' + spreadsheetNS + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="21" customWidth="1"/><col min="3" max="56" width="34" customWidth="1"/></cols><sheetData>' + sheet + '</sheetData></worksheet>',
  });
}

function downloadWorkbook(release, branch = "") {
  const blobUrl = URL.createObjectURL(createWorkbook(release.rows));
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = (branch ? branch.replace(/[^\p{L}\p{N}_.-]/gu,"-") + "-" : "") + release.version + ".xlsx";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl),1000);
}

async function readDemoWorkbook(file) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 15 * 1024 * 1024) throw new Error("请选择不超过 15 MB 的 .xlsx 文件。");
  const open = await openWorkbookZip(file);
  async function xml(path) {
    const source = await new Response(await open(path)).text();
    if (source.length > 32 * 1024 * 1024 || /<!DOCTYPE/i.test(source)) throw new Error("Excel 数据超过演示解析范围。");
    const doc = new DOMParser().parseFromString(source,"application/xml");
    if (doc.querySelector("parsererror")) throw new Error("读取 Excel 内容失败。");
    return doc;
  }
  const workbook = await xml("xl/workbook.xml");
  const links = [...(await xml("xl/_rels/workbook.xml.rels")).getElementsByTagNameNS("*","Relationship")];
  const sheet = [...workbook.getElementsByTagNameNS("*","sheet")].find((element) => element.getAttribute("name") === "Master_DB");
  if (!sheet) throw new Error("缺少 Master_DB 工作表，请使用标准模板。");
  const sheetLink = links.find((link) => link.getAttribute("Id") === sheet.getAttributeNS(relNS,"id"));
  function part(link) {
    const target = link?.getAttribute("Target");
    if (!target || link.getAttribute("TargetMode") === "External") throw new Error("工作表引用无效。");
    return new URL(target,"https://xlsx.invalid/xl/workbook.xml").pathname.slice(1);
  }
  const sharedLink = links.find((link) => link.getAttribute("Type")?.endsWith("/sharedStrings"));
  const fragments = (element) => [...element.getElementsByTagNameNS("*","t")].map((node) => node.textContent).join("");
  const shared = sharedLink ? [...(await xml(part(sharedLink))).getElementsByTagNameNS("*","si")].map(fragments) : [];
  const sheetRows = [...(await xml(part(sheetLink))).getElementsByTagNameNS("*","row")];
  const cells = (row) => new Map([...row.getElementsByTagNameNS("*","c")].map((cell) => {
    const kind = cell.getAttribute("t");
    const value = cell.getElementsByTagNameNS("*","v")[0]?.textContent ?? "";
    if (cell.getElementsByTagNameNS("*","f").length) throw new Error("演示导入只接受纯文本单元格。");
    return [cell.getAttribute("r").replace(/\d+$/,""), kind === "inlineStr" ? fragments(cell) : kind === "s" ? shared[Number(value)] ?? "" : value];
  }));
  if (!sheetRows.length || sheetRows.length > 10001) throw new Error("请使用含 1 至 10,000 条文言的标准表。");
  const headings = cells(sheetRows.shift());
  const expected = columns.map((_, index) => columnName(index));
  const mismatch = columns.findIndex((label, index) => headings.get(expected[index]) !== label);
  if (mismatch >= 0) {
    throw new Error("第 " + expected[mismatch] + " 列应为「" + columns[mismatch] + "」，请核对模板。");
  }
  if ([...headings].some(([column, label]) => label && !expected.includes(column))) {
    throw new Error("模板只包含 56 列，请移除多出的表头。");
  }
  const data = [];
  for (const row of sheetRows) {
    const values = cells(row);
    const ordered = expected.map((column) => values.get(column) ?? "");
    if (!ordered.some(Boolean)) continue;
    if (!ordered[0].trim()) throw new Error("第 " + row.getAttribute("r") + " 行缺少 ID。");
    data.push(ordered);
  }
  if (!data.length) throw new Error("Master_DB 工作表没有可导入记录。");
  return makeTemplateRows(data);
}

async function openWorkbookZip(file) {
  const tailStart = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && (tail.getUint32(end, true) !== 0x06054b50
    || end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--;
  if (end < 0) throw new Error("文件无法作为 .xlsx 打开。请检查文件格式或是否加密。");
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (count === 65535 || size === 0xffffffff || offset + size > tailStart + end
    || tail.getUint16(end + 4, true) || tail.getUint16(end + 6, true)) {
    throw new Error("此 Excel 的压缩包格式不受支持。");
  }

  const directory = new DataView(await file.slice(offset, offset + size).arrayBuffer());
  const decoder = new TextDecoder();
  const entries = new Map();
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    if (directory.getUint32(cursor, true) !== 0x02014b50) throw new Error("Excel 文件目录损坏。");
    const nameLength = directory.getUint16(cursor + 28, true);
    const extraLength = directory.getUint16(cursor + 30, true);
    const commentLength = directory.getUint16(cursor + 32, true);
    const name = decoder.decode(new Uint8Array(directory.buffer, cursor + 46, nameLength));
    entries.set(name, {
      compression: directory.getUint16(cursor + 10, true),
      size: directory.getUint32(cursor + 20, true),
      offset: directory.getUint32(cursor + 42, true),
      encrypted: directory.getUint16(cursor + 8, true) & 1,
    });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return async (path) => {
    const entry = entries.get(path);
    if (!entry || entry.encrypted) throw new Error("Excel 缺少所需内容或该内容已加密。");
    const header = new DataView(await file.slice(entry.offset, entry.offset + 30).arrayBuffer());
    if (header.getUint32(0, true) !== 0x04034b50) throw new Error("Excel 文件结构损坏。");
    const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    if (start + entry.size > offset) throw new Error("Excel 内容不完整。");
    const stream = file.slice(start, start + entry.size).stream();
    if (entry.compression === 0) return stream;
    if (entry.compression !== 8) throw new Error("此 Excel 的压缩格式不受支持。");
    try {
      return stream.pipeThrough(new DecompressionStream("deflate-raw"));
    } catch {
      throw new Error("此浏览器无法解压 Excel，请使用支持 Excel 导入的新版 Chrome 或 Edge。");
    }
  };
}

