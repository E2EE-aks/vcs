const path = require('path');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const PHOTO = path.join(__dirname, 'qr.jpg');
const client = new Client({ authStrategy: new LocalAuth() });

client.on('qr', (code) => {
  console.log('WhatsApp > Linked devices se ye QR scan karo:');
  qrcode.generate(code, { small: true });
});
client.on('ready', () => console.log('Bot chalu hai.'));
client.on('auth_failure', (msg) => console.error('Login fail:', msg));
client.on('disconnected', (reason) => console.log('Disconnect ho gaya:', reason));

client.on('message', async (m) => {
  if (m.from.endsWith('@g.us') || m.from === 'status@broadcast') return;
  if (!/^qr$/i.test(m.body.trim())) return;
  try {
    await client.sendMessage(m.from, MessageMedia.fromFilePath(PHOTO));
    console.log('QR photo bhej di.');
  } catch (err) {
    console.error('Photo nahi gayi:', err.message);
  }
});

client.initialize();
