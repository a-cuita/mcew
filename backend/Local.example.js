// Copy to Local.js (kept out of GitHub) and fill in. Local.js is pushed to the Apps Script project only.
var LOCAL = {
  TRACKER_SHEET_ID: 'the tracker Sheet id',          // read only: the docket's public columns
  ADMIN_EMAILS: ['owner@example.org'],               // these accounts can hide comments
  SITE_URL: 'https://a-cuita.github.io/mcew/',
  PREVIEW_URL: '',                                   // the dev link with ?p=preview: a case's emails, for a subscription made in the preview, link back to it
  SEND_FROM: 'sender@example.org',                    // one of the owner's Gmail "Send mail as" addresses; codes go out from it
  COMMUNITY_SHEET_ID: '',                             // the community Sheet, when it wasn't made by setup() here (the move to HABO)
  DOCS_FOLDER_ID: ''                                  // "MCEW Documents" in the owner's Drive: the site makes its folders inside
};
