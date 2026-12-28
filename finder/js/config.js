/* LostLink Finder panel configuration.
 * The shared scripts (api, auth, layout, map) read these values, so the same
 * code powers both the finder and item-owner panels. */
window.LL_PANEL = {
  role: 'finder',
  roleLabel: 'Finder',
  panelLabel: 'Finder',
  tokenKey: 'lostlink_finder_token',
  userKey: 'lostlink_finder_user',
  itemKind: 'found',            // found_items table / /items/found API
  dateField: 'date_found',
  postPage: 'post-found.html',
  postLabel: 'Post found item',
  myPage: 'found-items.html',
  myLabel: 'My found posts',
  dashboardPage: 'dashboard.html',
  claimsPage: 'claims.html',
  claimsLabel: 'Claims'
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
