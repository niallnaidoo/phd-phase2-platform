// Console users, run on the server itself:
//   npm run users -- add <name> <assistant|researcher|supervisor>   asks for a password (not shown as you type)
//   npm run users -- remove <name>
//   npm run users -- list
// Passwords are kept only as salted scrypt hashes in study.db. Use names, not email addresses.
import { createInterface } from 'node:readline';
import { openStore, ROLES } from './store.mjs';

const [cmd, name, role] = process.argv.slice(2);
const store = openStore();
const hidden = (q) => new Promise((ok) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
  rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); ok(a); });
});
try {
  if (cmd === 'add' && name && ROLES.includes(role)) {
    const a = await hidden(`Password for ${name}: `), b = await hidden('Again: ');
    if (a !== b) throw new Error('The two passwords differ.');
    store.addUser(name, role, a); store.audit('server', 'console user set', `${name}, ${role}`);
    console.log(`${name} can now sign in as ${role}.`);
  } else if (cmd === 'remove' && name) { console.log(store.removeUser(name) ? `${name} removed.` : 'No such user.'); store.audit('server', 'console user removed', name); }
  else if (cmd === 'list') for (const u of store.users()) console.log(`${u.name}  ${u.role}`);
  else console.log(`Use: npm run users -- add <name> <${ROLES.join('|')}>  |  remove <name>  |  list`);
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { store.close(); }
