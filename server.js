import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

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

app.use(express.json({ limit: '25mb' }));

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

  const { fileBase64, imageBase64, mimeType, textContent, mode, currentDate, items } = req.body || {};
  const rawMedia = (typeof fileBase64 === 'string' && fileBase64.trim()) ? fileBase64 : imageBase64;
  const hasMedia = typeof rawMedia === 'string' && rawMedia.trim().length > 0;
  const hasText = typeof textContent === 'string' && textContent.trim().length > 0;
  const hasItems = mode === 'organize' && Array.isArray(items) && items.length > 0;

  if (!hasMedia && !hasText && !hasItems) {
    return res.status(400).json({ error: 'Aucun document, image, texte ou opération fourni pour analyse.' });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    async function generateWithFallback(params) {
      const attempts = [
        { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW, delayMs: 800 },
        { model: 'gemini-3.1-flash-lite', thinking: null, delayMs: 1600 },
        { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW, delayMs: 0 }
      ];
      let lastErr;
      for (let i = 0; i < attempts.length; i++) {
        const cur = attempts[i];
        try {
          const cfg = { ...(params.config || {}) };
          if (cur.thinking) cfg.thinkingConfig = { thinkingLevel: cur.thinking };
          return await ai.models.generateContent({ ...params, model: cur.model, config: cfg });
        } catch (err) {
          lastErr = err;
          const st = Number(err?.status) || Number(err?.statusCode) || 0;
          const txt = String(err?.message || '');
          const transient = st === 503 || st === 429 || /UNAVAILABLE|high demand|overloaded|try again/i.test(txt);
          if (!transient || i === attempts.length - 1) throw err;
          if (cur.delayMs) await new Promise((r) => setTimeout(r, cur.delayMs));
        }
      }
      throw lastErr;
    }

    if (hasItems) {
      const compactItems = items.slice(0, 120).map((it) => ({
        id: String(it.id || ''),
        label: String(it.label || it.n || '').slice(0, 80),
        amount: Number(it.amount || it.a) || 0,
        category: String(it.category || it.c || 'Autre')
      }));

      const orgPrompt = [
        "Tu es un assistant comptable chargé d'organiser les dépenses personnelles dans les bonnes catégories.",
        `Catégories autorisées STRICTEMENT : ${EXPENSE_CATEGORIES.join(', ')}.`,
        "Règles :",
        "- Classe les cafés, restaurants, fast-food, bars, bistros, livraisons de repas (Tim Hortons, McDonald's, Starbucks, St-Hubert, Subway, Uber Eats, DoorDash...) dans 'Restaurant'.",
        "- Classe les épiceries, supermarchés, boucheries, boulangeries de quartier dans 'Alimentation'.",
        "- Classe essence, transport en commun, taxi, Uber, garage, stationnement dans 'Transport'.",
        "- Classe hydro, téléphone, internet, assurances dans 'Factures'.",
        "- Classe loyer, hypothèque, quincaillerie/meubles dans 'Logement'.",
        "- Classe pharmacie, dentiste, clinique dans 'Santé'.",
        "- Classe cinéma, abonnements streaming, gym, SAQ, sorties dans 'Loisirs'.",
        "- Nettoie brièvement cleanLabel uniquement si le libellé contient du bruit technique bancaire, sinon garde-le clair.",
        `Opérations à classer : ${JSON.stringify(compactItems)}`
      ].join('\n');

      const orgResp = await generateWithFallback({
        contents: orgPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              updates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING, enum: EXPENSE_CATEGORIES },
                    cleanLabel: { type: Type.STRING }
                  },
                  required: ['id', 'category']
                }
              }
            },
            required: ['updates']
          }
        }
      });

      const orgParsed = JSON.parse(orgResp.text || '{"updates":[]}');
      const updates = (Array.isArray(orgParsed.updates) ? orgParsed.updates : [])
        .filter((u) => u && u.id && EXPENSE_CATEGORIES.includes(u.category))
        .map((u) => ({
          id: String(u.id),
          category: u.category,
          cleanLabel: u.cleanLabel ? String(u.cleanLabel).trim().slice(0, 80) : ''
        }));
      return res.json({ updates });
    }

    const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(currentDate || ''))
      ? String(currentDate)
      : new Date().toISOString().slice(0, 10);

    const prompt = [
      "Tu es un assistant comptable précis spécialisé dans l'analyse de relevés bancaires (PDF multi-pages, captures d'écran de journée/semaine, texte/CSV/OFX), de reçus/factures/billets Interac, de CHÈQUES et de FICHES / DÉPÔTS DE PAIE (PDF ou image).",
      `Date de référence actuelle : ${refDate}. Mode demandé : ${mode || 'auto'}.`,
      "Règles strictes :",
      "1. Si mode === 'income' OU si le document (image ou PDF) est un CHÈQUE, une FICHE DE PAIE, un TALON DE PAIE ou un AVIS DE DÉPÔT DIRECT : force TOUJOURS type = 'r' et category = 'Revenu' (docType = 'cheque' ou 'pay_deposit').",
      "   - Sur un CHÈQUE : extrais le montant total du chèque (en chiffres ou en lettres), la date du chèque et le nom de l'émetteur (ex: 'Chèque — Nom').",
      "   - Sur une FICHE / TALON DE PAIE / AVIS DE DÉPÔT DIRECT (PDF ou photo) : extrais STRICTEMENT le montant NET versé/déposé ('Salaire net', 'Paie nette', 'Net à payer', 'Net Pay', 'Dépôt direct', 'Montant déposé'), jamais le salaire brut ni les déductions d'impôt/RRQ/AE, avec la date de paie et le nom de l'employeur (ex: 'Dépôt de paie — Employeur').",
      "2. Si c'est un REÇU de caisse, facture ou RELEVÉ DE TRANSACTION Interac/Carte d'un achat (ex: restaurant, café, dépanneur, épicerie, station-service) : retourne UNE transaction (docType = 'receipt') avec le TOTAL payé (ex: TOTAL CAD $, DÉBIT $, ACHAT), la DATE indiquée et le nom du commerçant en haut du reçu (ignore les publicités ou promotions imprimées en bas du reçu). Ne retourne JAMAIS un tableau vide si un montant et un commerçant sont lisibles.",
      "3. Si c'est un RELEVÉ BANCAIRE PDF (même sur plusieurs pages) ou une CAPTURE D'ÉCRAN bancaire (jour, semaine ou mois), extrais CHAQUE ligne de transaction visible sur toutes les pages (docType = 'statement') sans inclure les lignes d'en-tête, de solde initial/final ni de solde courant.",
      "4. Format de date : strictement YYYY-MM-DD. Si l'année est absente, déduis l'année cohérente par rapport à la date de référence.",
      "5. type : 'd' pour dépense/débit/achat/retrait, 'r' pour revenu/chèque reçu/fiche de paie/dépôt de paie/virement reçu/remboursement.",
      "6. amount : nombre positif décimal (> 0) sans symbole monétaire ni signe négatif.",
      "7. category : pour type 'r', utilise 'Revenu'. Pour type 'd', choisis STRICTEMENT l'une de ces catégories : Logement, Alimentation, Restaurant, Transport, Factures, Santé, Loisirs, Autre. Utilise 'Restaurant' pour restaurants, cafés, fast-food, bars, bistros, livraisons de repas (Tim Hortons, McDonald's, Starbucks, St-Hubert, Subway, Uber Eats, DoorDash, etc.). Utilise 'Alimentation' pour les épiceries, supermarchés et dépanneurs (IGA, Metro, Maxi, Provigo, Super C, Costco, Adonis, Dépanneur, etc.).",
      "8. label : nom court et propre du commerçant, employeur, émetteur ou libellé (max 80 caractères).",
      "9. summary : court résumé en français du document analysé."
    ].join('\n');

    const parts = [{ text: prompt }];
    if (hasMedia) {
      const dataUrlMatch = rawMedia.match(/^data:([^;]+);base64,/i);
      const inferredMime = dataUrlMatch ? dataUrlMatch[1] : '';
      const cleanB64 = rawMedia.replace(/^data:[^;]+;base64,/i, '');
      const candMime = String(mimeType || inferredMime || 'image/jpeg').toLowerCase();
      const safeMime = /^(application\/pdf|image\/(jpeg|jpg|png|webp|gif|heic|heif))$/i.test(candMime)
        ? (candMime === 'image/jpg' ? 'image/jpeg' : candMime)
        : 'image/jpeg';
      parts.push({ inlineData: { data: cleanB64, mimeType: safeMime } });
    }
    if (hasText) {
      parts.push({ text: `Contenu texte du relevé :\n${textContent.slice(0, 40000)}` });
    }

    const response = await generateWithFallback({
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            docType: {
              type: Type.STRING,
              enum: ['receipt', 'statement', 'cheque', 'pay_deposit', 'unknown']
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
    const forceIncome = mode === 'income';
    const normalized = txs
      .map((item) => {
        const amt = Math.round((Number(item.amount) || 0) * 100) / 100;
        if (!(amt > 0)) return null;
        const type = forceIncome || item.type === 'r' ? 'r' : 'd';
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
    let msg = err?.message || 'Erreur lors de l’analyse du document.';
    try {
      const parsedErr = JSON.parse(msg);
      if (parsedErr?.error?.message) msg = parsedErr.error.message;
    } catch (_) {}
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

