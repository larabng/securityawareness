/* =========================================================================
   Module overview – score, keyring, meters and one card per module
   ========================================================================= */
(function (App) {
  "use strict";
  var C = window.CONTENT, state = App.state, icon = App.icon, $ = App.$, $$ = App.$$;

  function cardHTML(m) {
    var done = state.missionDone[m.id], unlocked = App.isUnlocked(m), diff = m.difficulty || "medium";
    var status = done ? '<span class="tag ok">' + icon("circle-check") + 'Completed</span>'
      : unlocked ? '<span class="tag info">' + icon("play") + 'Playable</span>'
      : '<span class="tag muted">' + icon("lock") + 'Needs ' + m.requiresKeys + ' keys</span>';
    return '<article class="mod-card ' + App.accClass(m) + (done ? " done" : "") + (unlocked ? "" : " locked") + '">' +
      '<div class="mod-top"><span class="ico-tile">' + icon(m.icon) + '</span>' +
        '<span class="mod-no">Module ' + App.modNo(m) + '</span><span class="tag diff ' + diff + '">' + App.DIFF_LABEL[diff] + '</span>' +
        (App.isMandatory(m) ? '' : '<span class="tag info">Optional</span>') + '</div>' +
      '<h3>' + m.title + '</h3>' +
      '<p class="note">' + m.why + '</p>' +
      '<div class="mod-meta">' + status +
        '<span class="tag key">' + icon("key-round") + m.key.name + (App.isMandatory(m) ? '' : ' · bonus') + '</span>' +
        (done ? '<span class="tag award">' + icon(m.badge.icon) + m.badge.name + '</span>' : '') +
      '</div>' +
      (unlocked ? '<button class="btn sm ' + (done ? "glass" : "accent") + '" data-mod="' + m.id + '">' + (done ? "View again" : "Start module") + ' ' + icon("arrow-right") + '</button>' : '') +
    '</article>';
  }

  // last tile: the company gate the (mandatory) keys lead to
  function gateCardHTML() {
    var got = App.keysCollected(), all = App.keysTotal(), open = App.gateOpen();
    return '<article class="mod-card gate-card">' +
      '<div class="mod-top"><span class="ico-tile gold">' + icon(open ? "door-open" : "door-closed") + '</span>' +
        '<span class="mod-no">Company gate</span><span class="tag key">' + got + ' / ' + all + ' keys</span></div>' +
      '<h3>' + (open ? "The gate is open" : "Collect " + App.gateKeysText()) + '</h3>' +
      '<p class="note">' + (open
        ? "You have seen through every weakness. Behind the gate a live attack is waiting – you stop it together in the team mission."
        : "Every module gives you one key. With " + App.gateKeysText() + " the company gate opens – behind it waits the team mission.") + '</p>' +
      App.keyringHTML(true) +
    '</article>';
  }

  var WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
  App.countWord = function (n) { return WORDS[n] || String(n); };

  // lead text built from the modules, so it stays right when modules are added or changed
  function leadText() {
    var mods = App.MODULES, opt = App.optionalCount();
    var t = "Each module: expert video → hacker mission → reveal, and earns you a key, a badge and points.";
    mods.filter(function (m) { return m.requiresKeys; }).forEach(function (m) {
      t += " Module " + m.number + " opens once you hold " + m.requiresKeys + " keys.";
    });
    if (opt) t += " " + (opt === 1 ? "The module marked Optional is a bonus" : "Modules marked Optional are a bonus") +
      " – the company gate only needs the mandatory keys.";
    return t;
  }

  App.views.modules = function () {
    var sec = $("#modules");
    if (!state.preDone) { sec.innerHTML = App.preGateHTML(); return; }
    var n = App.MODULES.length;
    sec.innerHTML = '<div class="wrap">' +
      App.pageHead("Step 2 · Modules", App.countWord(n) + " weakness" + (n === 1 ? "" : "es") + " in recruiting", leadText()) +
      '<div class="hud">' + App.statsHTML() + '<div class="card">' + App.metersHTML() + '</div></div>' +
      App.keyringHTML() +
      '<div class="mod-grid">' + App.MODULES.map(cardHTML).join("") + gateCardHTML() + '</div>' +
      '<div class="page-foot"><button class="btn accent" id="toTeam" data-go="team">Continue to the team mission ' + icon("arrow-right") + '</button></div>' +
      '</div>';
    $$("[data-mod]", sec).forEach(function (b) { b.onclick = function () { App.go("module-detail", b.getAttribute("data-mod")); }; });
  };
})(window.App);
