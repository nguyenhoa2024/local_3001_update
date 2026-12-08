/**
 * PM2 ecosystem — WEB-CONFIG stack
 * --------------------------------------------------
 * Gom các service của thư mục WEB-CONFIG để khởi chạy 1 lệnh:
 *   pm2 start C:\NODEJS\WEB-CONFIG\ecosystem.config.js
 *   pm2 save
 *
 * Lưu ý:
 *   - sever-config (cổng 3001) TỰ SPAWN name-service/generator.js (cổng 9124,
 *     bind 127.0.0.1) — nên 9124 không cần khai báo riêng ở đây, chạy 3001 là nó tự lên.
 *   - chitieu-bot là bot Telegram viết bằng Python (không nghe cổng).
 */
const PY = 'C:\\Users\\PCs\\AppData\\Local\\Programs\\Python\\Python313\\python.exe';

module.exports = {
  apps: [
    {
      name: 'sever-config',
      cwd: 'C:\\NODEJS\\WEB-CONFIG',
      script: 'sever-config.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '300M',
      // Không ép NODE_ENV để giữ đúng hành vi hiện tại (LAN trực tiếp).
    },
    {
      name: 'chitieu-bot',
      cwd: 'C:\\NODEJS\\WEB-CONFIG',
      script: 'chitieu_bot/bot.py',
      interpreter: PY,
      interpreter_args: '-u',
      autorestart: true,
    },
  ],
};
