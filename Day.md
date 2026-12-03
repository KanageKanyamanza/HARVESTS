--- Plan d'intégration de l'offre d'approvisionnement professionnel (prototype alpha) ---
Analyse du prototype https://harvests-alpha.vercel.app et note de décision chiffrée : docs/HARVESTS_Integration_Prototype_Alpha.pdf. Numérotation reprise à la suite du Jour 86 du bloc AfriBaPay (les anciens Jours 75-100 ont été décalés de +12 ; le PDF référence l'ancienne numérotation). Deux scénarios : **rapide** (12 jours — 87, 88, 89, 90, 93, 94, 95, 96, 97, 100, 107, 109) pour une démonstration commerciale ; **complet** (26 jours — 87 à 112) pour une version facturable. Les jours marqués « complet » seul se sautent dans le scénario rapide ; la numérotation n'est pas compressée pour autant.

**Décision (02/12/2026) — un compte professionnel = un seul établissement.** L'option « plusieurs mini-comptes / plusieurs établissements » est retirée du périmètre : pas de multiplication d'établissements, pas de sélecteur, pas de droits délégués. Le socle créé au Jour 88 (`Organization`, `Establishment`, `Order.establishment`) reste dans le code, inutilisé et non exposé (ni API, ni interface), pour un futur lointain ; ne le brancher que sur une nouvelle décision explicite.

Jour 89 — Accès B2B : un seul établissement par compte (clos · rapide + complet)
`User.subscriptionFeatures.b2bAccess` appliqué comme garde-fou : plans standard (`medium`) et premium (`priority`) autorisés, gratuit (`limited`) refusé avec message traduit fr/en ; comptes de test restaurateur exemptés. Garde sur les routes B2B restaurateur et sur POST `/api/v1/orders` pour les restaurateurs, défense aussi au niveau des services de commande ; `b2bAccess` remis à `limited` à la résiliation/expiration (post-save et `Subscription.expireOverdue`). Aucun `Membership`, aucun `X-Establishment-Id`, aucun sélecteur : socle du Jour 88 toujours dormant. Audit 03/12/2026 : expiration rendue effective par un job horaire (`subscriptionExpiryService`, désactivable en multi-instances), abonnement encore `active` mais déjà échu non re-granti à la sauvegarde, et renouvellement après échéance qui repart de maintenant (plus de date de fin passée).

Jour 90 — Produit B2B : unité de vente, minimum, provenance (à faire · rapide + complet)
Étendre `Product` : unité de vente normalisée (`kg`, `botte`, `cagette`, `pièce`) avec facteur de conversion, réactivation de `minimumOrderQuantity` (présent mais neutralisé), provenance structurée (zone, localité, distance) au lieu du seul lien `producer`. Reprendre l'affichage du prototype : prix à l'unité de vente et minimum indiqué sur la fiche.

Jour 91 — Calendrier saisonnier : modèle (à faire · complet)
Créer `Seasonality` (produit, mois de disponibilité, état `pleine saison` / `toute l'année` / `fin de saison` / `hors saison`) et la table de substitutions (produit proposé, écart de prix). Aucun champ saisonnier n'existe dans `product/` : tout est à créer.

Jour 92 — Saisonnalité : saisie et affichage (à faire · complet)
Écran vendeur/admin pour déclarer les saisons et les substitutions ; calendrier sur la fiche produit et badge de disponibilité dans le marché. Prévoir l'alerte de fin de saison qui déclenche la proposition de substitution.

