const app = require('../backend/src/app');
const { query } = require('../backend/src/config/db');
const { ensureFoundVisibilitySetup, archiveExpiredFoundItems } = require('../backend/src/utils/foundVisibility');

let ready;
function init() {
  if (!ready) {
    ready = (async () => {
      await query('SELECT 1');
      await ensureFoundVisibilitySetup();
      await archiveExpiredFoundItems().catch(() => {});
    })().catch((err) => {
      ready = null;
      console.error('[Serverless DB init error]', err.message);
    });
  }
  return ready;
}

module.exports = async (req, res) => {
  init().catch(() => {});
  return app(req, res);
};
