// Seeding-only clock shim, preloaded with `node -r ./scripts/seed-clock.js server.js`.
// Shifts the server's notion of "now" by the offset (ms) written in the file
// named by SEED_CLOCK_FILE, so scripts/seed-demo.js can replay past weeks
// through the real API (rotation uses completion timestamps). Never use this
// to run the app for real: start the server without the preload afterwards.
const fs = require('fs');

const file = process.env.SEED_CLOCK_FILE;
if (file) {
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  const offset = () => {
    try { return Number(fs.readFileSync(file, 'utf8')) || 0; } catch { return 0; }
  };
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(realNow() + offset());
      else super(...args);
    }
    static now() { return realNow() + offset(); }
  }
  global.Date = ShiftedDate;
  console.log('[seed-clock] active, offset file:', file);
}