Jour 93 — Programme d'approvisionnement : modèles (à faire · rapide + complet)
Créer `SupplyProgram` (établissement unique du compte, nom, rythme, jours, créneau, adresse, statut `active` / `paused` / `cancelled`), `SupplyProgramLine` (produit, quantité, unité, prix de référence) et `DeliveryOccurrence` (date, statut, contenu figé au cut-off, clé d'idempotence programme + date). Ne pas réutiliser `Subscription` : c'est un abonnement SaaS vendeur, sans lien avec l'approvisionnement.

Jour 94 — Heure limite, génération et rappels (à faire · rapide + complet)
Générer les occurrences à partir des programmes (rythme + jours), geler le contenu à 18h00 la veille, envoyer un rappel à 16h00. Le dépôt n'a aucun ordonnanceur : ajouter un worker planifié (script `node` + cron système ou tâche hébergée) avec verrou d'idempotence et journal d'exécution.

Jour 95 — Écran « Mon programme » : création (à faire · rapide + complet)
Créer un programme depuis un modèle ou depuis le marché : produits, quantités, rythme, créneau, adresse. Afficher le prix indicatif par livraison et la prochaine date. Route `/restaurateur/programmes/nouveau`, service et namespace de traduction dédiés.

Jour 96 — Écran « Mon programme » : ajustement (à faire · rapide + complet)
Modifier les quantités d'une occurrence, sauter une livraison, mettre le programme en pause, consulter l'historique. Bloquer les modifications après le cut-off avec un message explicite. C'est le geste central du prototype : il doit tenir en une action.

Jour 97 — Marché professionnel : parcours d'achat (à faire · rapide + complet)
Page `/restaurateur/marche` : filtres catégorie / disponibilité / provenance, fiche produit avec minimum de commande et prix à l'unité de vente, ajout au programme en un geste. Réutiliser `restaurateurController.discoverSuppliers` (déjà implémenté) plutôt que recréer un annuaire.

Jour 98 — Marché professionnel : saisonnalité et substitutions (à faire · complet)
Afficher l'état de disponibilité, le calendrier et la substitution proposée dans le marché et dans le programme. Permettre d'accepter, refuser ou remplacer une substitution depuis la ligne concernée.

Jour 99 — Créneaux de livraison et capacité (à faire · complet)
Créer `DeliverySlot` (date, plage 5h–8h / 8h–11h, zone, capacité en commandes et en poids, statut `open` / `full` / `closed`), réserver le créneau à la création de l'occurrence, verrouiller contre le double booking. Relier aux `Transporter.serviceAreas` et `fleet` existants ; `Order.delivery.specialRequirements.timeWindow` n'est qu'un texte libre et ne suffit pas.

Jour 100 — Frais de livraison et TVA, côté serveur (à faire · rapide + complet)
`deliveryService.calculateDeliveryFee` renvoie aujourd'hui toujours 0 et les frais sont réglés en espèces au livreur. Implémenter la règle retenue (livraison incluse dès 25 000 FCFA, sinon 2 500 FCFA) dans `orderService.createOrder` et `estimateOrderCosts`, remplacer le `taxes = 0` codé en dur par un calcul de TVA limité aux frais de livraison, et faire apparaître le détail sur le récapitulatif et sur la facture.

Jour 101 — Réception : contrôle des poids (à faire · complet)
Ajouter `receivedWeight` par ligne, comparer au poids théorique (`Order.totalWeight`), définir un seuil de tolérance, accepter photos et commentaire. Écran de réception accessible depuis la livraison du jour.

Jour 102 — Écarts : avoir et remplacement (à faire · complet)
Workflow `open` / `review` / `accepted` / `rejected` / `resolved`, impact sur la facture du mois (avoir) ou remplacement à la livraison suivante, notification au fournisseur. Le statut `disputed` existe déjà mais sans aucun traitement derrière.

Jour 103 — Facture mensuelle : agrégation (à faire · complet)
Créer `Invoice` (établissement unique du compte, période, lignes issues de plusieurs commandes, HT/TVA/TTC, échéance, statut `draft` / `issued` / `paid` / `overdue` / `void`, numérotation). Il n'existe aujourd'hui qu'un `invoiceNumber` par commande : la facture consolidée n'existe pas.

Jour 104 — Facture mensuelle : PDF et avoirs (à faire · complet)
Étendre `services/invoiceService.js`, aujourd'hui mono-commande, pour produire la facture de période avec ventilation TVA, déduction des avoirs et mentions légales. Génération à la clôture du mois et téléchargement depuis l'espace client.

Jour 105 — Encaissement par virement (à faire · complet)
`Payment.method` n'accepte que `cash` et `paypal`. Ajouter le virement (référence, date de valeur, rapprochement), les statuts de règlement et l'écran de suivi. Wave et Orange Money sont couverts par le bloc AfriBaPay (Jours 75-86) : ce jour ne traite que le virement, adapté aux encaissements des établissements.

Jour 106 — Relances et impayés (à faire · complet)
Échéances à 15 ou 30 jours, plafond par compte (`Restaurateur.paymentPreferences.creditLimit` existe déjà), relances automatiques, blocage des nouvelles livraisons au-delà du plafond. Sans cela, le crédit devient un risque non maîtrisé.

Jour 107 — Tableau de bord client B2B (à faire · rapide + complet)
Prochaines livraisons, contenu de la prochaine caisse, bouton « ajuster », état du cut-off. Compléter ou remplacer `RestaurateurDashboardNew`, qui est aujourd'hui un tableau de bord de vendeur de plats.

Jour 108 — Tableau de bord : factures et historique (à faire · complet)
Onglets factures (mois courant, statut, PDF) et historique des livraisons avec écarts signalés. Ajouter les entrées correspondantes dans `NavigationManager.jsx`.

Jour 109 — Inscription professionnelle et programmes types (à faire · rapide + complet)
Parcours d'inscription pro (type d'établissement, NINEA facultatif, quartier, téléphone), validation sous 24 h ouvrées, puis création du premier programme. Ajouter les 4 programmes prêts à l'emploi du prototype (Essentiels cuisine, Petit-déjeuner hôtel, Bar à jus, Fruits au bureau) comme modèles de départ.

Jour 110 — Pages vitrine (à faire · complet)
Pages publiques `/programmes`, `/tarifs` et déclinaison professionnelle de `/fournisseurs`, alignées sur l'identité Harvests plutôt que sur celle du prototype. Les promesses commerciales doivent correspondre à ce qui est réellement livré.

Jour 111 — Version anglaise du périmètre B2B (à faire · complet)
Nouveau namespace `b2b` (fr + en-GB) dans `frontend/src/locales`, imports et `NAMESPACES` dans `src/utils/i18n.js`, vocabulaire figé du glossaire (`Processor`, `Carrier`), montants en `FCFA`, dates au format en-GB. `npm run build` et `npm run lint` doivent passer les contrôles de parité, de glossaire et de qualité.

Jour 112 — Recette de bout en bout (à faire · complet)
Rejouer le parcours complet avec un compte de test : inscription → programme → ajustement avant et après cut-off → livraison → écart de poids → avoir → facture mensuelle → règlement. Vérifier le garde-fou d'accès B2B (compte avec et sans accès), les notifications et les cas limites (programme en pause, occurrence sautée, produit hors saison).
