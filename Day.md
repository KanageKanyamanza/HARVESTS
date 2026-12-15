--- Plan d'intégration de l'offre d'approvisionnement professionnel (prototype alpha) ---
Analyse du prototype https://harvests-alpha.vercel.app et note de décision chiffrée : docs/HARVESTS_Integration_Prototype_Alpha.pdf. Numérotation reprise à la suite du Jour 86 du bloc AfriBaPay (les anciens Jours 75-100 ont été décalés de +12 ; le PDF référence l'ancienne numérotation). Deux scénarios : **rapide** (15 jours — 87, 88, 90, 93, 94, 95, 96, 97, 98, 99, 100, 103, 110, 112) pour une démonstration commerciale ; **complet** (29 jours — 87 à 115) pour une version facturable. Les jours marqués « complet » seul se sautent dans le scénario rapide ; la numérotation n'est pas compressée pour autant. **Renumérotation du 14/12/2026 :** les 3 jours de la refonte « paniers » sont insérés en 98-100 ; les anciens Jours 98-112 deviennent 101-115 (+3).

**Jours clos dans ce bloc :** les Jours 89 (02/12/2026) — garde-fou d'accès B2B, audit 03/12/2026 (expiration effective du retrait d'accès, renouvellement après échéance) ; 90 (04/12/2026) — unité de vente B2B avec facteur de conversion, minimum de commande appliqué, provenance structurée et fiche produit affichant prix à l'unité et minimum ; 91 (07/12/2026) — modèle de calendrier saisonnier (mois de disponibilité, état de saison) et table de substitutions (produit proposé, écart de prix) ; 92 (08/12/2026) — saisie vendeur/admin de la saisonnalité, calendrier et badge sur la fiche produit, alerte de fin de saison avec substitutions proposées ; 93 (09/12/2026) — modèles du programme d'approvisionnement (programme récurrent, lignes produit, occurrences datées avec contenu figé et clé d'idempotence), sans routes ni écrans ; 94 (10/12/2026) — génération des occurrences selon le rythme, gel du contenu à 18 h la veille, rappel à 16 h et worker planifié avec verrou d'idempotence et journal d'exécution ; 95 (10/12/2026) — écran de création d'un programme (modèle ou marché, rythme, créneau, adresse, prix indicatif et prochaine date) ; 96 (10/12/2026) — ajustement des quantités, saut d'une livraison, pause du programme, historique et blocage explicite après le cut-off ; 97 (11/12/2026) — marché professionnel (filtres catégorie / disponibilité / provenance, fiche avec minimum et prix à l'unité, ajout au programme en un geste).

**Décision (02/12/2026) — un compte professionnel = un seul établissement.** L'option « plusieurs mini-comptes / plusieurs établissements » est retirée du périmètre : pas de multiplication d'établissements, pas de sélecteur, pas de droits délégués. Le socle créé au Jour 88 (`Organization`, `Establishment`, `Order.establishment`) reste dans le code, inutilisé et non exposé (ni API, ni interface), pour un futur lointain ; ne le brancher que sur une nouvelle décision explicite.

**Décision (14/12/2026) — « Mon programme » devient un système de paniers, composés par les producteurs et les admins.** Comme les paniers préparés en supermarché : un panier regroupe plusieurs produits (quantités fixées), avec un nom, une photo, un prix et une description. **Le client ne compose plus son programme** : il choisit un panier dans un catalogue et s'y abonne. Conséquences sur les jours clos :

