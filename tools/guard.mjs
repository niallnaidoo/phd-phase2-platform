// Participant build guard (6 Dec). Ratings and ticks are offered only after Lock in, so they cannot change the choice
// they follow. The participant build refuses settings that would show them while choosing.
export function participantGuard(s) {
  const bad = [s.toolsBefore && 'toolsBefore', s.toolsOnOpen && 'toolsOnOpen', s.pilot?.tools && 'pilot.tools'].filter(Boolean);
  if (bad.length) throw new Error(`participant build refused: ${bad.join(', ')} would show ratings or ticks before Lock in. Set to false in settings.json.`);
  // Retired switches (final pass, 6 Dec): kept in the code, but the participant build refuses to ship with any of them on.
  const retired = ['payPerProfile', 'trCue', 'moneyAttr', 'instrumentTest'].filter((k) => s[k]).concat(s.pilot?.money ? ['pilot.money'] : [], s.pilot?.split ? ['pilot.split (the stripped, lean version)'] : []);
  if (retired.length) throw new Error(`participant build refused: ${retired.join(', ')} ${retired.length > 1 ? 'are' : 'is'} retired (6 Dec) and must stay false in settings.json.`);
  if ((s.bankMode ?? 'agreement') !== 'agreement') throw new Error(`participant build refused: bankMode "${s.bankMode}" is retired (6 Dec). Only "agreement" may ship; set bankMode to "agreement" in settings.json.`);
  if (s.budgetScope === 'profile') throw new Error('participant build refused: budgetScope "profile" (a budget per technology) is retired (6 Dec). Set budgetScope to "pair".');
  for (const k of ['ratingSplit', 'vizSplit']) if (!['off', 'pilot', 'main'].includes(s[k] ?? 'pilot')) throw new Error(`participant build refused: ${k} must be off, pilot or main (is ${s[k]}).`);
  return true;
}
// Settings for email sign-in, the risk item and the outcome lock (10 Dec). npm run check runs this through the build.
export function settingsGuard(s) {
  const bad = [];
  if (!['link', 'otp'].includes(s.auth ?? 'link')) bad.push(`auth must be "link" or "otp" (is ${s.auth})`);
  if ((s.auth ?? 'link') === 'otp' && !['log', 'ses'].includes(s.mail?.transport)) bad.push('auth is "otp" but mail.transport is not set to "ses" or "log": nobody could get a sign-in code');
  if (s.mail?.transport != null && !['log', 'ses'].includes(s.mail.transport)) bad.push(`mail.transport must be "ses" or "log" (is ${s.mail.transport})`);
  if (s.riskItem != null && typeof s.riskItem !== 'boolean') bad.push('riskItem must be true or false');
  const L = s.outcomeLock; if (L != null && typeof L !== 'boolean' && !(typeof L === 'object' && ['main', 'pilot'].every((k) => L[k] == null || typeof L[k] === 'boolean'))) bad.push('outcomeLock must be true, false, or { "main": true/false, "pilot": true/false }');
  if (!['after_close', 'immediate'].includes(s.debriefRelease ?? 'after_close')) bad.push(`debriefRelease must be "after_close" or "immediate" (is ${s.debriefRelease})`);
  if ((s.auth ?? 'link') === 'otp' && !Number.isFinite(Date.parse(s.identity?.retentionDate || ''))) bad.push('auth is "otp" but identity.retentionDate is not a date');
  if (bad.length) throw new Error('settings.json refused:\n  - ' + bad.join('\n  - '));
  return true;
}
