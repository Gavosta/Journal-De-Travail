// Configuration de l'application (réglée UNE SEULE FOIS par le développeur, jamais par l'utilisateur).
// L'ID client OAuth Google n'est pas un secret : il est fait pour être public dans une appli web.
// Les utilisateurs n'ont donc rien à saisir : ils touchent « Se connecter avec Google » et c'est tout.
//
// Prérequis dans Google Cloud Console (projet de cet ID client, type « Application Web ») :
//  - API Google Drive activée ;
//  - Origines JavaScript autorisées : https://gavosta.github.io
//  - URI de redirection autorisés : https://gavosta.github.io/Journal-De-Travail/oauth.html (pour l'APK) ;
//  - Écran de consentement : portées drive.appdata + userinfo.email/profile, appli publiée (sinon limite aux utilisateurs test).
window.GOOGLE_CLIENT_ID = "427594316071-2lfpk2a9h2q101r68093vgreibnv366e.apps.googleusercontent.com";
window.GITHUB_REPO = "Gavosta/Journal-De-Travail";

// Optionnel : URL d'un serveur d'analyse Gemini (voir server.js). Laisse vide pour utiliser la clé Gemini saisie dans Paramètres.
window.ANALYZE_URL = window.ANALYZE_URL || "";
