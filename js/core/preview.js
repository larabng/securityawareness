/* =========================================================================
   Preview of unpublished changes from the module editor (editor.html).
   index.html?preview loads the modules the editor saved in this browser
   (localStorage "imoah-editor-draft") instead of content/modules.js.
   The preview keeps its own run (state.js: STORE_KEY) and is marked as a
   demo, so it never touches a real run or the evaluation.
   Loaded right after the content files, before the app scripts.
   ========================================================================= */
(function () {
  "use strict";
  if (!/[?&]preview\b/.test(location.search)) return;
  window.IMOAH_PREVIEW = true;
  var found = false;
  try {
    var draft = JSON.parse(localStorage.getItem("imoah-editor-draft") || "null");
    if (draft && Array.isArray(draft.modules) && draft.modules.length) { window.CONTENT.modules = draft.modules; found = true; }
  } catch (e) {}

  document.addEventListener("DOMContentLoaded", function () {
    var bar = document.createElement("div");
    bar.className = "preview-bar";
    bar.innerHTML = "<b>Preview</b><span>" + (found
      ? "Unpublished changes from the module editor – only you see them, in this browser."
      : "No unpublished changes found – this shows the published modules.") + "</span>" +
      '<a href="editor.html">Back to the editor</a>';
    document.body.insertBefore(bar, document.body.firstChild);
  });
})();
