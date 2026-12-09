const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const procs = [];
function run(name, cmd, args, cwd) {
  const p = spawn(cmd, args, { cwd, stdio: 'pipe', shell: process.platform === 'win32' });
  procs.push(p);
  const prefix = '[' + name + ']';
  p.stdout.on('data', d => process.stdout.write(prefix + ' ' + d.toString()));
  p.stderr.on('data', d => process.stderr.write(prefix + ' ' + d.toString()));
  p.on('exit', (code) => {
    console.log(prefix + ' exited with code ' + code);
  });
  return p;
}

run('backend', 'npm', ['run', 'start'], path.join(root, 'backend'));
run('admin', 'node', ['server.js'], path.join(root, 'admin'));

console.log('Dev servers starting...');
console.log('Backend: http://localhost:5000');
console.log('Admin:   http://localhost:5500/index.html');

function shutdown() {
  for (const p of procs) {
    try { p.kill(); } catch (_) {}
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
