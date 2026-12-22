'use strict';

// Give the test process two known, synthetic blocked values. No real PINs are
// needed. The service still uses its own validation, setup and denial paths.
// loadIndex evicts its server modules between cases, so cover every fresh load.
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const path = require('node:path');
const moduleUrl = pathToFileURL(path.resolve(__dirname, '../member-auth.js')).href;
const retired = Object.freeze(['836492', '475293']);
const fixtures = retired.map(pin => createHash('sha256').update(pin).digest('hex'));

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== moduleUrl) return loaded;
    // Only extend the denylist. Production code and data remain unchanged.
    const fixture = `\nfor (const entry of ${JSON.stringify(fixtures)}) RETIRED_PIN_DIGESTS.add(entry);\n`;
    return { ...loaded, source: String(loaded.source) + fixture };
  }
});
module.exports = retired;
