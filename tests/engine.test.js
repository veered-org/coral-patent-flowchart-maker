// node tests/engine.test.js
const C = require("../engine.js");
const measure = (t, font, size) => t.length * size * (font === "mono" ? 0.6 : 0.5);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const OUT = "Start\n102: Receive a sign-in request\n104: Is the password correct?\n    Yes:\n        106: Create a session token\n    No:\n        108: Count the failed attempt\n        110: More than three failed attempts?\n            Yes:\n                112: Lock the account\n                End\n            No: -> 102\n114: Send the response\nEnd";
const rows = C.parseOutline(OUT);
ok(rows.length === 14 && rows[1].num === "102" && rows[1].text === "Receive a sign-in request", "outline parsed");
ok(C.toOutline(rows) === OUT, "outline round-trips");
ok(C.rowKind(rows, 2) === "decision" && C.rowKind(rows, 3) === "label" && C.rowKind(rows, 11) === "label", "decisions and branch labels recognised");

const L = C.layout({ label: "3", rows, style: C.usptoStyle() }, measure);
ok(L.pages.length === 1 && !L.issues.some((i) => i.sev === "violation"), "sample is one clean sheet");
const texts = L.pages[0].ops.filter((o) => o.t === "text").map((o) => o.s);
ok(texts.includes("FIG. 3") && texts.includes("102") && texts.includes("Yes") && texts.includes("No"), "caption, numerals and branch labels drawn");
ok(!texts.some((s) => /sheet/i.test(s)), "no sheet numbering");
ok(L.pages[0].ops.every((o) => (o.t === "text" ? o.color === "#000000" && o.size >= C.minFontSize("sans") : (o.stroke === "#000000" || o.stroke === "none") && /^(none|#000000|#ffffff)$/.test(o.fill))), "black and white, lettering at least 0.32 cm");
const bb = L.pages[0].bbox, u = L.pages[0].use;
ok(bb.x0 >= u.x - 0.5 && bb.x1 <= u.x + u.w + 0.5 && bb.y0 >= u.y - 0.5 && bb.y1 <= u.y + u.h + 0.5, "drawing stays inside the margins");

ok(C.minFontSize("sans") === 13.5 && C.minFontSize("serif") === 14 && C.minFontSize("lexend") === 13, "minimum sizes follow each typeface's capital height");
const small = C.layout({ label: "3", rows, style: Object.assign(C.usptoStyle(), { fontSize: 8, margins: { top: 1, left: 2.5, right: 1.5, bottom: 1 }, stroke: "#ff0000" }) }, measure);
ok(small.style.fontSize === 13.5 && small.style.stroke === "#000000", "compliance mode clamps size and color");
ok(["top margin", "0.32 cm", "black and white"].every((k) => small.issues.some((i) => i.sev === "violation" && i.msg.includes(k))), "checker flags margin, lettering and color");
const off = C.layout({ label: "", rows, style: Object.assign(C.webStyle(), { fontSize: 8 }) }, measure);
ok(off.style.fontSize === 8 && !off.issues.some((i) => i.sev === "violation"), "override: no limits, no violations");

const dup = C.parseOutline("102: One\n102: Two\n-> 999");
const D = C.layout({ label: "1", rows: dup, style: C.usptoStyle() }, measure);
ok(D.issues.some((i) => /Numeral 102 is used/.test(i.msg)) && D.issues.some((i) => /was not found/.test(i.msg)), "duplicate numeral and missing loop target flagged");
ok(dup.every((r, i) => r.num === ["102", "102", ""][i]), "numerals are never assigned or changed");

const long = C.parseOutline(Array.from({ length: 18 }, (_, i) => (100 + 2 * i) + ": Step " + (i + 1)).join("\n"));
const P = C.layout({ label: "5", rows: long, style: Object.assign(C.usptoStyle(), { wrap: "off" }) }, measure);
const W = C.layout({ label: "5", rows: long, style: C.usptoStyle() }, measure);
const arrows = W.pages[0] ? W.pages[0].ops.filter((o) => o.cls === "edge").length : 0;
ok(W.pages.length === 1 && !W.issues.some((i) => i.sev === "violation") && !W.issues.some((i) => /crossing/.test(i.msg)) && arrows >= 17, "a long chart wraps into columns on one sheet, joined by an arrow");
const letters = (pg) => pg.ops.filter((o) => o.t === "text" && /^[A-Z]$/.test(o.s)).map((o) => o.s);
ok(P.pages.length >= 2 && letters(P.pages[0]).includes("A") && letters(P.pages[1]).includes("A"), "long chart continues on the next sheet through connector A");
ok(P.pages[0].label === "5A" && P.pages[1].label === "5B", "partial views labelled 5A, 5B");
const man = C.layout({ label: "6", rows: C.parseOutline("10: One\n(K)\n20: Two"), style: C.usptoStyle() }, measure);
ok(man.pages.length === 2 && letters(man.pages[0]).includes("K") && letters(man.pages[1]).includes("K"), "a typed (K) connector breaks the sheet");

const multi = C.layout({ label: "7", rows: C.parseOutline("10: Which?\n    A:\n        12: One\n    B:\n        14: Two\n    C:\n        16: Three\n    D: -> 10\n18: Done"), style: Object.assign(C.usptoStyle(), { boxWidth: 3.5 }) }, measure);
const mt = multi.pages[0].ops.filter((o) => o.t === "text").map((o) => o.s);
ok(["A", "B", "C", "D"].every((l) => mt.includes(l)) && !multi.issues.some((i) => /crossing/.test(i.msg)), "four-way decision with a loop, no crossings");

for (const line of ["straight", "elbow", "curved"]) for (const head of Object.keys(C.HEADS)) {
  const X = C.layout({ label: "8", rows, style: Object.assign(C.usptoStyle(), { line, head, dash: "dashed" }) }, measure);
  if (!X.pages[0].ops.length || /NaN/.test(C.toSVG(X.pages[0], X.style))) { ok(false, "render " + line + "/" + head); }
}
ok(true, "every line type and arrowhead renders");

const claim = C.parseClaim("1. A method of brewing, comprising the steps of: (a) heating water to a set temperature; (b) steeping leaves in the water, wherein the leaves are held in a basket; and (c) pouring the water into a cup.");
ok(claim.length === 4 && claim[0].text === "Heating water to a set temperature" && claim[2].level === 1 && /^wherein the leaves/.test(claim[2].text) && claim.every((r) => !r.num), "claim split into steps, wherein nested, numerals left blank");
const text = C.describe({ label: "3", rows, style: C.usptoStyle() });
ok(/^FIG\. 3 is a flowchart/.test(text) && /At step 102, the method receives a sign-in request\./.test(text) && /If not, the method returns to step 102\./.test(text), "description text uses the chosen numerals");

const SET = "1. A method for signing in a user, the method comprising:\nreceiving a sign-in request from a client\ndevice;\ndetermining whether the password is correct;\nin response to determining that the password is correct, creating a session token; and\nin response to determining that the password is not correct, counting a failed attempt.\n2. The method of claim 1, wherein the session token expires after one hour.\n3. The method of claim 1, further comprising: transmitting the session token.\n4. A system comprising a processor.\n5. A method of resetting a password, comprising: receiving a reset request; and sending a link.\n6. The method of claim 5, wherein the link expires.";
const figs = C.textToFigures(SET);
ok(figs.kind === "claims" && figs.figures.length === 2 && figs.figures[0].claim === 1 && figs.figures[1].claim === 5 && figs.figures[0].folded === 2, "claim set: one figure per independent method claim, dependents counted");
const o1 = C.toOutline(figs.figures[0].rows);
ok(o1 === "Receive sign-in request from client device\nIs the password correct?\n    Yes:\n        Create session token\n            wherein the session token expires after one hour\n    No:\n        Count failed attempt\nTransmit session token", "claim 1 with its dependents:\n" + o1);
ok(C.toOutline(figs.figures[1].rows) === "Receive reset request\nSend link\n    wherein the link expires", "claim 5 with claim 6 folded in");
ok(figs.figures.every((f) => f.rows.every((r) => !r.num)), "claim sets get no numerals");
const desc = C.textToFigures("The customer adds an item and then goes to checkout. If the customer has an account, they sign in; otherwise, they enter an address. If the charge fails, go back to checkout. Finally, the receipt is emailed.");
ok(desc.kind === "description" && C.toOutline(desc.figures[0].rows) === "Start\nAdd an item\nGoes to checkout\nDoes the customer have an account?\n    Yes:\n        Sign in\n    No:\n        Enter an address\nDoes the charge fail?\n    Yes:\n        -> Goes to checkout\nThe receipt is emailed\nEnd", "description becomes steps, decisions and a loop");
const dl = C.layout({ label: "2", rows: desc.figures[0].rows, style: C.usptoStyle() }, measure);
ok(!dl.issues.some((i) => /was not found/.test(i.msg)), "the loop from a description finds its step");
ok(C.textToFigures("1. Fill the kettle\n2. Boil the water\n3. Pour").figures[0].rows.length === 5, "a numbered list is a description, one step per line");

// repeat steps -> loop; long claim steps -> short labels; fit on one sheet
const RADAR = "1. A method for calculating a change in percent voids in a medium, the method comprising:\n(a) using a radar system having a transmitting antenna and a receiving antenna, transmitting and receiving at least one electromagnetic wave to obtain a reference radar measurement for a reference location of a medium, the at least one electromagnetic wave being transmitted at a predetermined incidence angle;\n(b) using the predetermined incidence angle, an effective dielectric of the medium, and the reference radar measurement, calculating a transmission angle of the electromagnetic wave through the medium at the reference location and calculating a reference reflection coefficient of an electromagnetic wave reflection at the reference location;\n(c) using the radar system transmitting and receiving another electromagnetic wave to obtain a second radar measurement at a second location in the medium, the another electromagnetic wave being transmitted at the predetermined incidence angle;\n(d) calculating a percent change of reflection coefficients between the reference reflection coefficient and the second reflection coefficient;\n(e) graphically generating a % void-percent reflection coefficient (PV-PRC) plot and extracting from the plot a reflection conversion factor correlating changes in reflection coefficient to changes in percent voids in the medium;\n(f) repeating steps (c) to (e) for multiple sample locations in an area of the medium, each sample location comprising a said second location; and\n(g) generating a spatial distribution map of the area of the medium.";
const rr = C.textToFigures(RADAR).figures[0].rows, ro = C.toOutline(rr);
ok(/\nMore sample locations\?\n    Yes: -> Obtain second radar measurement at second location\n    No:\nGenerate spatial/.test(ro), "repeating steps (c) to (e) becomes a loop back to step (c):\n" + ro);
ok(rr.filter((r) => !r.level).every((r) => r.text.split(/\s+/).length <= 10) && /^Obtain reference radar measurement for reference location$/m.test(ro) && /^Calculate transmission angle and reference reflection coefficient$/m.test(ro) && /^Calculate percent change of reflection coefficients$/m.test(ro) && /^Generate PV-PRC plot and extract reflection conversion factor$/m.test(ro), "long claim steps become short commands, acronym used:\n" + ro);
ok(C.textToFigures(RADAR, { short: false }).figures[0].rows[0].text.length > 200, "full claim wording on request");
ok(/More cups\?/.test(C.toOutline(C.textToFigures("1. A method comprising: (a) heating water; (b) pouring it into a cup; and (c) repeating steps (a) and (b) for each additional cup.").figures[0].rows)), "each additional cup -> More cups?");
ok(/No: -> Mix batter/.test(C.toOutline(C.textToFigures("1. A method comprising: (a) mixing the batter; (b) testing the batter; and (c) repeating steps (a) and (b) until the batter is smooth.").figures[0].rows)), "until -> No branch loops");
const tall = { label: "9", rows: C.parseOutline(Array.from({ length: 11 }, (_, i) => (100 + 2 * i) + ": Calculate a transmission angle and a second reflection coefficient " + i).join("\n")), style: Object.assign(C.usptoStyle(), { wrap: "off" }) };
const before = C.layout(tall, measure).pages.length, fitted = C.fitOneSheet(tall, measure);
ok(before > 1 && fitted && C.layout(Object.assign({}, tall, { style: fitted }), measure).pages.length === 1, "fit on one sheet: " + before + " sheets -> 1");

// automatic numerals: FIG. N -> N10, N20 ...; sub-steps N12 ...; branch steps are main steps; no numeral on Start/End
{
  const fig = { label: "2", style: C.usptoStyle(), rows: C.parseOutline("Start\nReceive a request\n    wherein the request is signed\n    wherein it has a date\nValid?\n    Yes:\n        Send a reply\n    No:\n        -> Receive a request\nEnd") };
  const assert = require("assert");
  assert.strictEqual(C.autoNumber(fig), true);
  assert.deepStrictEqual(fig.rows.map((r) => r.num), ["", "210", "212", "214", "220", "", "230", "", "", ""]);
  assert.strictEqual(C.autoNumber(fig), false);
  fig.rows.splice(1, 0, { level: 0, text: "Open the door", num: "", shape: "" });
  C.autoNumber(fig);
  assert.deepStrictEqual(fig.rows.filter((r) => r.num).map((r) => r.num), ["210", "220", "222", "224", "230", "240"]);
  const big = { label: "1", style: C.usptoStyle(), rows: C.parseOutline(Array.from({ length: 12 }, (_, i) => "Step " + i).join("\n")) };
  C.autoNumber(big); assert.strictEqual(big.rows[11].num, "160"); assert.strictEqual(big.rows[0].num, "105");
  const off = { label: "1", style: Object.assign(C.usptoStyle(), { autoNum: false }), rows: C.parseOutline("Do it") };
  assert.strictEqual(C.autoNumber(off), false); assert.strictEqual(off.rows[0].num, "");
  const nolabel = { label: "", style: C.usptoStyle(), rows: C.parseOutline("Do it") };
  assert.strictEqual(C.autoNumber(nolabel), false);
  // loops follow the step they point at, however it is renumbered
  const loop = { label: "1", style: C.usptoStyle(), rows: C.parseOutline("102: Receive a request\n104: Valid?\n    Yes:\n        106: Send a reply\n        108: Late?\n            Yes: -> step 104\n            No: Go on\n    No:\n        -> 102\nEnd") };
  const bad = (f) => C.layout(f, measure).issues.filter((i) => /Loop target/.test(i.msg)).length;
  C.autoNumber(loop);
  const gos = (f) => f.rows.map((r) => r.text).filter((t) => t.includes("->"));
  assert.deepStrictEqual(gos(loop), ["Yes: -> step 120", "-> 110"]); assert.strictEqual(bad(loop), 0);
  loop.rows.unshift({ level: 0, text: "Open the door", num: "", shape: "" });
  assert.strictEqual(C.autoNumber(loop), true);
  assert.deepStrictEqual(gos(loop), ["Yes: -> step 130", "-> 120"]); assert.strictEqual(bad(loop), 0);
  loop.label = "3"; C.autoNumber(loop); assert.deepStrictEqual(gos(loop), ["Yes: -> step 330", "-> 320"]);
  assert.strictEqual(C.autoNumber(loop), false);
  const words = { label: "1", style: C.usptoStyle(), rows: C.parseOutline("Receive a request\nValid?\n    Yes: Go on\n    No:\n        -> Receive a request") };
  C.autoNumber(words); assert.deepStrictEqual(gos(words), ["-> Receive a request"]);
  console.log("autoNumber ok");
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
