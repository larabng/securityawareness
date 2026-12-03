/* =========================================================================
   Run state – kept in this browser on this device (localStorage "imoah"),
   so a run survives closing the tab between the modules and the workshop.
   It stays until "Reset" on the result page or "Start a new run" on the
   start page. Evaluation runs via the CSV export (js/export.js).
   ========================================================================= */
(function (App) {
  "use strict";
  var C = window.CONTENT;

  App.APP_VERSION = "2026-12-03";
  // a preview from the module editor (index.html?preview) keeps its own run, so it never touches a real one
  App.STORE_KEY = window.IMOAH_PREVIEW ? "imoah-preview" : "imoah";
  App.DIFF_POINTS = { easy: 30, medium: 50, hard: 80 };
  App.DIFF_LABEL = { easy: "Easy", medium: "Medium", hard: "Hard" };
  App.ACTION_LABEL = { process: "Process", verify: "Verify (2nd channel)", report: "Report", reject: "Reject" };
  App.ACTION_ICON = { process: "check", verify: "phone", report: "flag", reject: "ban" };

  // Modules participants see: hidden ones (available: false) are left out everywhere
  App.MODULES = C.modules.filter(function (m) { return m.available !== false; });
  App.isMandatory = function (m) { return m.mandatory !== false; };
  App.modNo = function (m) { return ("0" + m.number).slice(-2); };
  App.accClass = function (m) { return "acc-" + (((m.number || 1) - 1) % 5 + 1); };

  // Mails tied to a module only show up once that module is available
  App.INBOX = C.inbox.filter(function (mail) {
    return !mail.module || App.MODULES.some(function (m) { return m.id === mail.module; });
  });

  var state = App.state = {
    started: false,
    runId: null, startedAt: null, exported: false,
    preDone: false, postDone: false,
    formOrder: null,   // "AB" or "BA": scenario form before / after (random per run)
    anchor: null,      // true = sees the anchoring question (random per run)
    team: null,
    pre: {}, preConf: {},
    post: {}, postConf: {},
    missionDone: {},   // moduleId -> true
    missionPicks: {},  // moduleId -> risk of the chosen option per step (first run)
    keys: {},          // moduleId -> true (collected key)
    hints: {},         // moduleId -> number of hints used
    points: 0,
    streak: 0, maxStreak: 0,
    loot: 0, damage: 0,
    defense: {},       // mailId -> {action, correct, acceptable}
    defenseScore: 0,
    teamMission: null  // decoded completion code of the workshop table (js/core/team.js)
  };
  try { var saved = localStorage.getItem(App.STORE_KEY); if (saved) Object.assign(state, JSON.parse(saved)); } catch (e) {}

  App.save = function () { try { localStorage.setItem(App.STORE_KEY, JSON.stringify(state)); } catch (e) {} };
  App.addPoints = function (n) { state.points = Math.max(0, state.points + n); };

  // One key per module. The company gate needs the keys of the mandatory modules;
  // optional modules give a bonus key that is not needed for the gate.
  function mandatory() { return App.MODULES.filter(App.isMandatory); }
  App.optionalCount = function () { return App.MODULES.length - mandatory().length; };
  App.keysTotal = function () { return mandatory().length; };
  App.keysCollected = function () { return mandatory().filter(function (m) { return state.keys[m.id]; }).length; };
  App.allKeys = function () { return App.MODULES.filter(function (m) { return state.keys[m.id]; }).length; };
  App.gateOpen = function () { return App.keysCollected() >= App.keysTotal(); };
  // "all 5 keys" or, with optional modules, "the 4 mandatory keys"
  App.gateKeysText = function () {
    var n = App.keysTotal();
    return App.optionalCount() ? "the " + n + " mandatory key" + (n === 1 ? "" : "s") : "all " + n + " key" + (n === 1 ? "" : "s");
  };
  App.isUnlocked = function (m) {
    if (m.available === false) return false;
    if (m.requiresKeys && App.allKeys() < m.requiresKeys) return false;   // any key counts, bonus keys too
    return true;
  };
  App.teamDone = function () { return !!state.teamMission; };
  // where a saved run continues: the first step that is not finished yet
  App.nextStep = function () {
    if (!state.preDone) return "survey-pre";
    if (!App.gateOpen()) return "modules";
    if (!App.teamDone()) return "team";
    if (!App.defenseDone()) return "defense";
    if (!state.postDone) return "survey-post";
    return "result";
  };
  App.defenseDone = function () { return App.INBOX.every(function (m) { return state.defense[m.id]; }); };

  App.resetting = false;
  App.reset = function () {
    App.resetting = true;
    try { localStorage.removeItem(App.STORE_KEY); } catch (e) {}
    location.reload();
  };
})(window.App);
