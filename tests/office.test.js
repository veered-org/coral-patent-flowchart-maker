// node tests/office.test.js [outdir]: builds a PPTX and an ODG of a sample chart; with outdir, writes them there
const C = require("../engine.js"), O = require("../office.js"), fs = require("fs"), assert = require("assert");
const measure = (t, font, size) => t.length * size * 0.5;
const fig = { label: "1", style: C.usptoStyle(), rows: C.parseOutline("Start\nReceive a sign-in request\n    wherein the request is signed\nCredentials valid?\n    Yes:\n        Open a session\n    No:\n        Show an error & retry\n        -> Receive a sign-in request\nEnd") };
C.autoNumber(fig);
const L = C.layout(fig, measure);
const pptx = O.toPPTX(L.pages, L.style), odg = O.toODG(L.pages, L.style);
const str = (b) => Buffer.from(b).toString("latin1");
assert.strictEqual(str(pptx.slice(0, 2)), "PK"); assert.ok(str(pptx).includes("ppt/slides/slide1.xml"));
assert.ok(str(pptx).includes("Receive a sign-in request") && str(pptx).includes("Show an error &amp; retry") && str(pptx).includes(">110<"), "texts and numerals");
assert.ok(str(pptx).includes('prst="diamond"') && str(pptx).includes('<a:tailEnd type="triangle"'), "native shapes and arrowheads");
assert.strictEqual(str(odg.slice(30, 38)), "mimetype"); assert.ok(str(odg).includes("application/vnd.oasis.opendocument.graphics"));
assert.ok(str(odg).includes('draw:type="diamond"') && str(odg).includes("Credentials valid?") && str(odg).includes('draw:marker-end="Coral_arrow"'));
assert.strictEqual(O.crc32(new TextEncoder().encode("123456789")), 0xCBF43926);
if (process.argv[2]) { fs.writeFileSync(process.argv[2] + "/sample.pptx", pptx); fs.writeFileSync(process.argv[2] + "/sample.odg", odg); }
console.log("office ok");
