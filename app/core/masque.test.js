// Masque des données personnelles : ADF → texte, découpage des mails transférés, signatures et mentions
// légales, repères stables ([CLIENT_1]…), remise des vraies valeurs, ticket complet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, splitEmail, parseAddress, stripSignature, cleanTicketText, maskText, unmask, maskTicket, labelOf } from './masque.js';

const text = (t) => ({ type: 'text', text: t });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const li = (...content) => ({ type: 'listItem', content });
const row = (...cells) => ({ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [para(c)] })) });

// Spans corrects : chaque position désigne bien son repère, et tous les repères connus sont listés.
function checkSpans(out) {
  for (const s of out.spans) assert.equal(out.text.slice(s.start, s.end), s.token);
  const known = new Set(out.items.map((i) => i.token));
  assert.equal(out.spans.length, (out.text.match(/\[[A-Z][A-Z0-9_]*_\d+\]/g) || []).filter((t) => known.has(t)).length);
}

test('ADF → texte : paragraphes, listes, citation, tableau, mentions, pièces jointes, nœud inconnu', () => {
  const doc = {
    type: 'doc',
    version: 1,
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text('Titre')] },
      para('Bonjour ', { type: 'mention', attrs: { id: 'x', text: '@Camille Roux' } }, ' ', { type: 'emoji', attrs: { shortName: ':smile:', text: '😄' } }, { type: 'hardBreak' }, 'Voir ', { type: 'inlineCard', attrs: { url: 'https://example.com/a' } }),
      { type: 'bulletList', content: [li(para('Un'), { type: 'bulletList', content: [li(para('Un bis'))] }), li(para('Deux'))] },
      { type: 'orderedList', attrs: { order: 3 }, content: [li(para('Trois')), li(para('Quatre'))] },
      { type: 'codeBlock', attrs: { language: 'sh' }, content: [text('npm test')] },
      { type: 'blockquote', content: [para('Cité'), para('Encore')] },
      { type: 'mediaSingle', content: [{ type: 'media', attrs: { id: 'm', type: 'file' } }] },
      { type: 'table', content: [row('A', 'B'), row('1', '2')] },
      { type: 'panel', attrs: { panelType: 'info' }, content: [para('Dans un panneau', { type: 'emoji', attrs: { shortName: ':ok:' } })] },
      para(), para(), para(), para(),
      para({ type: 'mention', attrs: { text: 'Hugo' } }, ' ', { type: 'blockCard', attrs: { url: 'https://example.com/b' } }),
    ],
  };
  assert.equal(adfToText(doc), [
    'Titre',
    'Bonjour @Camille Roux 😄',
    'Voir https://example.com/a',
    '',
    '- Un',
    '  - Un bis',
    '- Deux',
    '',
    '3. Trois',
    '4. Quatre',
    '',
    'npm test',
    '',
    '> Cité',
    '>',
    '> Encore',
    '',
    '[pièce jointe]',
    '',
    'A | B',
    '1 | 2',
    '',
    'Dans un panneau:ok:',
    '',
    '',
    '@Hugo https://example.com/b',
  ].join('\n'), 'jamais plus de deux lignes vides d’affilée');
  assert.equal(adfToText(null), '');
  assert.equal(adfToText(undefined), '');
  assert.equal(adfToText('Déjà du texte\n'), 'Déjà du texte\n', 'une chaîne est renvoyée telle quelle');
  assert.equal(adfToText({ type: 'doc', content: [{ type: 'mediaGroup', content: [{ type: 'media' }, { type: 'media' }] }] }), '[pièce jointe]\n[pièce jointe]');
});

const OUTLOOK = `Bonjour,

Je vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.

Bonne journée,
Camille Roux
Service client — Boutique Exemple

________________________________
De : Jeanne Martin <jeanne.martin@example.fr>
Envoyé : lundi 30 novembre 2026 18:42
À : Service client <service-client@example.com>; Hugo Lefèvre
    <hugo.lefevre@example.com>
Objet : Commande 5139027 jamais reçue

Bonjour,

J'ai passé la commande 5139027 et je n'ai toujours rien reçu.
Mon adresse : 14 rue des Lilas, 33000 Bordeaux. Vous pouvez me joindre au 06 39 98 12 34.

Cordialement,
Jeanne Martin
06 39 98 12 34

Ce message et toutes les pièces jointes sont confidentiels et établis à l'intention exclusive de ses destinataires. Toute utilisation non autorisée est interdite.`;

