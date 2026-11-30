// pm2 config (Windows and Linux):
//   pm2 start deploy/ecosystem.config.cjs   (from apps/collector)
//   pm2 save
const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'cars-collector',
      cwd: path.join(__dirname, '..'),
      script: 'src/main.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx',
      autorestart: true,
      restart_delay: 30_000,
      max_memory_restart: '300M',
      // The collector keeps its own rotating log in logs/collector.log.
      env: { LOG_STDOUT: '0' },
    },
  ],
};
