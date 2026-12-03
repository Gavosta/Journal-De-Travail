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
      "Tu es un assistant comptable précis spécialisé dans l'analyse de relevés bancaires (PDF multi-pages, captures d'écran de journée/semaine, texte/CSV/OFX), de reçus/factures/billets Interac, de CHÈQUES et de FICHES / DÉPÔTS DE PAIE (PDF ou image).",
      `Date de référence actuelle : ${refDate}. Mode demandé : ${mode || 'auto'}.`,
      "Règles strictes :",
      "1. Si mode === 'income' OU si le document (image ou PDF) est un CHÈQUE, une FICHE DE PAIE, un TALON DE PAIE ou un AVIS DE DÉPÔT DIRECT : force TOUJOURS type = 'r' et category = 'Revenu' (docType = 'cheque' ou 'pay_deposit').",
      "   - Sur un CHÈQUE : extrais le montant total du chèque, la date et le nom de l'émetteur (ex: 'Chèque — Nom').",
      "   - Sur une FICHE / TALON DE PAIE / AVIS DE DÉPÔT DIRECT (PDF ou photo) : extrais STRICTEMENT le montant NET versé/déposé ('Salaire net', 'Paie nette', 'Net à payer', 'Net Pay', 'Dépôt direct', 'Montant déposé'), jamais le salaire brut ni les déductions, avec la date de paie et le nom de l'employeur.",
      "2. Si c'est un REÇU de caisse, facture ou RELEVÉ DE TRANSACTION Interac/Carte d'un achat : retourne UNE transaction (docType = 'receipt') avec le TOTAL payé, la DATE et le commerçant en haut du reçu (ignore les publicités en bas).",
      "3. Si c'est un RELEVÉ BANCAIRE PDF (même sur plusieurs pages) ou une CAPTURE D'ÉCRAN bancaire : extrais CHAQUE ligne de transaction visible sur toutes les pages (docType = 'statement').",
      "   - ATTENTION AUX COLONNES : si le tableau a 'Withdrawal ($)' (Retrait), 'Deposit ($)' (Dépôt) et 'Balance ($)' (Solde), extrais le montant de Withdrawal ('d') ou de Deposit ('r'), JAMAIS le chiffre de Balance ($).",
      "   - Ignore les lignes 'PREVIOUS BALANCE', 'BALANCE FORWARD', 'Total', 'Total fees', 'Total value', 'PROGRAM FEES' (déjà inclus dans FIXED MONTHLY FEE).",
      "4. Format de date : strictement YYYY-MM-DD (déduis l'année depuis la date du relevé, ex: 'as at 2026-11-04').",
      "5. type : 'd' pour dépense/retrait, 'r' pour dépôt/revenu/allocation/virement reçu, 's' pour virement vers économie/épargne/CELI/REER.",
      "6. amount : nombre positif décimal (> 0) sans symbole monétaire.",
      "7. category : pour type 'r', utilise 'Revenu'. Pour type 's', utilise 'Économies'. Pour type 'd', choisis STRICTEMENT : Logement, Alimentation, Restaurant, Transport, Factures, Santé, Loisirs, Autre (Tim Hortons -> 'Restaurant'; Ultramar/Petro-Canada/Esso -> 'Transport'; Dépanneur -> 'Alimentation'; Mobile Bill Pmt / Fixed Monthly Fee -> 'Factures').",
      "8. label : nom court et propre du commerçant, employeur ou libellé (max 80 caractères).",
      "9. summary : court résumé en français (dépenses, dépôts, économies constatées et 1 piste d'économie si pertinent)."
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
                  type: { type: Type.STRING, enum: ['d', 'r', 's'] },
                  amount: { type: Type.NUMBER },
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

