// Coral editable exports: PowerPoint (.pptx) and LibreOffice Draw (.odg). Every box is a real shape
// with its own text, every arrow a line with a native arrowhead, numerals and labels are text boxes: all of it can be moved,
// retyped and restyled in PowerPoint, Keynote, Google Slides or LibreOffice. One slide / page per sheet, at the sheet's size.
// Runs in the browser and in Node (tests/office.test.js). No libraries: a small stored (uncompressed) ZIP writer is below.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.CoralOffice = factory(root.Coral);
})(typeof self !== "undefined" ? self : this, function (Coral) {
  "use strict";

  // ---------------------------------------------------------------- ZIP (store only)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const enc = (s) => new TextEncoder().encode(s);
  function zip(files) {   // files: [[name, string|Uint8Array]] in order
    const parts = [], cen = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, data] of files) {
      const nb = enc(name), db = typeof data === "string" ? enc(data) : data, c = crc32(db);
      const head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c), u32(db.length), u32(db.length), u16(nb.length), u16(0));
      parts.push(new Uint8Array(head), nb, db);
      cen.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c), u32(db.length), u32(db.length), u16(nb.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), nb);
      off += head.length + nb.length + db.length;
    }
    const cenLen = cen.reduce((n, b) => n + b.length, 0);
    const end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cenLen), u32(off), u16(0)));
    const all = parts.concat(cen, [end]), out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
    let p = 0; for (const b of all) { out.set(b, p); p += b.length; }
    return out;
  }

  // ---------------------------------------------------------------- shared
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const hex6 = (c) => { let h = String(c || "#000").replace("#", ""); if (h.length === 3) h = h.split("").map((x) => x + x).join(""); return /^[0-9a-f]{6}$/i.test(h) ? h.toUpperCase() : "000000"; };
  // the drawing as a list of items: shape (with text), line (an edge), path (lead lines), text (numerals, branch labels, caption)
  function items(pg) {
    const out = [];
    for (const o of pg.ops) {
      if (o.t === "path" && o.sh) out.push({ k: "shape", sh: o.sh, d: o.d, stroke: o.stroke, sw: o.sw, fill: o.fill });
      else if (o.t === "path" && o.full) out.push({ k: "line", d: o.full, head: o.head, stroke: o.stroke, sw: o.sw, dash: o.dash });
      else if (o.t === "path" && o.cls === "head") continue;   // the native arrowhead replaces it
      else if (o.t === "path") out.push({ k: "path", d: o.d, stroke: o.stroke, sw: o.sw, fill: o.fill });
      else if (o.t === "text" && !o.of) {
        const w = Math.max(8, String(o.s).length * o.size * 0.62 + 6), h = o.size * 1.3;
        const x = o.anchor === "end" ? o.x - w : o.anchor === "middle" ? o.x - w / 2 : o.x;
        out.push({ k: "text", s: o.s, size: o.size, color: o.color, align: o.anchor === "end" ? "r" : o.anchor === "middle" ? "ctr" : "l", x, y: o.y - o.size * 1.0, w, h });
      }
    }
    return out;
  }
  function bounds(d) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of d) for (let i = 1; i + 1 < c.length; i += 2) { x0 = Math.min(x0, c[i]); x1 = Math.max(x1, c[i]); y0 = Math.min(y0, c[i + 1]); y1 = Math.max(y1, c[i + 1]); }
    if (!isFinite(x0)) x0 = y0 = x1 = y1 = 0;
    return { x: x0, y: y0, w: Math.max(x1 - x0, 0.01), h: Math.max(y1 - y0, 0.01) };
  }

  // ---------------------------------------------------------------- PPTX
  const EMU = 12700, E = (v) => Math.round(v * EMU);
  const PRST = { rect: "rect", rounded: "roundRect", diamond: "diamond", oval: "ellipse", circle: "ellipse", stadium: "flowChartTerminator" };
  function pGeom(d, b) {   // a custom geometry from path commands, in EMU relative to b
    const P = (x, y) => '<a:pt x="' + E(x - b.x) + '" y="' + E(y - b.y) + '"/>';
    let s = "";
    for (const c of d) {
      if (c[0] === "M") s += "<a:moveTo>" + P(c[1], c[2]) + "</a:moveTo>";
      else if (c[0] === "L") s += "<a:lnTo>" + P(c[1], c[2]) + "</a:lnTo>";
      else if (c[0] === "Q") s += "<a:quadBezTo>" + P(c[1], c[2]) + P(c[3], c[4]) + "</a:quadBezTo>";
      else if (c[0] === "C") s += "<a:cubicBezTo>" + P(c[1], c[2]) + P(c[3], c[4]) + P(c[5], c[6]) + "</a:cubicBezTo>";
      else if (c[0] === "Z") s += "<a:close/>";
    }
    return '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="' + Math.max(1, E(b.w)) + '" h="' + Math.max(1, E(b.h)) + '">' + s + "</a:path></a:pathLst></a:custGeom>";
  }
  const pLn = (it, head) => '<a:ln w="' + E(it.sw || 1) + '"><a:solidFill><a:srgbClr val="' + hex6(it.stroke) + '"/></a:solidFill>' + (it.dash ? '<a:prstDash val="dash"/>' : "") + '<a:miter lim="800000"/>'
    + (head && head !== "none" ? '<a:tailEnd type="' + (head === "open" ? "arrow" : head === "barbed" ? "stealth" : "triangle") + '" w="med" len="med"/>' : "") + "</a:ln>";
  const pFill = (f) => (!f || f === "none" ? "<a:noFill/>" : '<a:solidFill><a:srgbClr val="' + hex6(f) + '"/></a:solidFill>');
  function pText(text, st, size, color, algn, ins, anchor, wrap) {
    return "<p:txBody><a:bodyPr wrap=\"" + (wrap ? "square" : "none") + '" lIns="' + E(ins) + '" tIns="' + E(ins ? 2 : 0) + '" rIns="' + E(ins) + '" bIns="' + E(ins ? 2 : 0) + '" anchor="' + anchor + '" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>'
      + '<a:p><a:pPr algn="' + algn + '"/>' + (text ? '<a:r><a:rPr lang="en-US" sz="' + Math.round(size * 100) + '" dirty="0"><a:solidFill><a:srgbClr val="' + hex6(color) + '"/></a:solidFill><a:latin typeface="' + esc(st.family) + '"/><a:cs typeface="' + esc(st.family) + '"/></a:rPr><a:t>' + esc(text) + "</a:t></a:r>" : "")
      + '<a:endParaRPr lang="en-US" sz="' + Math.round(size * 100) + '"/></a:p></p:txBody>';
  }
  function pSlide(pg, style) {
    const f = Coral.FONTS[style.font] || Coral.FONTS.sans, st = { family: f.family }, fs = style.fontSize, col = style.textColor;
    let id = 1, sp = "";
    const xfrm = (b) => '<a:xfrm><a:off x="' + E(b.x) + '" y="' + E(b.y) + '"/><a:ext cx="' + Math.max(1, E(b.w)) + '" cy="' + Math.max(1, E(b.h)) + '"/></a:xfrm>';
    const nv = (name, box) => "<p:nvSpPr><p:cNvPr id=\"" + (++id) + '" name="' + esc(name + " " + id) + '"/><p:cNvSpPr' + (box ? ' txBox="1"' : "") + "/><p:nvPr/></p:nvSpPr>";
    for (const it of items(pg)) {
      if (it.k === "shape") {
        const s = it.sh, b = { x: s.x, y: s.y, w: s.w, h: s.h }, pr = PRST[s.shape];
        const geom = pr ? '<a:prstGeom prst="' + pr + '"><a:avLst>' + (pr === "roundRect" ? '<a:gd name="adj" fmla="val ' + Math.round(Math.min(9, s.h / 3, s.w / 3) / Math.min(s.w, s.h) * 100000) + '"/>' : "") + "</a:avLst></a:prstGeom>" : pGeom(it.d, b);
        const algn = s.align === "left" ? "l" : s.align === "right" ? "r" : "ctr";
        sp += "<p:sp>" + nv("Step") + "<p:spPr>" + xfrm(b) + geom + pFill(it.fill) + pLn(it) + "</p:spPr>" + pText(s.inside ? s.text : "", st, fs, col, algn, s.pad, "ctr", true) + "</p:sp>";
        if (!s.inside && s.text) sp += "<p:sp>" + nv("Step text", true) + "<p:spPr>" + xfrm(s.area) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' + pText(s.text, st, fs, col, algn, s.pad, "ctr", true) + "</p:sp>";
      } else if (it.k === "line" || it.k === "path") {
        const b = bounds(it.d);
        sp += "<p:sp>" + nv(it.k === "line" ? "Arrow" : "Lead line") + "<p:spPr>" + xfrm(b) + pGeom(it.d, b) + pFill(it.fill) + pLn(it, it.head) + "</p:spPr></p:sp>";
      } else if (it.k === "text") {
        sp += "<p:sp>" + nv("Label", true) + "<p:spPr>" + xfrm(it) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' + pText(it.s, st, it.size, it.color, it.align, 0, "b", false) + "</p:sp>";
      }
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
      + '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
      + sp + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
  }
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const THEME = X + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Coral"><a:themeElements><a:clrScheme name="Coral"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="000000"/></a:dk2><a:lt2><a:srgbClr val="FFFFFF"/></a:lt2>'
    + ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map((a) => "<a:" + a + '><a:srgbClr val="000000"/></a:' + a + ">").join("") + '<a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="Coral"><a:majorFont><a:latin typeface="Liberation Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Liberation Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="Coral"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
    + '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
    + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
    + '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  const SPTREE0 = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  function toPPTX(pages, style) {
    const W = E(pages[0].w), H = E(pages[0].h), n = pages.length, f = [];
    f.push(["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
      + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
      + pages.map((p, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join("") + "</Types>"]);
    f.push(["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="ppt/presentation.xml"/></Relationships>']);
    f.push(["ppt/presentation.xml", X + "<p:presentation " + NS_P + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'
      + pages.map((p, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 3) + '"/>').join("") + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/><p:notesSz cx="' + H + '" cy="' + W + '"/></p:presentation>']);
    f.push(["ppt/_rels/presentation.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="' + REL + '/theme" Target="theme/theme1.xml"/>'
      + pages.map((p, i) => '<Relationship Id="rId' + (i + 3) + '" Type="' + REL + '/slide" Target="slides/slide' + (i + 1) + '.xml"/>').join("") + "</Relationships>"]);
    f.push(["ppt/slideMasters/slideMaster1.xml", X + "<p:sldMaster " + NS_P + ">" + SPTREE0 + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>']);
    f.push(["ppt/slideMasters/_rels/slideMaster1.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="' + REL + '/theme" Target="../theme/theme1.xml"/></Relationships>']);
    f.push(["ppt/slideLayouts/slideLayout1.xml", X + "<p:sldLayout " + NS_P + ' type="blank" preserve="1">' + SPTREE0 + "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"]);
    f.push(["ppt/slideLayouts/_rels/slideLayout1.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>']);
    f.push(["ppt/theme/theme1.xml", THEME]);
    pages.forEach((p, i) => {
      f.push(["ppt/slides/slide" + (i + 1) + ".xml", pSlide(p, style)]);
      f.push(["ppt/slides/_rels/slide" + (i + 1) + ".xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>']);
    });
    return zip(f);
  }

  // ---------------------------------------------------------------- ODG (LibreOffice Draw)
  const pt = (v) => (Math.round(v * 100) / 100) + "pt";
  const ODS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.3"';
  const ODTYPE = { rect: "rectangle", rounded: "round-rectangle", diamond: "diamond", oval: "ellipse", circle: "ellipse", stadium: "flowchart-terminator", parallelogram: "parallelogram", hexagon: "hexagon" };
  function oD(d, b) {   // svg:d in hundredths of a point relative to b
    const P = (x, y) => Math.round((x - b.x) * 100) + " " + Math.round((y - b.y) * 100);
    return d.map((c) => c[0] === "Z" ? "Z" : c[0] + " " + (c[0] === "M" || c[0] === "L" ? P(c[1], c[2]) : c[0] === "Q" ? P(c[1], c[2]) + " " + P(c[3], c[4]) : P(c[1], c[2]) + " " + P(c[3], c[4]) + " " + P(c[5], c[6]))).join(" ");
  }
  function toODG(pages, style) {
    const f = Coral.FONTS[style.font] || Coral.FONTS.sans, fam = f.family, W = pages[0].w, H = pages[0].h;
    const gstyles = {}, pstyles = {}; let gn = 0, pn = 0;
    const gs = (key, props) => gstyles[key] || (gstyles[key] = { name: "gr" + (++gn), props });
    const ps = (algn, size, color) => { const k = algn + size + color; return (pstyles[k] || (pstyles[k] = { name: "P" + (++pn), algn, size, color })).name; };
    const stroke = (it, head) => 'draw:stroke="' + (it.dash ? "dash" : "solid") + '"' + (it.dash ? ' draw:stroke-dash="Coral_dash"' : "") + ' svg:stroke-width="' + pt(it.sw || 1) + '" svg:stroke-color="#' + hex6(it.stroke) + '" draw:stroke-linejoin="miter"'
      + (head && head !== "none" ? ' draw:marker-end="Coral_' + (head === "open" ? "open" : "arrow") + '" draw:marker-end-width="' + pt(Math.max(6, style.headSize * 0.75)) + '"' : "");
    const fillP = (fl) => (!fl || fl === "none" ? 'draw:fill="none"' : 'draw:fill="solid" draw:fill-color="#' + hex6(fl) + '"');
    const para = (text, name) => '<text:p text:style-name="' + name + '">' + (text ? '<text:span>' + esc(text) + "</text:span>" : "") + "</text:p>";
    const body = pages.map((pg, pi) => {
      let s = "";
      for (const it of items(pg)) {
        if (it.k === "shape") {
          const sh = it.sh, algn = sh.align === "left" ? "start" : sh.align === "right" ? "end" : "center", pad = pt(sh.pad);
          const g = gs("s" + it.sw + it.stroke + it.fill + sh.pad, stroke(it) + " " + fillP(it.fill) + ' draw:textarea-vertical-align="middle" draw:textarea-horizontal-align="center" draw:auto-grow-height="false" fo:padding-left="' + pad + '" fo:padding-right="' + pad + '" fo:padding-top="2pt" fo:padding-bottom="2pt" fo:wrap-option="wrap"');
          const b = { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
          s += '<draw:custom-shape draw:style-name="' + g.name + '" svg:x="' + pt(b.x) + '" svg:y="' + pt(b.y) + '" svg:width="' + pt(b.w) + '" svg:height="' + pt(b.h) + '">' + (sh.inside && sh.text ? para(sh.text, ps(algn, style.fontSize, style.textColor)) : "")
            + (ODTYPE[sh.shape] === "parallelogram" || ODTYPE[sh.shape] === "hexagon"
              ? '<draw:enhanced-geometry svg:viewBox="0 0 ' + Math.round(b.w * 100) + " " + Math.round(b.h * 100) + '" draw:enhanced-path="' + oD(it.d, b).replace(/ Z/g, " Z N") + '"/>'
              : '<draw:enhanced-geometry draw:type="' + ODTYPE[sh.shape] + '"' + (sh.shape === "rounded" ? ' draw:modifiers="' + Math.round(Math.min(9, b.h / 3, b.w / 3) / Math.min(b.w, b.h) * 10800) + '"/>' : "/>"))
            + "</draw:custom-shape>";
          if (!sh.inside && sh.text) {
            const g2 = gs("tx" + sh.pad, 'draw:stroke="none" draw:fill="none" draw:textarea-vertical-align="middle" fo:padding-left="' + pad + '" fo:padding-right="' + pad + '" fo:padding-top="0pt" fo:padding-bottom="0pt" draw:auto-grow-height="false"');
            s += '<draw:frame draw:style-name="' + g2.name + '" svg:x="' + pt(sh.area.x) + '" svg:y="' + pt(sh.area.y) + '" svg:width="' + pt(sh.area.w) + '" svg:height="' + pt(sh.area.h) + '"><draw:text-box>' + para(sh.text, ps(algn, style.fontSize, style.textColor)) + "</draw:text-box></draw:frame>";
          }
        } else if (it.k === "line" || it.k === "path") {
          const b = bounds(it.d), g = gs("l" + it.sw + it.stroke + (it.dash ? "d" : "") + (it.head || "") + (it.fill || ""), stroke(it, it.head) + " " + fillP(it.fill));
          s += '<draw:path draw:style-name="' + g.name + '" svg:x="' + pt(b.x) + '" svg:y="' + pt(b.y) + '" svg:width="' + pt(b.w) + '" svg:height="' + pt(b.h) + '" svg:viewBox="0 0 ' + Math.max(1, Math.round(b.w * 100)) + " " + Math.max(1, Math.round(b.h * 100)) + '" svg:d="' + oD(it.d, b) + '"/>';
        } else if (it.k === "text") {
          const g = gs("t", 'draw:stroke="none" draw:fill="none" draw:textarea-vertical-align="bottom" fo:padding-left="0pt" fo:padding-right="0pt" fo:padding-top="0pt" fo:padding-bottom="0pt" draw:auto-grow-width="true" draw:auto-grow-height="true" fo:wrap-option="no-wrap"');
          s += '<draw:frame draw:style-name="' + g.name + '" svg:x="' + pt(it.x) + '" svg:y="' + pt(it.y) + '" svg:width="' + pt(it.w) + '" svg:height="' + pt(it.h) + '"><draw:text-box>' + para(it.s, ps(it.align === "r" ? "end" : it.align === "ctr" ? "center" : "start", it.size, it.color)) + "</draw:text-box></draw:frame>";
        }
      }
      return '<draw:page draw:name="Sheet ' + (pi + 1) + '" draw:master-page-name="Coral">' + s + "</draw:page>";
    }).join("");
    const auto = Object.values(gstyles).map((g) => '<style:style style:name="' + g.name + '" style:family="graphic"><style:graphic-properties ' + g.props + "/></style:style>").join("")
      + Object.values(pstyles).map((p) => '<style:style style:name="' + p.name + '" style:family="paragraph"><style:paragraph-properties fo:text-align="' + p.algn + '"/><style:text-properties style:font-name="' + esc(fam) + '" fo:font-family="\'' + esc(fam) + '\'" fo:font-size="' + pt(p.size) + '" fo:color="#' + hex6(p.color) + '"/></style:style>').join("");
    const content = X + "<office:document-content " + ODS + '><office:font-face-decls><style:font-face style:name="' + esc(fam) + '" svg:font-family="\'' + esc(fam) + '\'"/></office:font-face-decls><office:automatic-styles>' + auto + "</office:automatic-styles><office:body><office:drawing>" + body + "</office:drawing></office:body></office:document-content>";
    const styles = X + "<office:document-styles " + ODS + '><office:font-face-decls><style:font-face style:name="' + esc(fam) + '" svg:font-family="\'' + esc(fam) + '\'"/></office:font-face-decls><office:styles>'
      + '<draw:marker draw:name="Coral_arrow" svg:viewBox="0 0 20 30" svg:d="M10 0l-10 30h20z"/><draw:marker draw:name="Coral_open" svg:viewBox="0 0 20 30" svg:d="M10 0l-10 30h3l7-24 7 24h3z"/>'
      + '<draw:stroke-dash draw:name="Coral_dash" draw:style="rect" draw:dots1="1" draw:dots1-length="300%" draw:distance="200%"/></office:styles>'
      + '<office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:margin-top="0pt" fo:margin-bottom="0pt" fo:margin-left="0pt" fo:margin-right="0pt" fo:page-width="' + pt(W) + '" fo:page-height="' + pt(H) + '" style:print-orientation="' + (W > H ? "landscape" : "portrait") + '"/></style:page-layout>'
      + '<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties draw:background-size="border" draw:fill="none"/></style:style></office:automatic-styles>'
      + '<office:master-styles><style:master-page style:name="Coral" style:page-layout-name="PM1" draw:style-name="dp1"/></office:master-styles></office:document-styles>';
    const manifest = X + '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.graphics"/>'
      + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>';
    return zip([["mimetype", "application/vnd.oasis.opendocument.graphics"], ["META-INF/manifest.xml", manifest], ["content.xml", content], ["styles.xml", styles]]);
  }

  return { toPPTX, toODG, zip, crc32 };
});
