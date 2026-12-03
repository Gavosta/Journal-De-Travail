import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use((req, res, next) => {
  const blocked = ['/server.js', '/package.json', '/package-lock.json', '/bun.lock'];
  if (blocked.includes(req.path) || req.path.startsWith('/.github') || req.path.startsWith('/scripts')) {
    return res.status(404).end();
  }
  next();
});

app.get('/config.js', (req, res, next) => {
  const envClientId = process.env.GOOGLE_CLIENT_ID;
  const envRepo = process.env.GITHUB_REPO;
  if (envClientId || envRepo) {
    res.type('application/javascript');
    const cid = envClientId || 'COLLE_TON_IDENTIFIANT_CLIENT_ICI';
    const repo = envRepo || 'Gavosta/Journal-De-Travail';
    return res.send(
      `window.GOOGLE_CLIENT_ID = ${JSON.stringify(cid)};\nwindow.GITHUB_REPO = ${JSON.stringify(repo)};\n`
    );
  }
  next();
});

app.use('/.well-known', express.static(path.join(__dirname, '.well-known'), { dotfiles: 'allow' }));
app.use(express.static(__dirname));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});
