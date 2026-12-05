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
const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, 'Revenu', 'Économies'];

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
      const models = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
      let lastErr;
      for (let i = 0; i < models.length; i++) {
        try {
          return await ai.models.generateContent({
            ...params,
            model: models[i],
            config: { temperature: 0, ...(params.config || {}) }
          });
        } catch (err) {
          lastErr = err;
          const st = Number(err?.status) || Number(err?.statusCode) || 0;
          const txt = String(err?.message || '');
          const retry = st === 503 || st === 429 || st === 404 || /UNAVAILABLE|high demand|overloaded|not found|try again/i.test(txt);
          if (!retry || i === models.length - 1) throw err;
          await new Promise((r) => setTimeout(r, 500 * (i + 1)));
        }
      }
      throw lastErr;
    }

    if (hasItems) {
      const compactItems = items.slice(0, 120).map((it) => ({
        id: String(it.id || ''),
        type: it.type === 'r' ? 'r' : (it.type === 's' ? 's' : 'd'),
        label: String(it.label || it.n || '').slice(0, 80),
        amount: Number(it.amount || it.a) || 0,
        category: String(it.category || it.c || 'Autre')
      }));

      const orgPrompt = [
        "Tu es un assistant comptable et conseiller budgétaire chargé d'organiser les dépenses, les dépôts/revenus, les économies/épargnes et les catégories.",
        `Catégories de dépenses autorisées STRICTEMENT : ${EXPENSE_CATEGORIES.join(', ')}.`,
        "Types autorisés : 'd' (Dépense), 'r' (Dépôt / Revenu), 's' (Économie / Épargne).",
        "Règles :",
        "- Si l'opération est un dépôt reçu, salaire, paie, allocation familiale (CDN CHILD BENEFIT, CHILDREN ASSIST, MFQ), remboursement ou virement entrant : type = 'r', category = 'Revenu'.",
        "- Si l'opération est un virement vers épargne, CELI, REER, TFSA, RRSP, placement ou mise de côté : type = 's', category = 'Économies'.",
        "- Sinon type = 'd' et choisis la catégorie exacte :",
        "  • 'Restaurant' : cafés, restaurants, fast-food, bars, livraisons (Tim Hortons, McDonald's, Starbucks, Subway, St-Hubert, Uber Eats, DoorDash...).",
        "  • 'Alimentation' : épiceries, supermarchés, dépanneurs (IGA, Metro, Maxi, Provigo, Super C, Costco, Dépanneur...).",
        "  • 'Transport' : essence, station-service (Ultramar, Petro-Canada, Esso, Shell, Irving), taxi, Uber, garage, stationnement, STM.",
        "  • 'Factures' : paiement de facture mobile/téléphone/internet/hydro/assurances/frais bancaires mensuels (MOBILE BILL PMT, FIXED MONTHLY FEE, Bell, Vidéotron, Hydro...).",
        "  • 'Logement' : loyer, hypothèque, quincaillerie/meubles (Rona, Home Depot, Ikea).",
        "  • 'Santé' : pharmacie, dentiste, clinique.",
        "  • 'Loisirs' : streaming, cinéma, gym, SAQ, sorties, achats divers.",
        "- Nettoie cleanLabel en supprimant les codes techniques bancaires (ex: 'C/PURCHASE 4918934 TIM HORTONS #39' -> 'Tim Hortons #39').",
        "- Fournis aussi 'summary' en français (1-2 phrases courtes résumant les dépenses/dépôts/économies et 1 conseil concret d'économie).",
        `Opérations à organiser : ${JSON.stringify(compactItems)}`
      ].join('\n');

      const orgResp = await generateWithFallback({
        contents: orgPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              updates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING, enum: ['d', 'r', 's'] },
                    category: { type: Type.STRING, enum: ALL_CATEGORIES },
                    cleanLabel: { type: Type.STRING }
                  },
                  required: ['id', 'type', 'category']
                }
              }
            },
            required: ['updates']
          }
        }
      });

      const orgParsed = JSON.parse(orgResp.text || '{"updates":[]}');
      const updates = (Array.isArray(orgParsed.updates) ? orgParsed.updates : [])
        .filter((u) => u && u.id && ALL_CATEGORIES.includes(u.category))
        .map((u) => {
          const t = u.type === 'r' ? 'r' : (u.type === 's' ? 's' : 'd');
          const cat = t === 'r' ? 'Revenu' : (t === 's' ? 'Économies' : (EXPENSE_CATEGORIES.includes(u.category) ? u.category : 'Autre'));
          return {
            id: String(u.id),
            type: t,
            category: cat,
            cleanLabel: u.cleanLabel ? String(u.cleanLabel).trim().slice(0, 80) : ''
          };
        });
      return res.json({ summary: String(orgParsed.summary || '').slice(0, 260), updates });
    }

    const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(currentDate || ''))
      ? String(currentDate)
      : new Date().toISOString().slice(0, 10);

    const prompt = [
      "Tu es un assistant comptable précis. Tu analyses des relevés bancaires (PDF multi-pages, captures d'écran, texte/CSV/OFX), des reçus, des chèques et des fiches/dépôts de paie.",
      `Date de référence actuelle : ${refDate}. Mode : ${mode || 'auto'}.`,
      "Règles strictes :",
      "1. CHÈQUE, FICHE/TALON DE PAIE ou AVIS DE DÉPÔT DIRECT : type = 'r', category = 'Revenu' (docType 'cheque' ou 'pay_deposit'). Sur une paie, extrais UNIQUEMENT le montant NET déposé (jamais le brut ni les déductions), avec la date de paie et l'employeur.",
      "2. REÇU de caisse / facture / relevé de transaction d'un achat : UNE seule transaction (docType 'receipt') avec le TOTAL payé, la date et le commerçant en haut du reçu.",
      "3. RELEVÉ BANCAIRE ou CAPTURE D'ÉCRAN bancaire : extrais CHAQUE ligne de transaction visible, une seule fois chacune, sur toutes les pages (docType 'statement'). Ne crée jamais de ligne inventée ni répétée.",
      "   - COLONNES : avec 'Withdrawal ($)' / 'Deposit ($)' / 'Balance ($)', le montant vient de la colonne Withdrawal (type 'd') ou Deposit (type 'r'). Ne mets JAMAIS le solde (Balance) dans amount : recopie-le dans balance.",
      "   - Ignore les lignes PREVIOUS BALANCE, BALANCE FORWARD, Total, Total fees, Fee Summary, Program fees. Mets le solde de PREVIOUS BALANCE dans openingBalance.",
      "   - Pour chaque ligne, renseigne balance = solde affiché sur cette ligne (null s'il n'y en a pas).",
      "4. DÉCIMALES EXACTES : recopie chaque montant tel qu'imprimé, avec ses 2 décimales (15.48 et 15.43 sont différents). Ne arrondis pas, ne devine pas un chiffre illisible.",
      "5. Date : strictement YYYY-MM-DD ; déduis l'année de la date du relevé (ex. 'as at 2026-11-04' : OCT 05 → 2026-10-05).",
      "6. type : 'd' dépense/retrait, 'r' dépôt/revenu/allocation/virement reçu, 's' virement vers épargne/CELI/REER.",
      "7. amount : nombre positif > 0, sans symbole monétaire.",
      "8. category pour 'd' (STRICT) : Logement, Alimentation, Restaurant, Transport, Factures, Santé, Loisirs, Autre. Tim Hortons → Restaurant ; Ultramar/Petro-Canada/Esso → Transport ; Dépanneur → Alimentation ; Mobile Bill Pmt / Fixed Monthly Fee → Factures. 'r' → 'Revenu'. 's' → 'Économies'.",
      "9. label : nom court et propre (max 80 car.), sans codes bancaires (ex. 'C/PURCHASE 4918934 TIM HORTONS #39' → 'Tim Hortons #39').",
      "10. summary : 1 à 2 phrases en français (dépenses, dépôts, économies)."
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
            openingBalance: { type: Type.NUMBER, nullable: true },
            transactions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING },
                  type: { type: Type.STRING, enum: ['d', 'r', 's'] },
                  amount: { type: Type.NUMBER },
                  balance: { type: Type.NUMBER, nullable: true },
                  category: {
                    type: Type.STRING,
                    enum: ALL_CATEGORIES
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
        const type = forceIncome ? 'r' : (item.type === 'r' ? 'r' : (item.type === 's' ? 's' : 'd'));
        const dStr = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) ? String(item.date) : refDate;
        let cat = String(item.category || 'Autre');
        if (type === 'r') cat = 'Revenu';
        else if (type === 's') cat = 'Économies';
        else if (!EXPENSE_CATEGORIES.includes(cat)) cat = 'Autre';
        const label = String(item.label || cat).trim().slice(0, 80);
        const bal = (item.balance === null || item.balance === undefined || item.balance === '') ? null : Number(item.balance);
        return { date: dStr, type, amount: amt, category: cat, label, balance: Number.isFinite(bal) ? bal : null };
      })
      .filter(Boolean);

    return res.json({
      docType: parsed.docType || 'unknown',
      summary: String(parsed.summary || '').slice(0, 200),
      openingBalance: Number.isFinite(Number(parsed.openingBalance)) && parsed.openingBalance !== null ? Number(parsed.openingBalance) : null,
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

