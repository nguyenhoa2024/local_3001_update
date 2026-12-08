/**
 * PM2 ecosystem — bản cho Ubuntu/Linux (bản Windows là ../../ecosystem.config.js).
 *
 *   pm2 start deploy/ubuntu/ecosystem.config.js && pm2 save
 *
 * - sever-config (cổng 3001) tự spawn name-service/generator.js (cổng 9124, 127.0.0.1).
 * - Server gọi `python` để chạy image_fetcher.py / pinterest_scraper.py → đặt .venv/bin
 *   lên đầu PATH để `python` trỏ vào venv đã cài requests/Pillow/selenium.
 * - chitieu-bot chỉ được khai báo khi đã có chitieu_bot/token_chitieu.txt
 *   (thiếu token thì bot crash → PM2 restart vô hạn).
 */
const fs = require('fs');
const path = require('path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const VENV_BIN = path.join(APP_DIR, '.venv', 'bin');
const PY = fs.existsSync(path.join(VENV_BIN, 'python')) ? path.join(VENV_BIN, 'python') : 'python3';
const ENV = { PATH: `${VENV_BIN}:${process.env.PATH || '/usr/local/bin:/usr/bin:/bin'}` };

const apps = [
  {
    name: 'sever-config',
    cwd: APP_DIR,
    script: 'sever-config.js',
    exec_mode: 'fork',
    instances: 1,
    autorestart: true,
    max_memory_restart: '300M',
    env: ENV,
  },
];

if (fs.existsSync(path.join(APP_DIR, 'chitieu_bot', 'token_chitieu.txt'))) {
  apps.push({
    name: 'chitieu-bot',
    cwd: APP_DIR,
    script: 'chitieu_bot/bot.py',
    interpreter: PY,
    interpreter_args: '-u',
    autorestart: true,
    env: ENV,
  });
}

module.exports = { apps };
