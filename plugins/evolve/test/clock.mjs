// Loaded into every script a play runs (`--import`): sets its clock ahead by as much time as the play
// says has passed. The scripts themselves know nothing of it.
const ahead = Number(process.env.PLAY_AHEAD_MS) || 0;
if (ahead > 0) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...args) {
      if (args.length > 0) super(...args);
      else super(Real.now() + ahead);
    }
    static now() {
      return Real.now() + ahead;
    }
  };
}
