/* =========================================================================
   Browser test of the module editor (editor.html): create a module, the
   checks before publishing, the draft, the preview in the real app
   (optional vs. mandatory keys, hiding, deleting), and publishing to a
   simulated GitHub (no request leaves this computer).

   Run: npm test   (or: node tests/editor.js)
   ========================================================================= */
const puppeteer = require("puppeteer-core");
const serve = require("./serve");
const MF = require("../js/modfile.js");
const fs = require("fs");
const path = require("path");

let BASE_URL = process.env.BASE_URL;
const CHROME_PATH = process.env.CHROME_PATH || {
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  linux: "/usr/bin/google-chrome"
}[process.platform];

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? "  ✓ " : "  ✗ ") + name + (ok || detail == null ? "" : "  → " + detail));
  if (!ok) failures++;
}

// simulated GitHub API: the published file, its version and the requests it got
const published = fs.readFileSync(path.join(__dirname, "..", "content", "modules.js"), "utf8");
const gh = { sha: "sha-1", text: published, puts: [], conflict: false };
function ghRespond(req) {
  const url = new URL(req.url()), json = (status, body) => req.respond({
    status, contentType: "application/json", body: JSON.stringify(body),
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, PUT, OPTIONS" }
  });
  if (req.method() === "OPTIONS") return json(204, {});
  if (/\/commits$/.test(url.pathname)) return json(200, [
    { sha: "c2", commit: { message: "Module editor: change “Phishing and account takeover”", author: { name: "Lara", date: "2026-12-02T10:00:00Z" } } },
    { sha: "c1", commit: { message: "Initial modules", author: { name: "Lara", date: "2026-11-20T09:00:00Z" } } }
  ]);
  if (/\/contents\//.test(url.pathname)) {
    if (req.method() === "GET") {
      const ref = url.searchParams.get("ref");
      const text = ref === "c1" ? gh.text.replace("Phishing and account takeover", "Phishing (old version)") : gh.text;
      return json(200, { sha: gh.sha, encoding: "base64", content: Buffer.from(text, "utf8").toString("base64") });
    }
    if (req.method() === "PUT") {
      const body = JSON.parse(req.postData());
      gh.puts.push(body);
      if (gh.conflict) return json(409, { message: "content/modules.js does not match " + body.sha });
      if (body.sha !== gh.sha) return json(409, { message: "sha mismatch" });
      gh.text = Buffer.from(body.content, "base64").toString("utf8");
      gh.sha = "sha-" + (gh.puts.length + 1);
      return json(200, { content: { sha: gh.sha }, commit: { sha: "c" + gh.puts.length, html_url: "https://github.com/example/commit/1" } });
    }
  }
  return json(404, { message: "Not Found" });
}

