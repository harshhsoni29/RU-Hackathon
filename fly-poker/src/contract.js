/**
 * Public API for the Hold'em table. UI and simulation code should import this
 * module and not reach into poker/ or brains/.
 *
 * Default flies (classic six): Vera, Buzz, Nib, Callie, Mani, Soni.
 * FLY_CATALOG is larger; pickLineup() seats a varied six each session.
 * The dealer is Chip, a beetle, and is not a seated player.
 *
 * createTable(config?) merges style numbers as defaults <- config/styles.json <- config.styles.
 * Pass config.flies to seat a custom roster (length must match the table).
 * dealHand(table) deals or, if fewer than two players have chips, leaves the table between hands.
 * step(table) returns the action just taken, or null between hands.
 * The action that ends a hand has handEnded and learningApplied set; the next step returns null.
 * getFlyInspection reads the live actor's decision without changing the table.
 * Learning runs inside the hand-ending step and is not exported.
 * table.seq counts dealHand and step ticks. snapshotTable / hashTable fingerprint
 * the live hand. fastForward(table, seq) and replayTable(config, seq) rebuild a
 * table so a late joiner can catch up. Pass config.styles = sharedStyles(flies) so
 * Node and the browser share the same numbers: Node otherwise overlays config/styles.json.
 * Optional config.button (seat of the first button) and config.handNumber (first hand number).
 */

export { FLIES, FLY_CATALOG, DEALER, DEFAULT_STYLES } from './brains/styles.js';
export { pickLineup, LINEUP_SIZE } from './brains/roster.js';
export {
  createTable,
  dealHand,
  step,
  refillStacks,
  getPublicState,
  getFlyInspection,
  snapshotTable,
  hashTable,
  fastForward,
  replayTable,
  sharedStyles,
} from './table.js';
