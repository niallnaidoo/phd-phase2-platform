// Words ethics will set (consent, ethics reference, contact, payment form). They live in content/study-text.json.
import TEXT from '../content/study-text.json' with { type: 'json' };

export const STUDY_TEXT = TEXT;
export const PAYMENT_FIELDS = TEXT.payment.fields;
// Consent sections for one person. vars: { base, baseStudents, minutes } as display strings; flags: which 'when' sections apply.
export function consentFor(vars, flags = {}) {
  return TEXT.consent.filter((s) => !s.when || flags[s.when]).map((s) => [s.h, s.p.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')]);
}
// Checks payment details the same way in the page and on the server. Returns { fields } or { error, field }.
export function checkPayment(input) {
  const out = {};
  for (const f of PAYMENT_FIELDS) {
    let v = String(input[f.id] ?? '').trim();
    if (f.kind === 'digits') v = v.replace(/[\s-]/g, '');
    if (!v) { if (f.required) return { error: `Please fill in ${f.label.toLowerCase()}.`, field: f.id }; continue; }
    if (f.max && v.length > f.max) return { error: `${f.label} is too long.`, field: f.id };
    if (f.kind === 'digits' && (!/^\d+$/.test(v) || v.length < (f.min || 1))) return { error: `${f.label} should be ${f.min === f.max ? f.min : `${f.min} to ${f.max}`} digits.`, field: f.id };
    if (f.kind === 'choice' && !f.options.includes(v)) return { error: `Please choose ${f.label.toLowerCase()}.`, field: f.id };
    if (f.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { error: 'That email address does not look right.', field: f.id };
    out[f.id] = v;
  }
  return { fields: out };
}
