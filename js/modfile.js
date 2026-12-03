/* =========================================================================
   Module file – reads and writes content/modules.js for the module editor.
   The editor never changes program code: it only rewrites this one data
   file, always in the same layout (fixed key order, 2-space indent), so a
   change in the history shows exactly what was edited.
   Works in the browser (window.ModFile) and in Node (require) for the tests.
   ========================================================================= */
(function (root) {
  "use strict";

  var HEADER = [
    "/* =========================================================================",
    "   Modules – expert video, hacker mission (recognition-oriented), reveal",
    "   -------------------------------------------------------------------------",
    "   This file is written by the module editor (editor.html). You can still",
    "   edit it by hand – keep it valid JavaScript and plain text (no HTML).",
    "",
    "   Each mission is a comprehension game: participants put themselves in the",
    "   attacker's shoes by ASSESSING which building block makes an attack",
    "   effective – and then immediately see the protective action.",
    "   No real tools, templates or step-by-step instructions are taught.",
    "   Fictional company: TalentBridge Ltd.",
    "",
    "   Fields per module:",
    "   - id:          never change it – the export columns are named after it",
    "   - number:      position in the list (1, 2, 3 …)",
    "   - available:   false = hidden from participants (and not needed for the gate)",
    "   - mandatory:   true = its key is needed to open the company gate;",
    "                  false = optional module, gives a bonus key",
    "   - difficulty:  \"easy\" | \"medium\" | \"hard\" → weights the points earned",
    "   - requiresKeys: the module stays locked until that many keys are collected",
    "   - key / badge: rewards; icons are names from js/core/icons.js",
    "   - lootLevel:   1–5, how much the attacker would gain (fills the meters)",
    "   - video.url:   YouTube/Vimeo embed link or a video file; empty = \"to follow\"",
    "   - mission.steps[].options[].risk: 3 = strongest building block (exactly",
    "                  one per step), 2 = medium, 1 = weak",
    "   - mission.steps[].hint: optional nudge (costs points), never the answer",
    "   ========================================================================= */",
    ""
  ].join("\n");

  function str(v) { return v == null ? "" : String(v); }

  // fixed key order, so the file looks the same however a module was edited;
  // fields the editor does not know are kept at the end
  function normalize(m) {
    var o = {}, v = m.video || {}, mi = m.mission || {}, r = m.reveal || {};
    o.id = m.id;
    o.number = m.number;
    o.title = str(m.title);
    o.icon = m.icon || "shield";
    o.available = m.available !== false;
    o.mandatory = m.mandatory !== false;
    o.difficulty = m.difficulty || "medium";
    if (m.requiresKeys > 0) o.requiresKeys = +m.requiresKeys;
    o.key = { name: str((m.key || {}).name) };
    o.badge = { name: str((m.badge || {}).name), icon: (m.badge || {}).icon || "award" };
    o.loot = str(m.loot);
    o.lootLevel = +m.lootLevel || 3;
    o.why = str(m.why);
    o.video = {
      expert: str(v.expert), duration: str(v.duration), url: str(v.url), summary: str(v.summary),
      points: (v.points || []).map(function (p) { return [str(p[0]), str(p[1])]; })
    };
    o.mission = {
      intro: str(mi.intro), target: str(mi.target),
      steps: (mi.steps || []).map(function (st) {
        var s = { q: str(st.q) };
        if (st.hint) s.hint = str(st.hint);
        s.options = (st.options || []).map(function (op) { return { t: str(op.t), risk: +op.risk || 1, why: str(op.why) }; });
        return s;
      })
    };
    o.reveal = { question: str(r.question), answer: str(r.answer), stops: (r.stops || []).map(str) };
    Object.keys(m).forEach(function (k) { if (!(k in o) && k !== "requiresKeys") o[k] = m[k]; });
    return o;
  }

  function toText(modules) {
    return HEADER + "\nCONTENT.modules = " + JSON.stringify(modules.map(normalize), null, 2) + ";\n";
  }

  // runs the file text in isolation and returns the modules it defines
  function parse(text) {
    var C = {};
    new Function("CONTENT", "window", text)(C, { CONTENT: C });
    if (!Array.isArray(C.modules)) throw new Error("content/modules.js does not define CONTENT.modules");
    return C.modules;
  }

  var ModFile = { normalize: normalize, toText: toText, parse: parse };
  if (typeof module !== "undefined" && module.exports) module.exports = ModFile;
  else root.ModFile = ModFile;
})(this);