- Jour 95 (création d'un programme par le client) et Jour 97 (« ajout au programme en un geste » depuis le marché) : la composition côté client est retirée ; l'écran de création devient un écran d'abonnement à un panier. Le marché professionnel reste consultable.
- Jours 93, 94 et 96 : le moteur est conservé (`SupplyProgram` = abonnement du client, occurrences, gel à 18 h la veille, rappel 16 h, saut, pause, historique). Les lignes de l'abonnement sont désormais recopiées depuis le panier, plus saisies par le client.
- Hypothèses à confirmer (Lead produit) : (1) un producteur ne compose qu'avec ses propres produits, un admin peut composer un panier multi-producteurs ; (2) le prix du panier est fixé par son créateur (pas la simple somme des lignes) ; (3) le client garde le rythme, le créneau, l'adresse, le nombre de paniers par livraison, le saut et la pause, mais ne modifie pas le contenu ; (4) une modification du panier par son créateur ne s'applique qu'aux occurrences non encore gelées ; (5) un panier peut être publié, masqué ou archivé, et un panier archivé ne prend plus de nouveaux abonnés sans casser les abonnements en cours.

(les anciens Jours 95-97 sont clos — voir la note en tête)

Jour 98 — Paniers : modèle et API producteur / admin (à faire · rapide + complet)
Créer `Basket` (nom, description, photo, créateur `producer` ou `admin`, lignes produit avec quantité et unité de vente du Jour 90, prix du panier, rythmes proposés, statut `draft` / `published` / `hidden` / `archived`, version). Routes de création, modification, publication et archivage réservées au producteur propriétaire et aux admins ; contrôle côté serveur qu'un producteur n'ajoute que ses propres produits et que chaque ligne respecte le minimum de commande. Relier `SupplyProgram` à un `basket` (et à sa version) ; les anciens programmes composés par le client restent lisibles mais ne peuvent plus être créés.

Jour 99 — Paniers : écrans de composition producteur et admin (à faire · rapide + complet)
Écran « Mes paniers » dans l'espace producteur et écran de gestion dans l'admin : composer le panier depuis le catalogue (recherche, quantité, unité), prévisualiser le prix et le poids, publier, masquer, archiver, dupliquer. Avertir quand un produit du panier passe hors saison (Jours 91-92) et proposer la substitution enregistrée. Afficher le nombre d'abonnés actifs par panier.

Jour 100 — Paniers : catalogue client et refonte de « Mon programme » (à faire · rapide + complet)
Remplacer l'écran de création du Jour 95 par un catalogue de paniers publiés (filtres catégorie / producteur / prix, fiche panier avec contenu, poids, prix et rythmes proposés) et un parcours d'abonnement : choix du panier, nombre de paniers, rythme, créneau, adresse, prochaine date. « Mon programme » liste les abonnements du client et réutilise saut, pause, historique et blocage après cut-off du Jour 96 ; le réglage des lignes produit est retiré. Retirer « ajout au programme » de la fiche du marché professionnel (Jour 97). Recopier le contenu du panier dans l'occurrence au moment du gel, pour qu'une modification ultérieure du panier ne réécrive pas une livraison déjà figée.

Jour 101 — Marché professionnel : saisonnalité et substitutions (à faire · complet)
Afficher l'état de disponibilité, le calendrier et la substitution proposée dans le marché et dans les paniers. La décision d'accepter, refuser ou remplacer une substitution revient au créateur du panier (producteur ou admin) ; le client est seulement informé du changement sur sa prochaine livraison.

Jour 102 — Créneaux de livraison et capacité (à faire · complet)
Créer `DeliverySlot` (date, plage 5h–8h / 8h–11h, zone, capacité en commandes et en poids, statut `open` / `full` / `closed`), réserver le créneau à la création de l'occurrence, verrouiller contre le double booking. Relier aux `Transporter.serviceAreas` et `fleet` existants ; `Order.delivery.specialRequirements.timeWindow` n'est qu'un texte libre et ne suffit pas.

Jour 103 — Frais de livraison et TVA, côté serveur (à faire · rapide + complet)
`deliveryService.calculateDeliveryFee` renvoie aujourd'hui toujours 0 et les frais sont réglés en espèces au livreur. Implémenter la règle retenue (livraison incluse dès 25 000 FCFA, sinon 2 500 FCFA) dans `orderService.createOrder` et `estimateOrderCosts`, remplacer le `taxes = 0` codé en dur par un calcul de TVA limité aux frais de livraison, et faire apparaître le détail sur le récapitulatif et sur la facture.

Jour 104 — Réception : contrôle des poids (à faire · complet)
Ajouter `receivedWeight` par ligne, comparer au poids théorique (`Order.totalWeight`), définir un seuil de tolérance, accepter photos et commentaire. Écran de réception accessible depuis la livraison du jour.

Jour 105 — Écarts : avoir et remplacement (à faire · complet)
Workflow `open` / `review` / `accepted` / `rejected` / `resolved`, impact sur la facture du mois (avoir) ou remplacement à la livraison suivante, notification au fournisseur. Le statut `disputed` existe déjà mais sans aucun traitement derrière.

Jour 106 — Facture mensuelle : agrégation (à faire · complet)
Créer `Invoice` (établissement unique du compte, période, lignes issues de plusieurs commandes, HT/TVA/TTC, échéance, statut `draft` / `issued` / `paid` / `overdue` / `void`, numérotation). Il n'existe aujourd'hui qu'un `invoiceNumber` par commande : la facture consolidée n'existe pas.

Jour 107 — Facture mensuelle : PDF et avoirs (à faire · complet)
Étendre `services/invoiceService.js`, aujourd'hui mono-commande, pour produire la facture de période avec ventilation TVA, déduction des avoirs et mentions légales. Génération à la clôture du mois et téléchargement depuis l'espace client.

Jour 108 — Encaissement par virement (à faire · complet)
`Payment.method` n'accepte que `cash` et `paypal`. Ajouter le virement (référence, date de valeur, rapprochement), les statuts de règlement et l'écran de suivi. Wave et Orange Money sont couverts par le bloc AfriBaPay (Jours 75-86) : ce jour ne traite que le virement, adapté aux encaissements des établissements.

Jour 109 — Relances et impayés (à faire · complet)
Échéances à 15 ou 30 jours, plafond par compte (`Restaurateur.paymentPreferences.creditLimit` existe déjà), relances automatiques, blocage des nouvelles livraisons au-delà du plafond. Sans cela, le crédit devient un risque non maîtrisé.

Jour 110 — Tableau de bord client B2B (à faire · rapide + complet)
Prochaines livraisons, paniers abonnés et contenu du prochain panier, boutons « sauter » / « pause » / « changer le nombre de paniers », état du cut-off. Compléter ou remplacer `RestaurateurDashboardNew`, qui est aujourd'hui un tableau de bord de vendeur de plats.

Jour 111 — Tableau de bord : factures et historique (à faire · complet)
Onglets factures (mois courant, statut, PDF) et historique des livraisons avec écarts signalés. Ajouter les entrées correspondantes dans `NavigationManager.jsx`.

Jour 112 — Inscription professionnelle et paniers de départ (à faire · rapide + complet)
Parcours d'inscription pro (type d'établissement, NINEA facultatif, quartier, téléphone), validation sous 24 h ouvrées, puis abonnement au premier panier. Créer côté admin les 4 paniers de départ inspirés du prototype (Essentiels cuisine, Petit-déjeuner hôtel, Bar à jus, Fruits au bureau), publiés dans le catalogue.

