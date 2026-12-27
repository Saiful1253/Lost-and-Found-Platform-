const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const procs = [];

const services = [
  { name: 'backend',    cmd: 'npm',  args: ['run', 'start'], cwd: path.join(root, 'backend'),    url: 'http://localhost:5000 (API: /api/v1)' },
  { name: 'admin',      cmd: 'node', args: ['server.js'],    cwd: path.join(root, 'admin'),      url: 'http://localhost:5500' },
  { name: 'finder',     cmd: 'node', args: ['server.js'],    cwd: path.join(root, 'finder'),     url: 'http://localhost:5501' },
  { name: 'item-owner', cmd: 'node', args: ['server.js'],    cwd: path.join(root, 'item_owner'), url: 'http://localhost:5502' },
];

let stopping = false;

function run(svc) {
  const p = spawn(svc.cmd, svc.args, { cwd: svc.cwd, stdio: 'pipe', shell: process.platform === 'win32' });
  procs.push(p);
  const prefix = '[' + svc.name + ']';
  p.stdout.on('data', (d) => process.stdout.write(prefix + ' ' + d.toString()));
  p.stderr.on('data', (d) => process.stderr.write(prefix + ' ' + d.toString()));
  p.on('exit', (code) => {
    console.log(prefix + ' exited with code ' + code);
    if (!stopping) {
      console.log(prefix + ' restarting in 1.5s...');
      setTimeout(() => {
        if (!stopping) run(svc);
      }, 1500);
    }
  });
  return p;
}

console.log('Starting LostLink project...\n');
for (const svc of services) run(svc);

console.log('LostLink is running:');
for (const svc of services) console.log(`  - ${svc.name.padEnd(10)} ${svc.url}`);
console.log('\nPress Ctrl+C to stop all services.\n');

function shutdown() {
  stopping = true;
  for (const p of procs) {
    try { p.kill(); } catch (_) {}
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
