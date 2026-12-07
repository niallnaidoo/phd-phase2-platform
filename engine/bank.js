// What the on-screen bank may show. Pure. It never uses the hidden rating: that part stays sealed until the end.
import { PAY } from './config.js';
import { blockBases, taskTerms } from './reward.js';

export function bankView(design, study, arm, stratum, choices) {
  const bases = blockBases(design, study, 'unrewarded', stratum);   // the same in both arms, so the bank cannot tell them apart
  const n = study.perCell * 2, done = {}; let bonus = 0, last = null;
  for (const c of choices) {
    if (c.check) { last = { tr: 0, cost: 0, share: 0, net: 0, paid: false }; continue; }
    const k = (done[c.weight] = (done[c.weight] || 0) + 1), t = taskTerms(design.profiles[c.profileId], c.weight, 'unrewarded', PAY[stratum].scale);
    const share = Math.round(bases[c.weight] * k / n) - Math.round(bases[c.weight] * (k - 1) / n);
    last = { tr: t.tr, cost: t.cost, share, net: t.tr + t.cost + (t.bonus || 0) + share, paid: true }; bonus += last.net;
  }
  const paid = choices.filter((c) => !c.check).length;
  return { fixed: PAY[stratum].base, bonus, total: PAY[stratum].base + bonus, last, paid, sealed: arm === 'rewarded' ? paid : 0 };
}