(async () => {
  const server = BASE_URL ? null : await serve();
  if (server) BASE_URL = server.url;
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const ctx = await browser.createBrowserContext();
  const errors = [], dialogs = [];
  async function newPage() {
    const p = await ctx.newPage();
    await p.setViewport({ width: 1360, height: 900 });
    p.on("pageerror", e => errors.push(e.message));
    p.on("dialog", d => { dialogs.push(d.message()); d.accept(); });
    await p.setRequestInterception(true);
    p.on("request", req => {
      if (req.url().startsWith("https://api.github.com/")) return ghRespond(req);
      if (!req.url().startsWith(BASE_URL)) return req.respond({ status: 204, body: "" });   // fonts etc.: stay offline
      req.continue();
    });
    return p;
  }
  const ed = await newPage();
  const set = (sel, value) => ed.$eval(sel, (el, v) => {
    if (el.type === "checkbox" || el.type === "radio") el.checked = v; else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  const f = p => `#edForm [data-path="${p}"]`;
  const listCount = () => ed.$$eval("#edList .ed-mods li", l => l.length);
  const issues = () => ed.$eval("#edIssues", e => e.className);

  console.log("Editor");
  await ed.goto(BASE_URL + "/editor.html", { waitUntil: "networkidle0" });
  check("lists the 5 published modules", (await listCount()) === 5, await listCount());
  check("shows “Everything published”", (await ed.$eval("#edChanges", e => e.textContent)).includes("Everything published"));
  check("the published modules have no problems", !(await ed.$("#edList .ed-err")));

  console.log("New module");
  await ed.click("#edNew"); await sleep(100);
  check("a 6th module is added and selected", (await listCount()) === 6 && (await ed.$eval("#edList li.sel small", e => e.textContent)) === "Module 6");
  check("a new module is optional by default", (await ed.$eval("#edList li.sel .ed-mod-tags", e => e.textContent)).includes("Optional"));
  check("empty fields are listed as problems", (await issues()).includes("bad"));
  await ed.click("#edPublish"); await sleep(100);
  check("publishing is blocked while there are problems", !!(await ed.$("#edBanner .ed-banner.bad")));

  const fields = {
    "title": "Deepfakes in video interviews", "why": "Video interviews are standard – a fake face can pass a quick call.",
    "loot": "A job with access to client data", "key.name": "Interview room key", "badge.name": "Deepfake Detector",
    "mission.intro": "Put yourself in the attacker's shoes: which detail makes a fake candidate most convincing?",
    "mission.target": "A recruiter's video interview", "reveal.answer": "A live check: ask for a quick head turn and verify the ID in person."
  };
  for (const k in fields) await set(f(k), fields[k]);
  for (let i = 0; i < 3; i++) {
    await set(f(`mission.steps.${i}.q`), `Question ${i + 1}?`);
    for (let j = 0; j < 3; j++) {
      await set(f(`mission.steps.${i}.options.${j}.t`), `Option ${i + 1}.${j + 1}`);
      await set(f(`mission.steps.${i}.options.${j}.why`), `Because ${i + 1}.${j + 1} – and how to spot it.`);
    }
    await set(f(`reveal.stops.${i}`), `Stop ${i + 1}`);
  }
  check("once filled in, no problems are left", !(await issues()).includes("bad") && !(await ed.$("#edList li.sel .ed-err")), await ed.$eval("#edIssues", e => e.textContent));
  check("the missing video is only a hint", (await ed.$eval("#edIssues", e => e.textContent)).includes("No video yet"));

  await set(f("title"), "Deepfakes <b>now</b>");
  check("HTML in a text is a problem", (await ed.$eval("#edIssues", e => e.textContent)).includes("Plain text only"));
  await set(f("title"), fields.title);

  await set(f("mission.steps.0.options.1.risk"), "3"); await sleep(50);
  const risks = await ed.$$eval('#edForm [data-path^="mission.steps.0.options."][data-path$=".risk"]', l => l.map(e => e.value));
  check("only one option per step can be Strongest", risks.join() === "2,3,1", risks.join());

  await set(f("video.url"), "https://www.youtube.com/watch?v=abcdef12345");
  check("a normal YouTube link becomes the embed link", (await ed.$eval(f("video.url"), e => e.value)) === "https://www.youtube.com/embed/abcdef12345");

  console.log("Draft");
  await sleep(400);
  await ed.reload({ waitUntil: "networkidle0" });
  check("unpublished changes survive a reload", (await listCount()) === 6 && (await ed.$eval("#edBanner", e => e.textContent)).includes("unpublished changes"));
  check("the header counts the unpublished change", (await ed.$eval("#edChanges", e => e.textContent)).includes("1 unpublished change"));

  console.log("Preview in the real app");
  await ed.click("#edList [data-sel='5']"); await sleep(100);
  await ed.click("#edPreview");
  const target = await browser.waitForTarget(t => t.url().includes("index.html?preview=m6"));
  const pv = await target.page();
  pv.on("pageerror", e => errors.push(e.message));
  await pv.waitForSelector(".preview-bar"); await sleep(500);
  check("the preview opens the new module", (await pv.$eval("#module-detail h2", e => e.textContent)).includes("Deepfakes in video interviews"));
  await pv.click("#toMission"); await sleep(200);
  for (let i = 0; i < 3; i++) {
    await pv.click("#termbody .opt"); await sleep(400);
    await pv.click("#termbody .btn.accent"); await sleep(300);
  }
  const st = await pv.evaluate(() => ({ key: !!App.state.keys.m6, total: App.keysTotal(), mods: App.MODULES.length, real: localStorage.getItem("imoah") }));
  check("playing it through gives its key", st.key);
  check("an optional key is not needed for the gate (5 of 6)", st.total === 5 && st.mods === 6, JSON.stringify(st));
  check("the preview never touches a real run", st.real === null);
  await pv.evaluate(() => { App.state.keys = { m1: true, m2: true, m3: true, m4: true, m5: true }; });
  check("the 5 mandatory keys open the gate without the bonus key", await pv.evaluate(() => App.gateOpen()));
  await pv.evaluate(() => App.go("modules")); await sleep(200);
  check("the keyring marks the bonus key", !!(await pv.$(".keyslot.bonus")) && (await pv.$eval("#modules h2", e => e.textContent)) === "Six weaknesses in recruiting");

  await ed.bringToFront();
  await set('#edForm input[name="mand"][value="true"]', true); await sleep(400);
  await pv.goto(BASE_URL + "/index.html?preview", { waitUntil: "networkidle0" });
  check("made mandatory, its key is needed (6 of 6)", (await pv.evaluate(() => App.keysTotal())) === 6);

  await ed.bringToFront();
  await set(f("available"), false); await sleep(400);
  await pv.goto(BASE_URL + "/index.html?preview", { waitUntil: "networkidle0" });
  check("hidden, participants don't see it", (await pv.evaluate(() => App.MODULES.length + "/" + App.keysTotal())) === "5/5");
  await ed.bringToFront();
  await set(f("available"), true);
  await set('#edForm input[name="mand"][value="false"]', true);

  console.log("Delete");
  await ed.click("#edList [data-sel='3']"); await sleep(100);
  dialogs.length = 0;
  await ed.click('#edForm [data-act="del"]'); await sleep(200);
  check("deleting warns about the parts that belong to it", (dialogs[0] || "").includes("defense mail"), dialogs[0]);
  check("the module is gone and the rest renumbered", (await listCount()) === 5 &&
    (await ed.$$eval("#edList small", l => l.map(e => e.textContent).join())) === "Module 1,Module 2,Module 3,Module 4,Module 5");
  await sleep(400);
  await pv.goto(BASE_URL + "/index.html?preview", { waitUntil: "networkidle0" });
  check("its defense mail leaves the inbox", (await pv.evaluate(() => App.INBOX.some(m => m.id === "d7"))) === false);
  await pv.close();

  console.log("Download");
  await ed.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = b => { b.text().then(t => { window.__file = t; }); return create(b); };
    HTMLAnchorElement.prototype.click = function () {};
  });
  await ed.click("#edDownload"); await sleep(300);
  const file = await ed.evaluate(() => window.__file || "");
  let mods = [];
  try { mods = MF.parse(file); } catch (e) { check("the download is valid", false, e.message); }
  check("the download is a valid modules.js with the changes", mods.length === 5 && mods.some(m => m.id === "m6") && !mods.some(m => m.id === "m4"));

  console.log("Publish (simulated GitHub)");
  await ed.click("#edPublish"); await sleep(150);
  check("without a token it offers the settings or the download", !!(await ed.$("#p0Set")));
  await ed.click("#p0Set"); await sleep(150);
  await ed.$eval("#setToken", e => { e.value = "test-token"; });
  await ed.$eval("#setName", e => { e.value = "Michele"; });
  await ed.click("#setSave"); await sleep(500);
  check("connected to the repository", (await ed.$eval("#edStatus", e => e.textContent)).includes("GitHub: larabng/securityawareness"));
  check("the unpublished changes are kept when connecting", (await listCount()) === 5);
  await ed.click("#edPublish"); await sleep(150);
  check("the publish dialog lists the changes", (await ed.$eval(".ed-changes", e => e.textContent)).includes("Deleted: “Fake candidates"));
  check("“Publish now” waits for the checklist", await ed.$eval("#pubGo", b => b.disabled));
  await ed.$$eval(".pubCheck", l => l.forEach(b => { b.checked = true; b.dispatchEvent(new Event("change")); }));
  await ed.click("#pubGo"); await sleep(600);
  const put = gh.puts[0] || {};
  check("it saves the file on the branch, based on the published version", put.branch === "main" && put.sha === "sha-1", JSON.stringify({ branch: put.branch, sha: put.sha }));
  check("the description names the change and the author", /Module editor: .*add “Deepfakes in video interviews”.*\(by Michele\)$/.test(put.message || ""), put.message);
  const saved = MF.parse(gh.text);
  check("the saved file holds the new module and not the deleted one", saved.length === 5 && saved[4].title === "Deepfakes in video interviews" && saved[4].mandatory === false && !saved.some(m => m.id === "m4"));
  check("the saved file has the same layout as the editor writes it", gh.text === MF.toText(saved));
  check("afterwards everything is published", (await ed.$eval("#edChanges", e => e.textContent)).includes("Everything published") &&
    (await ed.$eval("#edBanner", e => e.textContent)).includes("Published"));
  check("the draft is cleared", (await ed.evaluate(() => localStorage.getItem("imoah-editor-draft"))) === null);

  await ed.click("#edList [data-sel='0']"); await sleep(100);
  await set(f("title"), "Phishing – edited");
  gh.conflict = true;
  await ed.click("#edPublish"); await sleep(150);
  await ed.$$eval(".pubCheck", l => l.forEach(b => { b.checked = true; b.dispatchEvent(new Event("change")); }));
  await ed.click("#pubGo"); await sleep(600);
  check("if someone else published meanwhile, nothing is overwritten", (await ed.$eval("#edBanner", e => e.textContent)).includes("Someone else published"));
  gh.conflict = false;

  console.log("History");
  await ed.click("#edHistory"); await sleep(400);
  check("the history lists the versions", (await ed.$$eval(".ed-hist li", l => l.length)) === 2);
  await ed.click('[data-load="c1"]'); await sleep(400);
  check("an older version can be loaded to restore it", (await ed.$eval("#edList .ed-mod-t", e => e.textContent)).includes("Phishing (old version)"));

  check("no JavaScript errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  if (server) server.close();
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
