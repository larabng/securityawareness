/* =========================================================================
   Inside the Mind of a Hacker – general settings
   Loaded first: creates the CONTENT object the other content files fill.
   Learning format per the concept: attacker's perspective, but recognition-
   and defense-oriented. Fictional company, no real tooling.
   ========================================================================= */
window.CONTENT = {};

CONTENT.config = {
  title: "Inside the Mind of a Hacker",
  subtitle: "Cybersecurity awareness from the attacker's perspective",
  company: "TalentBridge Ltd (fictional staffing agency)",
  season: "HS26 · Round 1",
  topTeamsVisible: 3,
  teams: ["Team Firewall", "Team Patch", "Team Bitlocker", "Team Captcha", "Team Sandbox", "Team Honeypot"],

  // Module editor (editor.html): where "Publish" saves the modules – the GitHub repository
  // behind the site. The access token is entered in the editor and never stored in this file.
  editor: {
    repo: "larabng/securityawareness",
    branch: "main",
    path: "content/modules.js",
    site: "https://larabng.github.io/securityawareness/"
  }
};
