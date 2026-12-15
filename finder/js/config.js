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
