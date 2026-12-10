// Email (10 Dec). One interface, two ways to send:
//   ses   Amazon Simple Email Service, on the AWS server. Region and sender come from the environment
//         (PHASE2_SES_REGION, PHASE2_MAIL_FROM). No keys are kept in the code or the repository: the server's
//         instance role gives short-lived credentials, read from the instance metadata service. AWS_ACCESS_KEY_ID and
//         AWS_SECRET_ACCESS_KEY in the environment are used instead only if set.
//   log   writes each message to a file in the data folder (development and tests). Nothing leaves the computer.
//
// send({ to, template, vars }) returns { status: 'sent' | 'failed', id, error }.
import { appendFileSync, readFileSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { join } from 'node:path';

export const EMAIL_TEXT = JSON.parse(readFileSync(new URL('../content/email-text.json', import.meta.url), 'utf8'));
export const TEMPLATES = ['invitation', 'reminder', 'code', 'completion', 'debrief'];

// Fills {name} slots. Values are plain text; the message is sent as plain text only, so nothing can be injected as HTML.
export function compose(template, vars = {}) {
  const t = EMAIL_TEXT[template]; if (!t) throw new Error('No email template ' + template);
  const fill = (s) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? EMAIL_TEXT.common?.[k] ?? m));
  return { subject: fill(t.subject).replace(/[\r\n]+/g, ' '), text: fill([...t.body, '', ...(EMAIL_TEXT.common?.footer || [])].join('\n')) };
}

const sha = (s) => createHash('sha256').update(s).digest('hex');
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
// AWS Signature Version 4 for one JSON POST.
export function signV4({ method = 'POST', host, path, body, region, service, creds, now = new Date() }) {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amz.slice(0, 8);
  const headers = { 'content-type': 'application/json', host, 'x-amz-date': amz, ...(creds.token ? { 'x-amz-security-token': creds.token } : {}) };
  const names = Object.keys(headers).sort();
  const canon = [method, path, '', ...names.map((h) => `${h}:${headers[h]}`), '', names.join(';'), sha(body)].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha(canon)].join('\n');
  const kSign = [day, region, service, 'aws4_request'].reduce((k, s) => hmac(k, s), 'AWS4' + creds.secret);
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${createHmac('sha256', kSign).update(toSign).digest('hex')}`;
  delete headers.host;
  return headers;
}

// Credentials: from the environment if given, else the EC2 instance role (IMDSv2), cached until shortly before they expire.
export function roleCredentials({ env = process.env, fetchImpl = fetch } = {}) {
  let cached = null;
  return async () => {
    if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) return { id: env.AWS_ACCESS_KEY_ID, secret: env.AWS_SECRET_ACCESS_KEY, token: env.AWS_SESSION_TOKEN || '' };
    if (cached && cached.until - Date.now() > 5 * 60000) return cached;
    const base = 'http://169.254.169.254/latest';
    const tok = await (await fetchImpl(base + '/api/token', { method: 'PUT', headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '21600' }, signal: AbortSignal.timeout(2000) })).text();
    const h = { 'x-aws-ec2-metadata-token': tok };
    const role = (await (await fetchImpl(base + '/meta-data/iam/security-credentials/', { headers: h, signal: AbortSignal.timeout(2000) })).text()).split('\n')[0].trim();
    const c = await (await fetchImpl(base + '/meta-data/iam/security-credentials/' + role, { headers: h, signal: AbortSignal.timeout(2000) })).json();
    cached = { id: c.AccessKeyId, secret: c.SecretAccessKey, token: c.Token, until: Date.parse(c.Expiration) };
    return cached;
  };
}

export function makeMailer({ transport = 'log', dir = '', file = dir ? join(dir, 'mail-log.jsonl') : '', sink = null, region = '', from = '', fetchImpl = fetch, creds = null, now = () => Date.now() } = {}) {
  if (transport === 'ses' && (!region || !from)) throw new Error('Email by SES needs PHASE2_SES_REGION and PHASE2_MAIL_FROM.');
  if (!['ses', 'log'].includes(transport)) throw new Error(`Unknown mail transport "${transport}". Use ses or log.`);
  const getCreds = creds || roleCredentials({ fetchImpl });
  let n = 0;
  return {
    transport,
    async send({ to, template, vars = {} }) {
      const m = compose(template, vars);
      if (transport === 'log') {
        const id = `log-${now()}-${++n}`, rec = { id, at: new Date(now()).toISOString(), to, template, subject: m.subject, text: m.text };
        if (sink) sink.push(rec); else if (file) appendFileSync(file, JSON.stringify(rec) + '\n', { mode: 0o600 });
        // A test address that ends in .invalid always fails, so bounces can be tried without a real mail server.
        return String(to).endsWith('.invalid') ? { status: 'failed', id, error: 'undeliverable (test)' } : { status: 'sent', id };
      }
      try {
        const host = `email.${region}.amazonaws.com`, path = '/v2/email/outbound-emails';
        const body = JSON.stringify({ FromEmailAddress: from, Destination: { ToAddresses: [to] }, Content: { Simple: { Subject: { Data: m.subject, Charset: 'UTF-8' }, Body: { Text: { Data: m.text, Charset: 'UTF-8' } } } } });
        const headers = signV4({ host, path, body, region, service: 'ses', creds: await getCreds() });
        const r = await fetchImpl(`https://${host}${path}`, { method: 'POST', headers, body, signal: AbortSignal.timeout(15000) });
        const j = await r.json().catch(() => ({}));
        return r.ok ? { status: 'sent', id: j.MessageId || '' } : { status: 'failed', id: '', error: `SES ${r.status} ${j.message || j.Message || ''}`.trim() };
      } catch (e) { return { status: 'failed', id: '', error: 'SES not reached: ' + e.message }; }
    },
  };
}
