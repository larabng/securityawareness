/* =========================================================================
   Module editor (editor.html) – for ManpowerGroup: create, change, hide,
   reorder and delete modules in the browser, preview them in the real app,
   then publish – without touching code.

   How "Publish" works: the editor rewrites content/modules.js in the GitHub
   repository behind the site, through GitHub's REST API, straight from the
   browser – no own server, no database. GitHub Pages then updates the site
   within about a minute. Every publish is a version in the repository, so
   the history can restore an older one.
   Who may publish: whoever holds an access token for the repository
   (Settings). The token stays in this browser only.

   Unpublished changes are kept as a draft in this browser (localStorage
   "imoah-editor-draft"); index.html?preview plays them (js/core/preview.js).
   ========================================================================= */
(function (App, MF) {
  "use strict";
  var C = window.CONTENT, $ = App.$, $$ = App.$$, icon = App.icon, esc = App.esc;
  var DEF = C.config.editor || {};
  var DRAFT_KEY = "imoah-editor-draft", SET_KEY = "imoah-editor-settings", TOKEN_KEY = "imoah-editor-token";
  var MAX_STEPS = 6, MAX_OPTIONS = 4;
  var RISK = [[3, "Strongest"], [2, "Medium"], [1, "Weak"]];
  var DIFF = [["easy", "Easy (30 points)"], ["medium", "Medium (50 points)"], ["hard", "Hard (80 points)"]];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function canon(m) { var c = MF.normalize(m); delete c.number; return JSON.stringify(c); }
  function read(area, key) { try { return window[area].getItem(key); } catch (e) { return null; } }
  function write(area, key, val) { try { if (val == null) window[area].removeItem(key); else window[area].setItem(key, val); } catch (e) {} }
  function get(obj, path) { return path.split(".").reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj); }
  function put(obj, path, val) { var ks = path.split("."), last = ks.pop(); ks.reduce(function (o, k) { return o[k]; }, obj)[last] = val; }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function accOf(m) { return "acc-" + (((m.number || 1) - 1) % 5 + 1); }

  /* ---------- settings: the token stays in this browser only ---------- */
  function settings() {
    var s = {};
    try { s = JSON.parse(read("localStorage", SET_KEY) || "{}"); } catch (e) {}
    return {
      repo: s.repo || DEF.repo || "", branch: s.branch || DEF.branch || "main", path: s.path || DEF.path || "content/modules.js",
      name: s.name || "", remember: !!s.remember,
      token: read("sessionStorage", TOKEN_KEY) || read("localStorage", TOKEN_KEY) || ""
    };
  }
  function saveSettings(s) {
    write("localStorage", SET_KEY, JSON.stringify({ repo: s.repo, branch: s.branch, path: s.path, name: s.name, remember: s.remember }));
    write("sessionStorage", TOKEN_KEY, s.token && !s.remember ? s.token : null);
    write("localStorage", TOKEN_KEY, s.token && s.remember ? s.token : null);
  }

  /* ---------- editor state ---------- */
  var ed = {
    base: C.modules.map(MF.normalize),   // the published version the changes start from
    baseSha: null,                       // its version id on GitHub (once connected)
    mods: null,                          // the working copy
    sel: 0,
    connected: false
  };
  var draft = null;
  try { draft = JSON.parse(read("localStorage", DRAFT_KEY) || "null"); } catch (e) {}
  if (draft && Array.isArray(draft.modules) && draft.modules.length) {
    ed.mods = draft.modules.map(MF.normalize);
    ed.baseSha = draft.baseSha || null;
  } else {
    ed.mods = clone(ed.base);
    draft = null;
  }

  var saveTimer;
  function saveDraft(now) {
    clearTimeout(saveTimer);
    function go() {
      write("localStorage", DRAFT_KEY, JSON.stringify({ modules: ed.mods.map(MF.normalize), baseSha: ed.baseSha, savedAt: new Date().toISOString() }));
    }
    if (now) go(); else saveTimer = setTimeout(go, 250);
  }
  function clearDraft() { clearTimeout(saveTimer); write("localStorage", DRAFT_KEY, null); }
  function renumber() { ed.mods.forEach(function (m, i) { m.number = i + 1; }); }

  // what changed compared with the published version
  function changes() {
    var out = [], inBase = {}, inMods = {};
    ed.base.forEach(function (m) { inBase[m.id] = m; });
    ed.mods.forEach(function (m) { inMods[m.id] = m; });
    ed.mods.forEach(function (m) {
      var b = inBase[m.id];
      if (!b) out.push({ kind: "add", title: m.title });
      else if (canon(b) !== canon(m)) out.push({ kind: "change", title: m.title });
    });
    ed.base.forEach(function (b) { if (!inMods[b.id]) out.push({ kind: "remove", title: b.title }); });
    function order(list) { return list.filter(function (m) { return inBase[m.id] && inMods[m.id]; }).map(function (m) { return m.id; }).join(); }
    if (order(ed.base) !== order(ed.mods)) out.push({ kind: "order" });
    return out;
  }
  var VERB = { add: "add", change: "change", remove: "delete", order: "reorder modules" };
  function changeText(c) { return c.kind === "order" ? "Reorder the modules" : { add: "New", change: "Changed", remove: "Deleted" }[c.kind] + ": “" + (c.title || "Untitled module") + "”"; }
  function commitMessage(list) {
    var parts = list.map(function (c) { return c.kind === "order" ? VERB.order : VERB[c.kind] + " “" + (c.title || "Untitled") + "”"; });
    var msg = "Module editor: " + parts.join(", ");
    return msg.length > 110 ? msg.slice(0, 107) + "…" : msg;
  }

  /* ---------- checks before publishing ---------- */
  var REQUIRED = [["title", "Title"], ["why", "Why it matters"], ["loot", "What the attacker gets"], ["key.name", "Key name"],
    ["badge.name", "Badge name"], ["mission.intro", "Mission intro"], ["mission.target", "Target"],
    ["reveal.question", "Reveal question"], ["reveal.answer", "Reveal answer"]];
  var HTML_RE = /<\s*[a-z\/!]/i, LINK_RE = /(https?:\/\/|www\.)\S+/i;

  function texts(m) {   // every free-text field with its path
    var out = [];
    (function walk(v, path) {
      if (typeof v === "string") { if (!/(^|\.)(id|icon|difficulty|url)$/.test(path)) out.push({ path: path, v: v }); }
      else if (v && typeof v === "object") Object.keys(v).forEach(function (k) { walk(v[k], path ? path + "." + k : k); });
    })(m, "");
    return out;
  }
  function blank(s) { return !String(s == null ? "" : s).trim(); }

  function validate(m) {
    var out = [], visible = m.available !== false;
    function add(level, path, msg) {
      // a hidden module is work in progress: its problems are hints until it is shown
      if (!visible && level === "error") { level = "warn"; msg = "Before you show it: " + msg; }
      out.push({ level: level, path: path, msg: msg });
    }
    REQUIRED.forEach(function (r) { if (blank(get(m, r[0]))) add("error", r[0], r[1] + " is empty."); });
    var steps = m.mission.steps;
    if (!steps.length) add("error", "mission.steps", "The mission needs at least one step.");
    steps.forEach(function (st, i) {
      var p = "mission.steps." + i, n = "Step " + (i + 1);
      if (blank(st.q)) add("error", p + ".q", n + ": the question is empty.");
      if (st.options.length < 2) add("error", p, n + ": add at least two options.");
      if (st.options.filter(function (o) { return o.risk === 3; }).length !== 1) add("error", p, n + ": mark exactly one option as Strongest.");
      st.options.forEach(function (o, j) {
        var q = p + ".options." + j, on = n + ", option " + (j + 1);
        if (blank(o.t)) add("error", q + ".t", on + ": the text is empty.");
        if (blank(o.why)) add("error", q + ".why", on + ": the feedback is empty – this is where people learn.");
      });
    });
    if (!m.reveal.stops.length) add("error", "reveal.stops", "Reveal: name at least one thing that would have stopped the attack.");
    m.reveal.stops.forEach(function (s, k) { if (blank(s)) add("error", "reveal.stops." + k, "Reveal: line " + (k + 1) + " is empty – fill it in or remove it."); });
    m.video.points.forEach(function (pt, k) {
      if (blank(pt[0]) || blank(pt[1])) add("error", "video.points." + k, "Video: key point " + (k + 1) + " needs a title and a text.");
    });
    if (m.requiresKeys > 0) {
      var others = ed.mods.filter(function (x) { return x !== m && x.available !== false; }).length;
      if (m.requiresKeys > others) add("error", "requiresKeys", "Opens after " + m.requiresKeys + " keys – but there are only " + others + " other visible modules, so it could never open.");
    }
    texts(m).forEach(function (t) {
      if (HTML_RE.test(t.v)) add("error", t.path, "Plain text only – remove the tag “" + t.v.match(/<[^>]{0,16}/)[0] + "…”.");
      else if (LINK_RE.test(t.v)) add("warn", t.path, "This looks like a real link – use fictional examples only.");
    });
    var url = String(m.video.url || "").trim();
    if (!url) add("warn", "video.url", "No video yet – participants see “Expert video to follow”.");
    else if (!/youtube(-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/|\.(mp4|webm)([?#]|$)/i.test(url))
      add("warn", "video.url", "This video link may not play. Use a YouTube or Vimeo embed link, or a video file (.mp4).");
    return out;
  }
  function globalIssues() {
    var vis = ed.mods.filter(function (m) { return m.available !== false; });
    if (!vis.length) return [{ level: "error", msg: "No visible module – participants would have nothing to play." }];
    if (!vis.some(function (m) { return m.mandatory !== false; })) return [{ level: "warn", msg: "No mandatory module – the company gate is open from the start." }];
    return [];
  }
  function errorCount() {
    return ed.mods.reduce(function (n, m) { return n + validate(m).filter(function (x) { return x.level === "error"; }).length; }, 0) +
      globalIssues().filter(function (x) { return x.level === "error"; }).length;
  }

  // other parts of the training that belong to a module
  function refs(id) {
    var out = { mails: [], other: [] };
    (C.inbox || []).forEach(function (m) { if (m.module === id) out.mails.push("the defense mail “" + m.subject + "”"); });
    ((C.team || {}).rounds || []).forEach(function (r) { if (r.module === id) out.other.push("the team mission round “" + r.title + "”"); });
    ((C.surveys || {}).scenarios || []).forEach(function (s) { if (s.module === id) out.other.push("a survey situation (" + s.slot + ")"); });
    return out;
  }

  /* ---------- new modules ---------- */
  function nextId() {
    var n = 1;
    ed.mods.concat(ed.base).forEach(function (m) { var k = +((String(m.id).match(/^m(\d+)$/) || [])[1] || 0); if (k >= n) n = k + 1; });
    return "m" + n;
  }
  function newStep() {
    return { q: "", hint: "", options: [{ t: "", risk: 3, why: "" }, { t: "", risk: 2, why: "" }, { t: "", risk: 1, why: "" }] };
  }
  function newModule() {
    return MF.normalize({
      id: nextId(), number: ed.mods.length + 1, title: "", icon: "shield", available: true, mandatory: false, difficulty: "medium",
      key: { name: "" }, badge: { name: "", icon: "award" }, loot: "", lootLevel: 3, why: "",
      video: { expert: "", duration: "", url: "", summary: "", points: [] },
      mission: { intro: "", target: "", steps: [newStep(), newStep(), newStep()] },
      reveal: { question: "What would have stopped this attack?", answer: "", stops: ["", "", ""] }
    });
  }

  /* ---------- rendering ---------- */
  function renderStatus() {
    var ch = changes(), s = settings();
    $("#edStatus").innerHTML =
      '<span class="ed-pill ' + (ch.length ? "warn" : "ok") + '" id="edChanges">' + (ch.length ? plural(ch.length, "unpublished change") : "Everything published") + '</span>' +
      '<span class="ed-pill' + (ed.connected ? " ok" : "") + '">' + (ed.connected ? "GitHub: " + esc(s.repo) + " · " + esc(s.branch) : "Not connected") + '</span>';
  }

  function renderList() {
    var list = ed.mods.map(function (m, i) {
      var errs = validate(m).filter(function (x) { return x.level === "error"; }).length;
      return '<li class="' + (i === ed.sel ? "sel" : "") + (m.available === false ? " off" : "") + '">' +
        '<button class="ed-mod" data-sel="' + i + '"><span class="ico-tile sm ' + accOf(m) + '">' + icon(m.icon) + '</span>' +
          '<span class="ed-mod-t"><small>Module ' + m.number + '</small>' + esc(m.title || "Untitled module") + '</span>' +
          (errs ? '<span class="ed-err" title="' + plural(errs, "problem") + '">' + errs + '</span>' : '') + '</button>' +
        '<div class="ed-mod-tags">' + (m.mandatory !== false ? '<span class="tag">Mandatory</span>' : '<span class="tag info">Optional</span>') +
          (m.available === false ? '<span class="tag warn">Hidden</span>' : '') + '</div>' +
        '<div class="ed-move"><button data-move="' + i + ':-1" title="Move up"' + (i ? '' : ' disabled') + '>▲</button>' +
          '<button data-move="' + i + ':1" title="Move down"' + (i < ed.mods.length - 1 ? '' : ' disabled') + '>▼</button></div>' +
      '</li>';
    }).join("");
    $("#edList").innerHTML =
      '<div class="ed-side-head"><b>Modules</b><span class="note">in the order participants see them</span></div>' +
      '<ol class="ed-mods">' + list + '</ol>' +
      '<button class="btn subtle sm block" id="edNew">' + icon("sparkles") + 'New module</button>';
  }

  function input(path, val, o) {
    o = o || {};
    var a = ' data-path="' + path + '"' + (o.type ? ' data-type="' + o.type + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') +
      (o.label ? ' aria-label="' + esc(o.label) + '"' : '');
    if (o.options) return '<select class="select"' + a + '>' + o.options.map(function (op) {
      return '<option value="' + esc(op[0]) + '"' + (String(op[0]) === String(val) ? " selected" : "") + '>' + esc(op[1]) + '</option>';
    }).join("") + '</select>';
    if (o.rows) return '<textarea class="sv-input" rows="' + o.rows + '"' + a + '>' + esc(val == null ? "" : val) + '</textarea>';
    return '<input class="sv-input" ' + (o.type === "number" ? 'type="number" min="' + (o.min || 0) + '" max="' + (o.max || 99) + '"' : 'type="text"') +
      ' value="' + esc(val == null ? "" : val) + '"' + a + '>';
  }
  function field(label, path, val, o) {
    o = o || {};
    o.label = label;
    return '<label class="ed-field' + (o.wide ? " wide" : "") + '"><span class="field-label">' + label + (o.req ? ' <i>*</i>' : '') + '</span>' +
      (o.before || '') + input(path, val, o) + (o.help ? '<small class="ed-help">' + o.help + '</small>' : '') + '</label>';
  }
  function card(title, ic, intro, body, cls) {
    return '<section class="card' + (cls ? " " + cls : "") + '"><h3>' + icon(ic) + title + '</h3>' + (intro ? '<p class="note ed-card-intro">' + intro + '</p>' : '') + body + '</section>';
  }
  function choice(name, path, value, checked, title, text) {
    return '<label class="ed-choice"><input type="radio" name="' + name + '" data-path="' + path + '" data-type="bool" value="' + value + '"' + (checked ? " checked" : "") + '>' +
      '<span><b>' + title + '</b><span>' + text + '</span></span></label>';
  }

  function renderForm() {
    var m = ed.mods[ed.sel];
    if (!m) {
      $("#edForm").innerHTML = '<div class="card"><h3>No modules</h3><p class="note">Create the first module with “New module”.</p></div>';
      return;
    }
    var iconOpts = App.ICON_NAMES.map(function (n) { return [n, n]; });
    var mi = m.mission, rv = m.reveal, v = m.video;

    var steps = mi.steps.map(function (st, i) {
      var p = "mission.steps." + i;
      return '<div class="ed-step" data-step="' + i + '"><div class="ed-step-head"><b>Step ' + (i + 1) + '</b>' +
          (mi.steps.length > 1 ? '<button class="ed-x" data-act="del-step" data-i="' + i + '">Remove step</button>' : '') + '</div>' +
        '<div class="ed-fields">' +
          field("Question", p + ".q", st.q, { req: 1, wide: 1, ph: "e.g. Which bait creates the most pressure?" }) +
          field("Hint (optional, costs the player 10 points)", p + ".hint", st.hint || "", { wide: 1, ph: "A nudge – never the answer" }) +
        '</div>' +
        '<div class="ed-opts">' + st.options.map(function (o, j) {
          var q = p + ".options." + j;
          return '<div class="ed-opt"><div class="ed-opt-row">' +
              input(q + ".t", o.t, { ph: "Option " + (j + 1), label: "Step " + (i + 1) + ", option " + (j + 1) }) +
              input(q + ".risk", o.risk, { type: "number", options: RISK, label: "Strength" }) +
              (st.options.length > 2 ? '<button class="ed-x" data-act="del-opt" data-i="' + i + '" data-j="' + j + '" title="Remove option">✕</button>' : '<span></span>') +
            '</div>' +
            input(q + ".why", o.why, { rows: 2, ph: "Feedback: why this works for the attacker – and how to spot or stop it", label: "Feedback" }) +
          '</div>';
        }).join("") + '</div>' +
        (st.options.length < MAX_OPTIONS ? '<button class="btn subtle sm" data-act="add-opt" data-i="' + i + '">+ Option</button>' : '') +
      '</div>';
    }).join("");

    var points = v.points.map(function (pt, k) {
      return '<div class="ed-list-row two">' + input("video.points." + k + ".0", pt[0], { ph: "Title", label: "Key point " + (k + 1) + " title" }) +
        input("video.points." + k + ".1", pt[1], { ph: "One or two sentences", label: "Key point " + (k + 1) + " text" }) +
        '<button class="ed-x" data-act="del-point" data-k="' + k + '" title="Remove">✕</button></div>';
    }).join("");
    var stops = rv.stops.map(function (s, k) {
      return '<div class="ed-list-row">' + input("reveal.stops." + k, s, { ph: "e.g. Time pressure → pause instead of clicking right away", label: "Stop " + (k + 1) }) +
        '<button class="ed-x" data-act="del-stop" data-k="' + k + '" title="Remove">✕</button></div>';
    }).join("");

    $("#edForm").innerHTML =
      '<div class="ed-issues" id="edIssues"></div>' +
      '<section class="card ed-head"><span class="ico-tile ' + accOf(m) + '" id="edIconTile">' + icon(m.icon) + '</span>' +
        '<div><div class="eyebrow">Module ' + m.number + '</div><h2>' + esc(m.title || "Untitled module") + '</h2>' +
          '<span class="ed-id" title="Used in the export columns – never changes">ID ' + esc(m.id) + '</span></div>' +
        '<div class="btn-row"><button class="btn subtle sm" data-act="preview">' + icon("play") + 'Preview</button>' +
          '<button class="btn subtle sm" data-act="dup">' + icon("copy") + 'Duplicate</button>' +
          '<button class="btn subtle sm ed-del" data-act="del">' + icon("x") + 'Delete</button></div>' +
      '</section>' +

      card("Visibility and key", "key-round", "Every module gives a key – but only if the participant plays it through.",
        '<label class="ed-check"><input type="checkbox" data-path="available" data-type="bool"' + (m.available !== false ? " checked" : "") + '> ' +
          '<span><b>Visible to participants</b> – untick to hide the module without deleting it.</span></label>' +
        '<div class="ed-toggles">' +
          choice("mand", "mandatory", "true", m.mandatory !== false, "Mandatory", "Its key is needed to open the company gate (and the team mission behind it).") +
          choice("mand", "mandatory", "false", m.mandatory === false, "Optional", "Gives a bonus key, badge and points – not needed for the gate.") +
        '</div>' +
        '<div class="ed-fields">' + field("Opens after … keys", "requiresKeys", m.requiresKeys || 0, { type: "number", max: 20, help: "0 = playable from the start. Any key counts, bonus keys too." }) + '</div>') +

      card("Basics", "info", "Shown on the module card.",
        '<div class="ed-fields">' +
          field("Title", "title", m.title, { req: 1, wide: 1, ph: "e.g. Deepfakes in video interviews" }) +
          field("Icon", "icon", m.icon, { options: iconOpts }) +
          field("Difficulty", "difficulty", m.difficulty, { options: DIFF }) +
          field("Why it matters", "why", m.why, { req: 1, wide: 1, rows: 2, ph: "One or two sentences: why this weakness matters in recruiting" }) +
          field("What the attacker gets", "loot", m.loot, { req: 1, ph: "e.g. Remote access to the HR computer" }) +
          field("How much the attacker gains", "lootLevel", m.lootLevel, { type: "number", options: [[1, "1 – little"], [2, "2"], [3, "3"], [4, "4"], [5, "5 – a lot"]], help: "Fills the loot and damage bars." }) +
        '</div>') +

      card("Rewards", "award", "Collected when the mission is played through.",
        '<div class="ed-fields">' +
          field("Key name", "key.name", m.key.name, { req: 1, ph: "e.g. Interview room key" }) +
          field("Badge name", "badge.name", m.badge.name, { req: 1, ph: "e.g. Deepfake Detector" }) +
          field("Badge icon", "badge.icon", m.badge.icon, { options: iconOpts }) +
        '</div>') +

      card("Expert video", "video", "Optional. Without a link, participants see “Expert video to follow”.",
        '<div class="ed-fields">' +
          field("Video link", "video.url", v.url, { wide: 1, ph: "https://www.youtube.com/embed/… or media/film.mp4", help: "A YouTube or Vimeo link (a normal YouTube link is changed to the embed link), or a video file on the site." }) +
          field("Expert", "video.expert", v.expert, { ph: "e.g. IT Security" }) +
          field("Duration", "video.duration", v.duration, { ph: "e.g. approx. 8 min" }) +
          field("Summary", "video.summary", v.summary, { wide: 1, rows: 2 }) +
        '</div>' +
        '<span class="field-label">Key points next to the video</span>' + points +
        '<button class="btn subtle sm ed-add" data-act="add-point">+ Key point</button>') +

      card("Hacker mission", "terminal", "Participants judge which building block makes the attack most dangerous – and see right away how to spot it. " +
          "Per step, mark exactly one option as <b>Strongest</b>; the feedback is what people learn from.",
        '<div class="ed-fields">' +
          field("Intro", "mission.intro", mi.intro, { req: 1, wide: 1, rows: 2, ph: "Put yourself in the attacker's shoes …" }) +
          field("Target", "mission.target", mi.target, { req: 1, wide: 1, ph: "e.g. A recruiter's video interview" }) +
        '</div>' + steps +
        (mi.steps.length < MAX_STEPS ? '<button class="btn subtle sm ed-add" data-act="add-step">+ Step</button>' : '')) +

      card("Reveal", "lightbulb", "Turns the attacker's view back into protection.",
        '<div class="ed-fields">' +
          field("Question", "reveal.question", rv.question, { req: 1, wide: 1 }) +
          field("Answer", "reveal.answer", rv.answer, { req: 1, wide: 1, rows: 3 }) +
        '</div>' +
        '<span class="field-label">This would have interrupted the attack <i>*</i></span>' + stops +
        '<button class="btn subtle sm ed-add" data-act="add-stop">+ Line</button>');
    renderIssues();
  }

  function renderIssues() {
    var m = ed.mods[ed.sel], box = $("#edIssues");
    if (!m || !box) return;
    var own = validate(m), all = globalIssues().concat(own);
    var errs = all.filter(function (x) { return x.level === "error"; });
    box.className = "ed-issues " + (errs.length ? "bad" : all.length ? "warn" : "ok");
    box.innerHTML = all.length
      ? '<b>' + icon(errs.length ? "circle-alert" : "info") + (errs.length ? plural(errs.length, "thing") + " to fix before publishing" : "Ready – a few hints") + '</b>' +
        '<ul>' + all.map(function (x) { return '<li class="' + x.level + '"' + (x.path ? ' data-goto="' + x.path + '"' : '') + '>' + esc(x.msg) + '</li>'; }).join("") + '</ul>'
      : '<b>' + icon("circle-check") + 'This module is complete.</b>';
    var bad = {};
    own.forEach(function (x) { if (x.level === "error") bad[x.path] = 1; });
    $$("#edForm [data-path]").forEach(function (el) { el.classList.toggle("invalid", !!bad[el.getAttribute("data-path")]); });
  }

  function renderAll() { renderList(); renderForm(); renderStatus(); }
  function refresh() { renderIssues(); renderList(); renderStatus(); saveDraft(); }

  function banner(kind, html, actions) {
    var b = $("#edBanner");
    actions = actions || [];
    b.innerHTML = '<div class="ed-banner ' + kind + '"><div>' + html + '</div><div class="ed-banner-act">' +
      actions.map(function (a, i) { return '<button class="btn subtle sm" data-bact="' + i + '">' + a[0] + '</button>'; }).join("") +
      '<button class="ed-x" data-bclose title="Close">✕</button></div></div>';
    $$("[data-bact]", b).forEach(function (btn) { btn.onclick = function () { b.innerHTML = ""; actions[+btn.getAttribute("data-bact")][1](); }; });
    $("[data-bclose]", b).onclick = function () { b.innerHTML = ""; };
  }

  /* ---------- editing ---------- */
  function youtubeEmbed(u) {
    var m = String(u).match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
    return m ? "https://www.youtube.com/embed/" + m[1] : u;
  }

  function onEdit(e) {
    var el = e.target, path = el.getAttribute("data-path");
    if (!path) return;
    var m = ed.mods[ed.sel], v = el.value, t = el.getAttribute("data-type");
    if (t === "number") v = Math.max(0, parseInt(v, 10) || 0);
    if (t === "bool") v = el.type === "checkbox" ? el.checked : el.value === "true";
    if (path === "video.url" && e.type === "change") {
      var y = youtubeEmbed(v.trim());
      if (y !== v.trim()) { v = y; el.value = y; App.toast("Changed to the YouTube embed link.", "video"); }
    }
    put(m, path, v);
    if (path === "requiresKeys" && !v) delete m.requiresKeys;
    if (/\.risk$/.test(path) && v === 3 && e.type === "change") {
      // only one strongest option per step: the previous one becomes Medium
      var parts = path.split("."), st = m.mission.steps[+parts[2]], j = +parts[4];
      st.options.forEach(function (o, k) { if (k !== j && o.risk === 3) o.risk = 2; });
      renderForm();
    }
    if (path === "icon") $("#edIconTile").innerHTML = icon(v);
    if (path === "title") $("#edForm .ed-head h2").textContent = v || "Untitled module";
    refresh();
  }

  function act(a, el) {
    var m = ed.mods[ed.sel], i = +el.getAttribute("data-i"), j = +el.getAttribute("data-j"), k = +el.getAttribute("data-k");
    switch (a) {
      case "add-step": m.mission.steps.push(newStep()); break;
      case "del-step": if (!confirm("Remove step " + (i + 1) + "?")) return; m.mission.steps.splice(i, 1); break;
      case "add-opt": m.mission.steps[i].options.push({ t: "", risk: 1, why: "" }); break;
      case "del-opt": m.mission.steps[i].options.splice(j, 1); break;
      case "add-point": m.video.points.push(["", ""]); break;
      case "del-point": m.video.points.splice(k, 1); break;
      case "add-stop": m.reveal.stops.push(""); break;
      case "del-stop": m.reveal.stops.splice(k, 1); break;
      case "preview": preview(m.id); return;
      case "dup":
        var copy = clone(m); copy.id = nextId(); copy.title = (m.title || "Untitled") + " (copy)"; copy.mandatory = false;
        ed.mods.splice(ed.sel + 1, 0, copy); ed.sel++; renumber();
        App.toast("Copied – the copy is optional until you change it.", "copy");
        break;
      case "del": deleteModule(ed.sel); return;
    }
    renderAll(); saveDraft();
  }

  function deleteModule(i) {
    var m = ed.mods[i], r = refs(m.id);
    var msg = "Delete the module “" + (m.title || "Untitled module") + "”?";
    if (r.mails.length || r.other.length) {
      msg += "\n\nOther parts of the training belong to it: " + r.mails.concat(r.other).join(", ") + "." +
        (r.mails.length ? "\nDeleting it also takes the defense mail out of the inbox." : "") +
        (r.other.length ? "\nThe survey and the team mission would still ask about this topic, so the measurement would no longer match the training." : "") +
        "\n\nUsually it is better to hide it: untick “Visible to participants”.";
    }
    msg += "\n\nThe deletion only goes live when you publish.";
    if (!confirm(msg)) return;
    ed.mods.splice(i, 1); renumber();
    ed.sel = Math.min(ed.sel, ed.mods.length - 1);
    renderAll(); saveDraft();
    App.toast("Deleted – publish to make it final.", "x");
  }

  function preview(id) {
    saveDraft(true);
    window.open("index.html?preview" + (id ? "=" + encodeURIComponent(id) : ""), "imoah-preview");
  }

  function download() {
    var blob = new Blob([MF.toText(ed.mods)], { type: "text/javascript" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "modules.js";
    document.body.appendChild(a); a.click(); a.remove();
    App.toast("modules.js downloaded – it replaces content/modules.js on the site.", "download");
  }

  /* ---------- GitHub (REST API, straight from the browser) ---------- */
  function gh(method, url, body) {
    var s = settings(), headers = { "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (s.token) headers.Authorization = "Bearer " + s.token;
    if (body) headers["Content-Type"] = "application/json";
    return fetch("https://api.github.com" + url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.message || "HTTP " + r.status); e.status = r.status; throw e; }
          return j;
        });
      });
  }
  function contentsUrl(ref) {
    var s = settings();
    return "/repos/" + s.repo + "/contents/" + s.path.split("/").map(encodeURIComponent).join("/") + (ref === false ? "" : "?ref=" + encodeURIComponent(ref || s.branch));
  }
  function b64decode(b64) {
    var bin = atob(String(b64).replace(/\s/g, "")), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function b64encode(text) {
    var bytes = new TextEncoder().encode(text), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function ghError(e) {
    if (e.status === 401) return "GitHub rejected the access token – it may be mistyped or expired. Check the Settings.";
    if (e.status === 403) return "This access token may not change the repository (or GitHub’s request limit is reached). The token needs “Contents: Read and write”.";
    if (e.status === 404) return "Repository or file not found – or the token has no access to this repository. Check the Settings.";
    if (e.status === 409 || e.status === 422) return "Someone else published in the meantime, so your version was not saved.";
    if (!e.status) return "No connection to GitHub – check the internet connection.";
    return "GitHub error: " + esc(e.message);
  }

  // load the published modules from GitHub; replace = also drop the unpublished changes
  function connect(opts) {
    opts = opts || {};
    var s = settings();
    if (!s.repo) return Promise.resolve();
    return gh("GET", contentsUrl()).then(function (file) {
      var mods = MF.parse(b64decode(file.content)).map(MF.normalize);
      var pending = !opts.replace && changes().length > 0;
      var startedFrom = ed.baseSha;
      ed.base = mods;
      ed.connected = !!s.token;
      if (pending) {
        if (!startedFrom) ed.baseSha = file.sha;
        else if (startedFrom !== file.sha) banner("warn", "The published modules changed after you started your changes – someone else published. " +
          "Publishing your version now would fail. Download it to keep it, then load the latest version.",
          [["Download my version", download], ["Load latest version", loadLatest]]);
      } else {
        ed.baseSha = file.sha;
        ed.mods = clone(mods); clearDraft();
        ed.sel = Math.min(ed.sel, ed.mods.length - 1);
      }
      renderAll();
      if (opts.toast) App.toast("Connected to GitHub.", "circle-check");
    }).catch(function (e) { ed.connected = false; renderStatus(); if (!opts.quiet) banner("bad", ghError(e)); });
  }
  function loadLatest() { return connect({ replace: true }).then(function () { App.toast("Latest published version loaded.", "rotate-ccw"); }); }

  function publish(msg) {
    var s = settings(), btn = $("#pubGo");
    btn.disabled = true; btn.textContent = "Publishing …";
    var body = { message: msg + (s.name ? " (by " + s.name + ")" : ""), content: b64encode(MF.toText(ed.mods)), branch: s.branch };
    (ed.baseSha ? Promise.resolve(ed.baseSha) : gh("GET", contentsUrl()).then(function (f) { return f.sha; }))
      .then(function (sha) { body.sha = sha; return gh("PUT", contentsUrl(false), body); })
      .then(function (res) {
        ed.base = ed.mods.map(MF.normalize);
        ed.baseSha = res.content && res.content.sha;
        clearDraft(); closeDialog(); renderAll();
        var site = DEF.site ? ' <a href="' + esc(DEF.site) + '" target="_blank" rel="noopener">Open the site</a>' : '';
        var commit = res.commit && res.commit.html_url ? ' · <a href="' + esc(res.commit.html_url) + '" target="_blank" rel="noopener">See the change on GitHub</a>' : '';
        banner("ok", "<b>Published.</b> The site shows it in about 1–2 minutes (browsers may keep the old version for up to 10 minutes)." + site + commit);
      })
      .catch(function (e) {
        closeDialog();
        if (e.status === 409 || e.status === 422) banner("bad", ghError(e) + " Download your version to keep it, then load the latest version and make your changes again.",
          [["Download my version", download], ["Load latest version", loadLatest]]);
        else banner("bad", ghError(e));
      });
  }

  /* ---------- dialogs ---------- */
  function dialog(html) { var d = $("#edDialog"); d.innerHTML = html; if (!d.open) d.showModal(); return d; }
  function closeDialog() { var d = $("#edDialog"); if (d.open) d.close(); }
  $("#edDialog").addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) { closeDialog(); return; }
    if (e.target !== this) return;
    var r = this.getBoundingClientRect();   // a click on the backdrop (outside the box) closes it too
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
  });

  function openSettings() {
    var s = settings();
    var d = dialog('<h3>Settings</h3>' +
      '<p class="note">“Publish” saves the modules straight into the GitHub repository behind the site. GitHub Pages updates the site within about a minute.</p>' +
      '<label class="field-label" for="setRepo">Repository</label><input id="setRepo" class="sv-input" value="' + esc(s.repo) + '" placeholder="owner/repository">' +
      '<div class="ed-fields"><label class="ed-field"><span class="field-label">Branch</span><input id="setBranch" class="sv-input" value="' + esc(s.branch) + '"></label>' +
        '<label class="ed-field"><span class="field-label">File</span><input id="setPath" class="sv-input" value="' + esc(s.path) + '"></label></div>' +
      '<label class="field-label" for="setName">Your name <small class="note">(optional, shown in the history)</small></label><input id="setName" class="sv-input" value="' + esc(s.name) + '">' +
      '<label class="field-label" for="setToken">Access token</label><input id="setToken" class="sv-input" type="password" autocomplete="off" value="' + esc(s.token) + '" placeholder="github_pat_…">' +
      '<label class="ed-check"><input type="checkbox" id="setRemember"' + (s.remember ? " checked" : "") + '> <span>Remember the token on this device (otherwise it is forgotten when the tab closes)</span></label>' +
      '<details class="ed-howto"><summary>How do I get an access token?</summary><ol>' +
        '<li>On GitHub: your profile picture → <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>.</li>' +
        '<li><b>Repository access:</b> “Only select repositories” → this repository.</li>' +
        '<li><b>Permissions → Repository permissions → Contents:</b> “Read and write”. Nothing else.</li>' +
        '<li>Pick an expiry date (e.g. 90 days), create the token and paste it here.</li>' +
      '</ol><p class="note">Treat the token like a password: whoever has it can change the modules. It is only stored in this browser, never in the site’s files.</p></details>' +
      '<div class="ed-dlg-foot">' + (s.token ? '<button class="btn subtle sm" id="setForget">Forget token</button>' : '') +
        '<button class="btn subtle sm" data-close>Cancel</button><button class="btn sm" id="setSave">Save and connect</button></div>');
    $("#setSave", d).onclick = function () {
      saveSettings({ repo: $("#setRepo").value.trim(), branch: $("#setBranch").value.trim() || "main", path: $("#setPath").value.trim() || "content/modules.js",
        name: $("#setName").value.trim(), token: $("#setToken").value.trim(), remember: $("#setRemember").checked });
      closeDialog();
      connect({ toast: true });
    };
    var forget = $("#setForget", d);
    if (forget) forget.onclick = function () {
      var cur = settings(); cur.token = ""; saveSettings(cur); ed.connected = false; closeDialog(); renderStatus();
      App.toast("Token forgotten on this device.", "lock");
    };
  }

  function openPublish() {
    var ch = changes(), errs = errorCount(), s = settings();
    if (errs) {
      var first = ed.mods.findIndex(function (m) { return validate(m).some(function (x) { return x.level === "error"; }); });
      if (first >= 0) { ed.sel = first; renderAll(); }
      banner("bad", "<b>" + plural(errs, "thing") + " to fix before publishing.</b> The red numbers in the module list show where.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (!ch.length) { App.toast("Nothing to publish – no changes.", "info"); return; }
    if (!s.token) {
      var d0 = dialog('<h3>Connect to GitHub first</h3>' +
        '<p class="note">To publish from here, the editor needs an access token for the repository (Settings). ' +
        'Without one you can download the file and have it uploaded to the site instead.</p>' +
        '<div class="ed-dlg-foot"><button class="btn subtle sm" id="p0Down">Download modules.js</button><button class="btn sm" id="p0Set">Open the Settings</button></div>');
      $("#p0Down", d0).onclick = function () { closeDialog(); download(); };
      $("#p0Set", d0).onclick = openSettings;
      return;
    }
    function check(text) { return '<label class="ed-check"><input type="checkbox" class="pubCheck"> <span>' + text + '</span></label>'; }
    var d = dialog('<h3>Publish ' + plural(ch.length, "change") + '</h3>' +
      '<ul class="ed-changes">' + ch.map(function (c) { return '<li>' + esc(changeText(c)) + '</li>'; }).join("") + '</ul>' +
      '<label class="field-label" for="pubMsg">Description <small class="note">(shown in the history)</small></label>' +
      '<input id="pubMsg" class="sv-input" value="' + esc(commitMessage(ch)) + '">' +
      '<div class="ed-checks"><span class="field-label">Before you publish</span>' +
        check("No real tools, links, templates or step-by-step attack instructions – participants learn the mechanism, not the instructions.") +
        check("Company, people and data are fictional (TalentBridge Ltd).") +
        check("Every option explains how to spot or stop the attack.") +
      '</div>' +
      '<p class="note ed-warn">' + icon("triangle-alert") + '<span>Live for all participants within a few minutes. Don’t change mandatory modules while a test phase is running – it affects every run in progress.</span></p>' +
      '<div class="ed-dlg-foot"><button class="btn subtle sm" data-close>Cancel</button><button class="btn accent sm" id="pubGo" disabled>Publish now</button></div>');
    var boxes = $$(".pubCheck", d), go = $("#pubGo", d);
    boxes.forEach(function (b) { b.onchange = function () { go.disabled = !boxes.every(function (x) { return x.checked; }); }; });
    go.onclick = function () { publish($("#pubMsg").value.trim() || commitMessage(ch)); };
  }

  function openHistory() {
    var s = settings();
    var d = dialog('<h3>History</h3><p class="note">Every publish is saved as a version. Load an older one into the editor, check it, then publish it to restore it.</p>' +
      '<div id="histList" class="note">Loading …</div><div class="ed-dlg-foot"><button class="btn subtle sm" data-close>Close</button></div>');
    gh("GET", "/repos/" + s.repo + "/commits?path=" + encodeURIComponent(s.path) + "&sha=" + encodeURIComponent(s.branch) + "&per_page=15")
      .then(function (list) {
        $("#histList", d).innerHTML = '<ol class="ed-hist">' + list.map(function (c, i) {
          var when = new Date(c.commit.author.date).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
          return '<li><div><b>' + esc(c.commit.message.split("\n")[0]) + '</b><small>' + esc(when) + ' · ' + esc(c.commit.author.name) + '</small></div>' +
            (i ? '<button class="btn subtle sm" data-load="' + esc(c.sha) + '" data-when="' + esc(when) + '">Load</button>' : '<span class="tag ok">live</span>') + '</li>';
        }).join("") + '</ol>';
        $$("[data-load]", d).forEach(function (b) { b.onclick = function () { loadVersion(b.getAttribute("data-load"), b.getAttribute("data-when")); }; });
      })
      .catch(function (e) { $("#histList", d).innerHTML = ghError(e); });
  }
  function loadVersion(sha, when) {
    gh("GET", contentsUrl(sha)).then(function (file) {
      ed.mods = MF.parse(b64decode(file.content)).map(MF.normalize);
      ed.sel = 0; saveDraft(true); closeDialog(); renderAll();
      banner("info", "Loaded the version from " + esc(when) + ". Check it, then publish to restore it – or discard it.", [["Discard", discard]]);
    }).catch(function (e) { banner("bad", ghError(e)); });
  }
  function discard() {
    ed.mods = clone(ed.base); clearDraft();
    ed.sel = Math.min(ed.sel, ed.mods.length - 1);
    renderAll(); App.toast("Unpublished changes discarded.", "rotate-ccw");
  }

  /* ---------- wiring ---------- */
  $("#edForm").addEventListener("input", onEdit);
  $("#edForm").addEventListener("change", onEdit);
  $("#edForm").addEventListener("click", function (e) {
    var a = e.target.closest("[data-act]");
    if (a) { e.preventDefault(); act(a.getAttribute("data-act"), a); return; }
    var g = e.target.closest("[data-goto]");
    if (g) {
      var path = g.getAttribute("data-goto"), step = path.match(/^mission\.steps\.(\d+)$/);
      var target = step ? $('[data-step="' + step[1] + '"]') : $('#edForm [data-path="' + path + '"]') || $('#edForm [data-path^="' + path + '."]');
      if (target) { target.scrollIntoView({ behavior: "smooth", block: "center" }); if (target.focus) target.focus({ preventScroll: true }); }
    }
  });
  $("#edList").addEventListener("click", function (e) {
    var s = e.target.closest("[data-sel]"), mv = e.target.closest("[data-move]");
    if (mv) {
      var p = mv.getAttribute("data-move").split(":"), i = +p[0], j = i + +p[1];
      var t = ed.mods[i]; ed.mods[i] = ed.mods[j]; ed.mods[j] = t;
      if (ed.sel === i) ed.sel = j; else if (ed.sel === j) ed.sel = i;
      renumber(); renderAll(); saveDraft();
    } else if (s) {
      ed.sel = +s.getAttribute("data-sel"); renderAll(); window.scrollTo({ top: 0 });
    } else if (e.target.closest("#edNew")) {
      ed.mods.push(newModule()); ed.sel = ed.mods.length - 1; renderAll(); saveDraft();
      window.scrollTo({ top: 0 });
      var title = $('#edForm [data-path="title"]'); if (title) title.focus();
    }
  });
  $("#edSettings").onclick = openSettings;
  $("#edHistory").onclick = openHistory;
  $("#edDownload").onclick = download;
  $("#edPreview").onclick = function () { preview(ed.mods[ed.sel] && ed.mods[ed.sel].id); };
  $("#edPublish").onclick = openPublish;

  renderAll();
  if (draft && changes().length) {
    var when = draft.savedAt ? new Date(draft.savedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "earlier";
    banner("info", "Your unpublished changes from " + esc(when) + " are back. Only you see them, in this browser.", [["Discard changes", discard]]);
  }
  if (settings().token) connect({ quiet: true });
})(window.App, window.ModFile);
