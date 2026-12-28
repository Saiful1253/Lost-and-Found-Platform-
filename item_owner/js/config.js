/* LostLink Item Owner panel configuration.
 * Shares the same scripts as the finder panel; only these values differ. */
window.LL_PANEL = {
  role: 'item_owner',
  roleLabel: 'Item Owner',
  panelLabel: 'Item Owner',
  tokenKey: 'lostlink_owner_token',
  userKey: 'lostlink_owner_user',
  itemKind: 'lost',             // lost_reports table / /items/lost API
  dateField: 'date_lost',
  postPage: 'post-lost.html',
  postLabel: 'Report a lost item',
  myPage: 'lost-reports.html',
  myLabel: 'My lost reports',
  dashboardPage: 'dashboard.html',
  claimsPage: 'claims.html',
  claimsLabel: 'My claims'
};

/* Cross-panel origins: local dev ports vs deployed Vercel URLs. */
window.LL_PANELS = (function () {
  var isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  return isLocal ? {
    admin: 'http://localhost:5500',
    finder: 'http://localhost:5501',
    item_owner: 'http://localhost:5502'
  } : {
    admin: 'https://lostlink-admin-lilac.vercel.app',
    finder: 'https://lostlink-finder.vercel.app',
    item_owner: 'https://lostlink-item-owner.vercel.app'
  };
})();
