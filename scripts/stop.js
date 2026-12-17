const { execSync } = require('child_process');

const ports = [5000, 5500, 5501, 5502];

for (const port of ports) {
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        `powershell -NoProfile -Command "$c=Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue; if($c){ $c.OwningProcess | Select-Object -Unique }"`,
        { encoding: 'utf8' }
      ).trim();
      const pids = out ? out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
      if (pids.length === 0) {
        console.log(`[off] ${port} already free`);
        continue;
      }
      for (const pid of pids) {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
        console.log(`[off] ${port} stopped (pid ${pid})`);
      }
    } else {
      const pids = execSync(`lsof -ti tcp:${port} || true`, { encoding: 'utf8' }).trim();
      if (!pids) {
        console.log(`[off] ${port} already free`);
        continue;
      }
      execSync(`kill -9 ${pids.split(/\s+/).join(' ')}`);
      console.log(`[off] ${port} stopped`);
    }
  } catch {
    console.log(`[off] ${port} already free`);
  }
}