test('mail transféré depuis Outlook (français) : note du collègue, en-tête, message du client', () => {
  const r = splitEmail(OUTLOOK);
  assert.equal(r.note, 'Bonjour,\n\nJe vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.\n\nBonne journée,\nCamille Roux\nService client — Boutique Exemple');
  assert.equal(r.messages.length, 1);
  const [m] = r.messages;
  assert.deepEqual(m.from, { name: 'Jeanne Martin', email: 'jeanne.martin@example.fr' });
  assert.equal(m.sent, 'lundi 30 novembre 2026 18:42');
  assert.equal(m.subject, 'Commande 5139027 jamais reçue');
  assert.match(m.body, /^Bonjour,\n\nJ'ai passé la commande 5139027/, 'la liste des destinataires sur deux lignes ne déborde pas dans le corps');
  assert.deepEqual(r.dropped, { quoted: 0 });
});

test('mail transféré depuis Gmail (français) avec tout l’historique cité', () => {
  const r = splitEmail(`Le client n'arrive pas à utiliser son code promo.

---------- Message transféré ---------
De : Paul Garnier <paul.garnier@example.fr>
Date: lun. 30 nov. 2026 à 18:42
Subject: Code promo refusé
To: <service-client@example.com>

Bonjour,
le code est refusé.

Le ven. 27 nov. 2026 à 09:00, Service client <service-client@example.com> a écrit :
> Bonjour Monsieur,
> Votre code est valable.
>
> Le jeu. 26 nov. 2026 à 08:00, Paul Garnier <paul.garnier@example.fr> a écrit :
>> Mon code ne marche pas.
`);
  assert.equal(r.note, 'Le client n\'arrive pas à utiliser son code promo.');
  assert.deepEqual(r.messages.map((m) => [m.from?.name, m.from?.email, m.sent, m.subject, m.body]), [
    ['Paul Garnier', 'paul.garnier@example.fr', 'lun. 30 nov. 2026 à 18:42', 'Code promo refusé', 'Bonjour,\nle code est refusé.'],
    ['Service client', 'service-client@example.com', 'ven. 27 nov. 2026 à 09:00', null, 'Bonjour Monsieur,\nVotre code est valable.'],
    ['Paul Garnier', 'paul.garnier@example.fr', 'jeu. 26 nov. 2026 à 08:00', null, 'Mon code ne marche pas.'],
  ]);
  assert.deepEqual(r.dropped, { quoted: 2 });
});

test('réponses citées : « a écrit : », « wrote: », introduction coupée en deux lignes, chevrons seuls', () => {
  const fr = splitEmail('Je relance.\n\nLe 03/12/2026 10:12, Jeanne Martin a écrit :\n> Ma commande n’est pas arrivée.\n> Merci');
  assert.equal(fr.note, 'Je relance.');
  assert.deepEqual(fr.messages[0], { from: { name: 'Jeanne Martin', email: null }, sent: '03/12/2026 10:12', subject: null, body: 'Ma commande n’est pas arrivée.\nMerci' });

  const en = splitEmail('Merci.\n\nOn Mon, Dec 3, 2026 at 10:12 AM Jeanne <j@example.com> wrote:\n> Hello\n> World');
  assert.deepEqual(en.messages[0], { from: { name: 'Jeanne', email: 'j@example.com' }, sent: 'Mon, Dec 3, 2026 at 10:12 AM', subject: null, body: 'Hello\nWorld' });

  const wrapped = splitEmail('Ok\n\nLe lun. 3 déc. 2026 à 10:12, Jeanne Martin <\njeanne@example.fr> a écrit :\n> Coucou');
  assert.deepEqual(wrapped.messages[0].from, { name: 'Jeanne Martin', email: 'jeanne@example.fr' });
  assert.equal(wrapped.messages[0].sent, 'lun. 3 déc. 2026 à 10:12');

  const bare = splitEmail('Voir ci-dessous.\n> Bonjour, rien reçu.\n> Jeanne\n\nÀ traiter vite.');
  assert.equal(bare.messages[0].from, null);
  assert.equal(bare.messages[0].body, 'Bonjour, rien reçu.\nJeanne');
  assert.equal(bare.note, 'Voir ci-dessous.\n\nÀ traiter vite.', 'ce qui suit la citation reste la note');

  // Pas de date : ce n'est pas une introduction de réponse.
  assert.deepEqual(splitEmail('Le client a écrit :\nRien reçu').messages, []);
  assert.deepEqual(splitEmail('Texte simple, sans transfert.\n\nCordialement'), { note: 'Texte simple, sans transfert.\n\nCordialement', messages: [], dropped: { quoted: 0 } });
});

test('autres messageries : Apple Mail, Thunderbird, Outlook ancien, en-têtes en gras', () => {
  const apple = splitEmail('Début du message réexpédié :\n\nDe: "MARTIN Jeanne" <jeanne@example.fr>\nObjet: Débité deux fois\nDate: 30 novembre 2026 à 18:42:00 UTC+1\nÀ: service-client@example.com\n\nBonjour');
  assert.equal(apple.note, '');
  assert.deepEqual([apple.messages[0].from, apple.messages[0].subject, apple.messages[0].body], [{ name: 'MARTIN Jeanne', email: 'jeanne@example.fr' }, 'Débité deux fois', 'Bonjour']);

  const tb = splitEmail('Reçu.\n\n-------- Message transféré --------\nSujet : \tAbsent du bureau\nDate : \t30/11/2026 18:42\nDe : \tThomas Girard <thomas.girard@example.fr>\nPour : \tservice-client@example.com\n\nJe suis absent.');
  assert.deepEqual([tb.messages[0].from.name, tb.messages[0].sent, tb.messages[0].subject, tb.messages[0].body], ['Thomas Girard', '30/11/2026 18:42', 'Absent du bureau', 'Je suis absent.']);

  const old = splitEmail('Hugo\n\n-----Message d\'origine-----\nDe : MARTIN-DURAND Chloé [mailto:chloe@example.fr]\nEnvoyé : samedi 14 novembre 2026 19:51\nÀ : Service client\nObjet : Retard\n\nMadame, Monsieur,');
  assert.deepEqual(old.messages[0].from, { name: 'MARTIN-DURAND Chloé', email: 'chloe@example.fr' });

  const bold = splitEmail('Voir dessous\n**De :** Jeanne Martin [mailto:jeanne@example.fr]\n**Envoyé :** lundi\n**Objet :** Test\n\nCorps');
  assert.deepEqual([bold.note, bold.messages[0].from.email, bold.messages[0].subject, bold.messages[0].body], ['Voir dessous', 'jeanne@example.fr', 'Test', 'Corps']);

  const en = splitEmail('-----Original Message-----\nFrom: Sophie Lambert <sophie@example.fr>\nSent: Sunday, November 29, 2026 3:03 AM\nTo: sav@example.com\nSubject: Code\n\nBonjour');
  assert.equal(en.messages[0].from.name, 'Sophie Lambert');
});

test('adresses d’expéditeur sous toutes leurs formes', () => {
  assert.deepEqual(parseAddress('Jeanne Martin <jeanne.martin@example.fr>'), { name: 'Jeanne Martin', email: 'jeanne.martin@example.fr' });
  assert.deepEqual(parseAddress('"MARTIN Jeanne" <Jeanne@Example.fr>'), { name: 'MARTIN Jeanne', email: 'jeanne@example.fr' });
  assert.deepEqual(parseAddress('jeanne.martin@example.fr'), { name: null, email: 'jeanne.martin@example.fr' });
  assert.deepEqual(parseAddress('Jeanne Martin [mailto:jeanne@example.fr]'), { name: 'Jeanne Martin', email: 'jeanne@example.fr' });
  assert.deepEqual(parseAddress('Service client'), { name: 'Service client', email: null });
  assert.equal(parseAddress(''), null);
});

test('signatures : formule suivie de lignes courtes, « -- », iPhone ; rien coupé au milieu d’un long texte', () => {
  assert.deepEqual(stripSignature('Bonjour,\nRien reçu.\n\nCordialement,\nJeanne Martin\n06 39 98 12 34\n14 rue des Lilas'), {
    body: 'Bonjour,\nRien reçu.', signature: 'Cordialement,\nJeanne Martin\n06 39 98 12 34\n14 rue des Lilas', disclaimer: '',
  });
  assert.equal(stripSignature('Merci\n\nBien à vous.\nJeanne').body, 'Merci');
  assert.equal(stripSignature('Merci\n\nBEST REGARDS\nEmily').body, 'Merci');
  assert.equal(stripSignature('Merci et bonne journée !\nPaul').body, '');
  assert.equal(stripSignature('Rien reçu.\nCordialement, Jeanne Martin').body, 'Rien reçu.');
  assert.equal(stripSignature('Regards croisés sur la mode\nJeanne').body, 'Regards croisés sur la mode\nJeanne', 'un mot en minuscule derrière : ce n’est pas une formule');
  assert.deepEqual(stripSignature('Bonjour\nTexte\n-- \nJeanne\n06 00 00'), { body: 'Bonjour\nTexte', signature: 'Jeanne\n06 00 00', disclaimer: '' });
  assert.deepEqual(stripSignature('Le code est refusé.\n\nEnvoyé de mon iPhone'), { body: 'Le code est refusé.', signature: 'Envoyé de mon iPhone', disclaimer: '' });
  assert.equal(stripSignature('Rien reçu.\nEnvoyé depuis Outlook pour Android').body, 'Rien reçu.');
  assert.equal(stripSignature('Colis envoyé depuis le 3 décembre par mail, toujours rien.').body, 'Colis envoyé depuis le 3 décembre par mail, toujours rien.');
  // La formule au milieu d'un long texte : plus de dix lignes derrière, on ne coupe rien.
  const long = `Bonjour\nCordialement\n${Array.from({ length: 11 }, (_, i) => `ligne ${i}`).join('\n')}`;
  assert.equal(stripSignature(long).body, long);
  // Une ligne trop longue derrière la formule : ce n'est pas une signature.
  const para = `Salutations\nVoici le détail de ma commande, qui comporte trois articles dont un seul est arrivé intact chez moi.`;
  assert.equal(stripSignature(para).body, para);
});

test('mentions légales retirées, même sans signature ; une phrase du client n’en est pas une', () => {
  const r = stripSignature("Merci\n\nTrès cordialement,\nNadia Haddad\nTél. 06 39 98 30 88\n\nCe message et ses pièces jointes sont confidentiels.\n\nPensez à l'environnement avant d'imprimer ce message.");
  assert.equal(r.body, 'Merci');
  assert.equal(r.signature, 'Très cordialement,\nNadia Haddad\nTél. 06 39 98 30 88');
  assert.equal(r.disclaimer, "Pensez à l'environnement avant d'imprimer ce message.\nCe message et ses pièces jointes sont confidentiels.");
  const alone = stripSignature('Ma commande.\n\nThis e-mail and any attachments are confidential and intended solely for the addressee. If you received it in error, notify the sender.');
  assert.deepEqual(alone, { body: 'Ma commande.', signature: '', disclaimer: 'This e-mail and any attachments are confidential and intended solely for the addressee. If you received it in error, notify the sender.' });
  const client = 'Bonjour,\n\nJe vous renvoie ce message et ses pièces jointes pour ma commande.';
  assert.equal(stripSignature(client).body, client, 'un seul indice, sans signature : on garde');
});

test('ticket nettoyé : note du collègue, dernier message du client, rien d’autre', () => {
  const r = cleanTicketText(`${OUTLOOK}\n\nLe 20/11/2026 09:00, Service client <service-client@example.com> a écrit :\n> Votre commande est partie.`);
  assert.equal(r.text, [
    'Bonjour,',
    '',
    'Je vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.',
    '',
    '--- Message transféré',
    'De : Jeanne Martin <jeanne.martin@example.fr>',
    'Date : lundi 30 novembre 2026 18:42',
    'Objet : Commande 5139027 jamais reçue',
    '',
    'Bonjour,',
    '',
    "J'ai passé la commande 5139027 et je n'ai toujours rien reçu.",
    'Mon adresse : 14 rue des Lilas, 33000 Bordeaux. Vous pouvez me joindre au 06 39 98 12 34.',
  ].join('\n'));
  assert.deepEqual(r.sender, { name: 'Jeanne Martin', email: 'jeanne.martin@example.fr' });
  assert.equal(r.colleagueNote, 'Bonjour,\n\nJe vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.');
  assert.deepEqual(r.dropped, { quoted: 1, signatures: 2, disclaimers: 1 });
  // Sans transfert : le texte sans sa signature.
  assert.deepEqual(cleanTicketText('Le client M. Dupont a appelé.\n\nBonne journée\nCamille'), {
    text: 'Le client M. Dupont a appelé.', sender: null, colleagueNote: 'Le client M. Dupont a appelé.', dropped: { quoted: 0, signatures: 1, disclaimers: 0 },
  });
  assert.equal(cleanTicketText(null).text, '');
});

test('masque : e-mails, téléphones, IBAN, cartes, adresses, civilités ; même valeur, même repère', () => {
  const src = [
    'Écrire à Jeanne.Martin@Example.fr ou jeanne.martin@example.fr, ou à paul@example.com.',
    'Tél. 06 39 98 12 34, +33 6 39 98 12 34, 0033 6 39 98 12 34, 06.39.98.12.34, 0639981234 ; fixe 01 99 00 27 15 ; Londres +44 7700 900123.',
    'IBAN FR76 3000 6000 0112 3456 7890 189, carte 4111 1111 1111 1111 (et 4111 1111 1111 1112 n’en est pas une).',
    'Livraison : 3 bis allée des Tilleuls, 44000 Nantes ; avant : 27 BOULEVARD VICTOR HUGO, puis 33000 BORDEAUX CEDEX.',
    '12 rue de la paix et je n’ai rien. 1 place pour le concert. 2 place de la Bourse.',
    'Bonjour Madame MARTIN-DURAND, M. Dupont, Mme Le Goff, cliente : Jean-Pierre DE LA FONTAINE. Madame, Monsieur, le client M. DUPONT rappelle.',
  ].join('\n');
  const out = maskText(src);
  assert.equal(out.text, [
    'Écrire à [EMAIL_1] ou [EMAIL_1], ou à [EMAIL_2].',
    'Tél. [TEL_1], [TEL_1], [TEL_1], [TEL_1], [TEL_1] ; fixe [TEL_2] ; Londres [TEL_3].',
    'IBAN [IBAN_1], carte [CARTE_1] (et 4111 1111 1111 1112 n’en est pas une).',
    'Livraison : [ADRESSE_1] ; avant : [ADRESSE_2], puis [ADRESSE_3].',
    '[ADRESSE_4] et je n’ai rien. 1 place pour le concert. [ADRESSE_5].',
    'Bonjour Madame [CLIENT_1], M. [CLIENT_2], Mme [CLIENT_3], cliente : [CLIENT_4]. Madame, Monsieur, le client M. [CLIENT_2] rappelle.',
  ].join('\n'));
  const value = (token) => out.items.find((i) => i.token === token);
  assert.deepEqual(value('[EMAIL_1]'), { token: '[EMAIL_1]', value: 'Jeanne.Martin@Example.fr', kind: 'EMAIL' });
  assert.equal(value('[TEL_1]').value, '06 39 98 12 34');
  assert.equal(value('[ADRESSE_1]').value, '3 bis allée des Tilleuls, 44000 Nantes');
  assert.equal(value('[ADRESSE_3]').value, '33000 BORDEAUX CEDEX');
  assert.equal(value('[CLIENT_3]').value, 'Le Goff');
  assert.equal(value('[CLIENT_4]').value, 'Jean-Pierre DE LA FONTAINE');
  assert.deepEqual(out.items.map((i) => i.kind), ['EMAIL', 'EMAIL', 'TEL', 'TEL', 'TEL', 'IBAN', 'CARTE', 'ADRESSE', 'ADRESSE', 'ADRESSE', 'ADRESSE', 'ADRESSE', 'CLIENT', 'CLIENT', 'CLIENT', 'CLIENT']);
  checkSpans(out);
});

test('masque : pas de faux positifs sur les dates, heures, montants, versions et pourcentages', () => {
  const src = 'Commandé le 03/12/2026 à 10:12 (2026-12-03T10:12), livré le 03.12.2026 10:12 ou à 10h30. Total 149,90 € dont 1 234,56 € ; remise 15 % ; '
    + 'appli v2.14.3, build 1.0.0.12 ; commande 4821733 ; code 75011 seul ; commande 12345 ; Siret 123 456 789 00012 ; colis 6A12345678901.';
  const out = maskText(src);
  assert.equal(out.text, src);
  assert.deepEqual(out.items, []);
  assert.deepEqual(out.spans, []);
});

test('masque : identités (nom complet, nom de famille seul, ordre inversé, e-mail), masques manuels, valeurs gardées', () => {
  const out = maskText('Jeanne Martin (MARTIN Jeanne) a écrit. Mme Martin attend ; la martinique et Martin-Durand ne sont pas elle. Copie : Camille Roux, camille.roux@example.com. Réf. dossier ab-77, AB-77.', {
    identities: [{ name: 'Jeanne Martin', email: 'jeanne.martin@example.fr' }, { name: 'Camille Roux (Service client)', email: 'camille.roux@example.com' }],
    keep: ['Camille Roux', 'camille.roux@example.com'],
    extra: ['AB-77'],
  });
  assert.equal(out.text, '[CLIENT_1] ([CLIENT_1]) a écrit. Mme [CLIENT_1] attend ; la martinique et Martin-Durand ne sont pas elle. Copie : Camille Roux, camille.roux@example.com. Réf. dossier [MASQUE_1], [MASQUE_1].');
  assert.deepEqual(out.items, [{ token: '[CLIENT_1]', value: 'Jeanne Martin', kind: 'CLIENT' }, { token: '[MASQUE_1]', value: 'ab-77', kind: 'MASQUE' }]);
  // Le nom du collègue gardé l'emporte sur la civilité.
  assert.equal(maskText('Vu avec Mme Camille Roux et M. Durand.', { keep: ['Camille Roux'] }).text, 'Vu avec Mme Camille Roux et M. [CLIENT_1].');
});

test('masque : motifs personnalisés (libellé, groupe « valeur », motif invalide ignoré) et repères déjà posés', () => {
  const patterns = [
    { label: 'N° de commande', regex: '\\b\\d{7}\\b' },
    { label: 'Réf', regex: 'CMD-(?<valeur>\\d+)' },
    { label: 'cassé', regex: '(' },
    { label: 'vide', regex: '' },
    { label: 'rien', regex: 'x*' },
  ];
  const out = maskText('Commandes 4821733 et 5139027, puis 4821733 ; ticket CMD-12 ; déjà masqué : [COMMANDE_1] 1234567.', { patterns });
  assert.equal(out.text, 'Commandes [N_DE_COMMANDE_1] et [N_DE_COMMANDE_2], puis [N_DE_COMMANDE_1] ; ticket CMD-[REF_1] ; déjà masqué : [COMMANDE_1] [N_DE_COMMANDE_3].');
  assert.ok(out.text.includes('[COMMANDE_1]'), 'rien n’est masqué dans un repère existant');
  assert.ok(!out.spans.some((s) => s.token === '[COMMANDE_1]'), 'un repère inconnu n’est pas surligné');
  assert.equal(labelOf('Téléphone pro'), 'TELEPHONE_PRO');
  assert.equal(labelOf('3D'), 'MOTIF_3D');
  assert.equal(labelOf(''), 'MOTIF');
  checkSpans(out);
});

test('masque : état partagé entre plusieurs appels, une seule numérotation ; unmask remet les vraies valeurs', () => {
  const state = { items: [] };
  const a = maskText('Résumé : rappeler jeanne@example.fr', {}, state);
  const b = maskText('Description : paul@example.com puis JEANNE@example.fr au 06 39 98 12 34', {}, state);
  assert.equal(a.text, 'Résumé : rappeler [EMAIL_1]');
  assert.equal(b.text, 'Description : [EMAIL_2] puis [EMAIL_1] au [TEL_1]');
  assert.deepEqual(b.items.map((i) => i.token), ['[EMAIL_1]', '[EMAIL_2]', '[TEL_1]']);
  assert.equal(state.items.length, 3);
  checkSpans(b);
  // Sans état : on repart de 1.
  assert.equal(maskText('paul@example.com').text, '[EMAIL_1]');

  const src = 'Mme Jeanne Martin, 14 rue des Lilas, 33000 Bordeaux, 06 39 98 12 34, jeanne@example.fr';
  const m = maskText(src, { identities: [{ name: 'Jeanne Martin' }] });
  assert.equal(unmask(m.text, m.items), src);
  assert.equal(unmask('Bonjour [CLIENT_1], voir [INCONNU_4].', m.items), 'Bonjour Jeanne Martin, voir [INCONNU_4].', 'les repères inconnus restent');
  assert.equal(unmask('[EMAIL_1]', [{ token: '[EMAIL_1]', value: 'a$&b@example.fr' }]), 'a$&b@example.fr', 'aucun motif de remplacement interprété');
  assert.equal(unmask(null, null), '');
});

test('ticket complet : client et coordonnées masqués, collègue gardé, une seule numérotation', () => {
  const ticket = {
    summary: 'TR: Réclamation de Jeanne Martin, commande 5139027',
    description: `${OUTLOOK}\n\nLe 20/11/2026 09:00, Service client <service-client@example.com> a écrit :\n> Bonjour Madame Martin, votre commande est partie.`,
    reporter: { name: 'Camille Roux (Service client)', email: 'camille.roux@example.com' },
    comments: [
      { author: 'Hugo Lefèvre', body: 'Camille Roux m’a dit que Mme Martin rappellera au 0639981234.\n\nCordialement\nHugo' },
      { author: 'Camille Roux (Service client)', body: { type: 'doc', content: [para('Numéro client C-99812 vérifié.')] } },
    ],
    fields: { 'Numéro client': 'C-99812', Client: 'Jeanne Martin', Canal: 'Mail' },
  };
  const r = maskTicket(ticket, { patterns: [{ label: 'Commande', regex: '\\b\\d{7}\\b' }], maskFields: ['Numéro client', 'Client'] });
  assert.equal(r.summary, 'TR: Réclamation de [CLIENT_1], commande [COMMANDE_1]');
  assert.equal(r.text, [
    '# Résumé',
    '',
    'TR: Réclamation de [CLIENT_1], commande [COMMANDE_1]',
    '',
    '# Description (mail nettoyé)',
    '',
    'Bonjour,',
    '',
    'Je vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.',
    '',
    '--- Message transféré',
    'De : [CLIENT_1] <[EMAIL_1]>',
    'Date : lundi 30 novembre 2026 18:42',
    'Objet : Commande [COMMANDE_1] jamais reçue',
    '',
    'Bonjour,',
    '',
    "J'ai passé la commande [COMMANDE_1] et je n'ai toujours rien reçu.",
    'Mon adresse : [ADRESSE_1]. Vous pouvez me joindre au [TEL_1].',
    '',
    '# Commentaires',
    '',
    '## Hugo Lefèvre',
    '',
    'Camille Roux m’a dit que Mme [CLIENT_1] rappellera au [TEL_1].',
    '',
    '## Camille Roux (Service client)',
    '',
    'Numéro client [MASQUE_1] vérifié.',
  ].join('\n'));
  assert.deepEqual(r.sender, { name: 'Jeanne Martin', email: 'jeanne.martin@example.fr' });
  assert.deepEqual(r.dropped, { quoted: 1, signatures: 3, disclaimers: 1 });
  for (const secret of ['Jeanne', 'jeanne.martin', 'Lilas', 'Bordeaux', '06 39', '0639', '5139027', 'C-99812']) assert.ok(!r.text.includes(secret), `« ${secret} » ne doit pas partir chez l’agent`);
  checkSpans(r);
  const shown = unmask(r.text, r.items);
  assert.ok(shown.includes('De : Jeanne Martin <jeanne.martin@example.fr>'));
  assert.ok(shown.includes('Mon adresse : 14 rue des Lilas, 33000 Bordeaux. Vous pouvez me joindre au 06 39 98 12 34.'));

  // Un ancien expéditeur sans e-mail (« Service client ») n'est pas masqué partout.
  const team = maskTicket({
    description: 'Le service client a déjà répondu.\n\nLe 21/11/2026 10:00, Jeanne Martin <jeanne@example.fr> a écrit :\n> Toujours rien.\n>\n> Le 20/11/2026 09:00, Service client a écrit :\n>> Votre colis est parti.',
    reporter: ticket.reporter,
  });
  assert.ok(team.text.includes('Le service client a déjà répondu.\n\n--- Message transféré\nDe : [CLIENT_1] <[EMAIL_1]>'));
  assert.deepEqual(team.items.map((i) => i.value), ['Jeanne Martin', 'jeanne@example.fr']);

  // Sans keepReporter, le collègue est masqué lui aussi.
  const strict = maskTicket({ ...ticket, comments: [{ author: 'Hugo', body: 'Vu avec Camille Roux.' }] }, { keepReporter: false });
  assert.ok(!strict.text.includes('Camille Roux'));
  assert.match(strict.text, /Vu avec \[CLIENT_\d\]\./);
  // Ticket vide : un document lisible quand même.
  assert.equal(maskTicket(null).text, '# Résumé\n\n(sans résumé)\n\n# Description (mail nettoyé)\n\n(vide)\n\n# Commentaires\n\nAucun commentaire.');
});
