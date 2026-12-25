const { randomBytes } = require('node:crypto');

// Keep the issued TypeID out of bundle string tables. Both arrays ship with the app.
module.exports = function maskCatalogClientKey(key) {
  if (!key || !/^api_key_[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(key)) {
    throw new Error('Missing or malformed RELISTEN_MOBILE_CLIENT_KEY');
  }

  const mask = Array.from(randomBytes(key.length));
  return JSON.stringify([mask, mask.map((byte, i) => byte ^ key.charCodeAt(i))]);
};
