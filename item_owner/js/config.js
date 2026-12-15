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
