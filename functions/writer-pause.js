'use strict';

// The same operator-owned document used by the client rules. Read it for
// each new writer so a flag change does not wait for cached instances.
async function writerPaused(db) {
  const snapshot = await db.collection('app').doc('writerPause').get();
  return snapshot.exists && snapshot.data()?.paused === true;
}

module.exports = { writerPaused };
