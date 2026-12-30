/** Bot bettors. Each has a taste for favourites or long shots. */
export const BOTS = Object.freeze([
  { name: 'Moth', nerve: 1.6 },
  { name: 'Gnat', nerve: 0.8 },
  { name: 'Wasp', nerve: 0.4 },
  { name: 'Tick', nerve: 1.2 },
  { name: 'Flea', nerve: 0.6 },
  { name: 'Aphid', nerve: 1.0 },
  { name: 'Midge', nerve: 0.3 },
  { name: 'Weevil', nerve: 1.4 },
  { name: 'Hornet', nerve: 0.9 },
  { name: 'Cricket', nerve: 0.5 },
  { name: 'Cicada', nerve: 1.3 },
  { name: 'Locust', nerve: 0.7 },
  { name: 'Firefly', nerve: 1.1 },
  { name: 'Mantis', nerve: 1.5 },
  { name: 'Earwig', nerve: 0.35 },
  { name: 'Mayfly', nerve: 0.85 },
  { name: 'Termite', nerve: 1.25 },
  { name: 'Ladybug', nerve: 0.65 },
  { name: 'Scarab', nerve: 1.05 },
  { name: 'Katydid', nerve: 0.45 },
  { name: 'Lacewing', nerve: 0.95 },
  { name: 'Thrips', nerve: 1.35 },
  { name: 'Grub', nerve: 0.55 },
  { name: 'Darter', nerve: 0.75 },
]);

export const botFor = (i) => BOTS[i % BOTS.length];

/** Higher nerve leans toward favourites. Bots far behind take more risk. */
export function botPick(match, botId, nerve, rand) {
  const me = match.players.find((p) => p.id === botId);
  const lean = me.boost ? nerve * (1 - me.boost) : nerve;
  const weights = match.odds.map((row) => row.chance ** lean);
  let r = rand() * weights.reduce((s, v) => s + v, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return match.odds[i].id;
  }
  return match.odds[match.odds.length - 1].id;
}

/** A bot's slip: usually near the standard stake, sometimes split over two flies. */
export function botSlip(match, botId, nerve, rand, base, cap) {
  const me = match.players.find((p) => p.id === botId);
  const k = (0.6 + rand() * 0.9) * (me.boost ? 1.3 : 1);
  const total = Math.min(cap, Math.max(5, Math.round((base * k) / 5) * 5));
  const first = botPick(match, botId, nerve, rand);
  const second = botPick(match, botId, nerve, rand);
  const part = Math.round((total * 0.4) / 5) * 5;
  if (second === first || part < 5 || rand() > 0.25) return [{ flyId: first, stake: total }];
  return [{ flyId: first, stake: total - part }, { flyId: second, stake: part }];
}