Jour 113 — Pages vitrine (à faire · complet)
Pages publiques `/paniers`, `/tarifs` et déclinaison professionnelle de `/fournisseurs` (dont « composer vos paniers » pour les producteurs), alignées sur l'identité Harvests plutôt que sur celle du prototype. Les promesses commerciales doivent correspondre à ce qui est réellement livré.

Jour 114 — Version anglaise du périmètre B2B (à faire · complet)
Nouveau namespace `b2b` (fr + en-GB) dans `frontend/src/locales`, imports et `NAMESPACES` dans `src/utils/i18n.js`, vocabulaire figé du glossaire (`Processor`, `Carrier`, et un terme fixé pour « panier »), montants en `FCFA`, dates au format en-GB. `npm run build` et `npm run lint` doivent passer les contrôles de parité, de glossaire et de qualité.

Jour 115 — Recette de bout en bout (à faire · complet)
Rejouer le parcours complet avec des comptes de test : producteur compose et publie un panier → admin compose un panier multi-producteurs → inscription pro → abonnement à un panier → saut et pause avant et après cut-off → modification du panier par son créateur (sans effet sur l'occurrence gelée) → livraison → écart de poids → avoir → facture mensuelle → règlement. Vérifier le garde-fou d'accès B2B (compte avec et sans accès), qu'un client ne peut ni créer ni modifier un panier, qu'un producteur ne peut pas toucher au panier d'un autre, les notifications et les cas limites (abonnement en pause, occurrence sautée, produit hors saison, panier archivé).
