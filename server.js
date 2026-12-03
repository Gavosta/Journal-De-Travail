import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

const EXPENSE_CATEGORIES = [
  'Logement',
  'Alimentation',
  'Restaurant',
  'Transport',
  'Factures',
  'Santé',
  'Loisirs',
  'Autre'
];

app.use(express.json({ limit: '15mb' }));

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

app.post('/api/analyze-finance', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "Analyse IA serveur non configurée (GEMINI_API_KEY manquant)."
    });
  }

  const { imageBase64, mimeType, textContent, mode, currentDate } = req.body || {};
  const hasImage = typeof imageBase64 === 'string' && imageBase64.trim().length > 0;
  const hasText = typeof textContent === 'string' && textContent.trim().length > 0;

  if (!hasImage && !hasText) {
    return res.status(400).json({ error: 'Aucune image ou texte fourni pour analyse.' });
  }

  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(currentDate || ''))
    ? String(currentDate)
    : new Date().toISOString().slice(0, 10);

  const prompt = [
    "Tu es un assistant comptable précis spécialisé dans l'analyse de relevés bancaires (captures d'écran de journée ou semaine, texte/CSV/OFX) et de reçus/factures (restaurants, épiceries, stations-service, pharmacies, commerces).",
    `Date de référence actuelle : ${refDate}. Mode demandé : ${mode || 'auto'}.`,
    "Règles strictes :",
    "1. Si c'est un REÇU de caisse / facture d'un seul achat (ex: restaurant, café, épicerie, dépanneur, station-service), retourne généralement UNE transaction correspondant au TOTAL payé TTC (incluant taxes et pourboire si indiqué), sauf si le document montre clairement plusieurs paiements distincts.",
    "2. Si c'est une CAPTURE D'ÉCRAN ou un RELEVÉ BANCAIRE (jour, semaine ou mois), extrais CHAQUE ligne de transaction visible sans inventer de lignes ni inclure les lignes de solde/en-tête.",
    "3. Format de date : strictement YYYY-MM-DD. Si l'année est absente, déduis l'année cohérente par rapport à la date de référence.",
    "4. type : 'd' pour dépense/débit/achat/retrait, 'r' pour revenu/dépôt/virement reçu/remboursement/paie.",
    "5. amount : nombre positif décimal (> 0) sans symbole monétaire ni signe négatif.",
    "6. category : pour type 'r', utilise 'Revenu'. Pour type 'd', choisis STRICTEMENT l'une de ces catégories : Logement, Alimentation, Restaurant, Transport, Factures, Santé, Loisirs, Autre. Utilise 'Restaurant' pour restaurants, cafés, fast-food, bars, bistros, livraisons de repas (Tim Hortons, McDonald's, Starbucks, St-Hubert, Subway, Uber Eats, DoorDash, etc.). Utilise 'Alimentation' pour les épiceries et supermarchés (IGA, Metro, Maxi, Provigo, Super C, Costco, Adonis, etc.).",
    "7. label : nom court et propre du commerçant ou libellé (max 80 caractères).",
    "8. summary : court résumé en français du document analysé."
  ].join('\n');

  const parts = [{ text: prompt }];
  if (hasImage) {
    const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
    const safeMime = /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i.test(String(mimeType || ''))
      ? String(mimeType).toLowerCase()
      : 'image/jpeg';
    parts.push({ inlineData: { data: cleanB64, mimeType: safeMime } });
  }
  if (hasText) {
    parts.push({ text: `Contenu texte du relevé :\n${textContent.slice(0, 40000)}` });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            docType: {
              type: Type.STRING,
              enum: ['receipt', 'statement', 'unknown']
            },
            summary: { type: Type.STRING },
            transactions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING },
                  type: { type: Type.STRING, enum: ['d', 'r'] },
                  amount: { type: Type.NUMBER },
                  category: {
                    type: Type.STRING,
                    enum: [...EXPENSE_CATEGORIES, 'Revenu']
                  },
                  label: { type: Type.STRING }
                },
                required: ['date', 'type', 'amount', 'category', 'label']
              }
            }
          },
          required: ['docType', 'summary', 'transactions']
        }
      }
    });

    const rawText = response.text;
    if (!rawText) {
      return res.status(502).json({ error: 'Réponse vide du service d’analyse.' });
    }

    const parsed = JSON.parse(rawText);
    const txs = Array.isArray(parsed.transactions) ? parsed.transactions : [];
    const normalized = txs
      .map((item) => {
        const amt = Math.round((Number(item.amount) || 0) * 100) / 100;
        if (!(amt > 0)) return null;
        const type = item.type === 'r' ? 'r' : 'd';
        const dStr = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) ? String(item.date) : refDate;
        let cat = String(item.category || 'Autre');
        if (type === 'r') cat = 'Revenu';
        else if (!EXPENSE_CATEGORIES.includes(cat)) cat = 'Autre';
        const label = String(item.label || cat).trim().slice(0, 80);
        return { date: dStr, type, amount: amt, category: cat, label };
      })
      .filter(Boolean);

    return res.json({
      docType: parsed.docType || 'unknown',
      summary: String(parsed.summary || '').slice(0, 200),
      transactions: normalized
    });
  } catch (err) {
    const status = Number(err?.status) || Number(err?.statusCode) || 500;
    const msg = err?.message || 'Erreur lors de l’analyse du document.';
    console.error('analyze-finance error:', status, msg);
    return res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
  }
});

app.use('/.well-known', express.static(path.join(__dirname, '.well-known'), { dotfiles: 'allow' }));
app.use(express.static(__dirname));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});

