# 📊 Fichiers Frontend > 500 lignes

Liste des fichiers de `frontend/src` qui dépassent 500 lignes et qui pourraient bénéficier d'une refactorisation.

> Jour 87 — liste régénérée à partir du dépôt. Les anciennes pages de commande restaurateur et d'annuaire fournisseur, supprimées au commit `55b73a4`, ne figurent plus dans ce document.

## 📋 Liste des fichiers

| Lignes | Fichier | Type | Priorité |
|--------|---------|------|----------|
| **1768** | `src/data/cropAdviceData.js` | Data | 🟢 Basse |
| **1261** | `src/data/faqData.js` | Data | 🟢 Basse |
| **1132** | `src/pages/admin/AdminUsers.jsx` | Page Admin | 🔴 Haute |
| **1086** | `src/pages/admin/AdminNewsletter.jsx` | Page Admin | 🔴 Haute |
| **995** | `src/pages/dashboard/common/SettingsPage.jsx` | Page | 🔴 Haute |
| **841** | `src/pages/admin/UserDetails.jsx` | Page Admin | 🔴 Haute |
| **832** | `src/components/admin/BlogForm.jsx` | Composant | 🟡 Moyenne |
| **760** | `src/pages/admin/AdminBlogs.jsx` | Page Admin | 🟡 Moyenne |
| **733** | `src/components/chat/ChatBot.jsx` | Composant | 🟡 Moyenne |
| **699** | `src/navigation/AppRoutes.jsx` | Navigation | 🟡 Moyenne |
| **645** | `src/pages/admin/AdminGlossary.jsx` | Page Admin | 🟡 Moyenne |
| **638** | `src/services/adminService.js` | Service | 🟢 Basse |
| **636** | `src/data/cropAdviceData.en.js` | Data | 🟢 Basse |
| **635** | `src/pages/admin/AdminBlogAnalytics.jsx` | Page Admin | 🟡 Moyenne |
| **620** | `src/pages/dashboard/producer/EditProduct.jsx` | Page | 🟡 Moyenne |
| **620** | `src/pages/dashboard/transformer/products/EditProduct.jsx` | Page | 🟡 Moyenne |
| **614** | `src/pages/BlogPage.jsx` | Page | 🟡 Moyenne |
| **610** | `src/pages/ProductDetail.jsx` | Page | 🟡 Moyenne |
| **603** | `src/components/layout/Header.jsx` | Composant | 🟡 Moyenne |
| **599** | `src/components/checkout/CheckoutSteps.jsx` | Composant | 🟡 Moyenne |
| **589** | `src/pages/admin/AdminAnalytics.jsx` | Page Admin | 🟡 Moyenne |
| **571** | `src/pages/Producers.jsx` | Page | 🟡 Moyenne |
| **528** | `src/pages/admin/AdminProducts.jsx` | Page Admin | 🟡 Moyenne |
| **524** | `src/pages/dashboard/producer/AddProduct.jsx` | Page | 🟡 Moyenne |
| **524** | `src/pages/dashboard/transformer/products/AddProduct.jsx` | Page | 🟡 Moyenne |
| **510** | `src/pages/dashboard/transformer/TransformerReviews.jsx` | Page | 🟡 Moyenne |
| **503** | `src/pages/dashboard/producer/Stats.jsx` | Page | 🟡 Moyenne |

**Total : 27 fichiers**

---

## 📊 Statistiques

- **Fichiers > 1000 lignes** : 4
- **Fichiers 700-1000 lignes** : 5
- **Fichiers 600-700 lignes** : 9
- **Fichiers 500-600 lignes** : 9

Les deux plus gros fichiers sont des données statiques (`cropAdviceData.js`, `faqData.js`) : ils ne portent pas de logique et se prêtent mal à une découpe en composants. La priorité porte donc sur les pages et composants listés ci-dessus.

---

## 🎯 Plan de refactorisation recommandé

### Phase 1 — Pages critiques (> 800 lignes)
1. `AdminUsers.jsx` et `UserDetails.jsx` : extraire les hooks de filtrage et les formulaires.
2. `AdminNewsletter.jsx` : séparer campagnes, abonnés et statistiques.
3. `SettingsPage.jsx` : diviser par section (profil, notifications, sécurité).

### Phase 2 — Composants et pages structurants (600-800 lignes)
4. `BlogForm.jsx`, `ChatBot.jsx`, `Header.jsx` : extraire la logique dans des hooks dédiés.
5. `EditProduct.jsx` (producteur / transformateur) : mutualiser le formulaire produit.
6. `AppRoutes.jsx` : répartir les déclarations de routes par domaine.

### Phase 3 — Optimisation
7. Unifier les composants similaires (`AddProduct`, `EditProduct`).
8. Extraire les données statiques volumineuses hors des bundles critiques (chargement paresseux).
9. Vérifier la lisibilité des tableaux de bord après toute découpe (`frontend/src/index.css`, plancher de lisibilité).

---

## 💡 Bonnes Pratiques

### Pour les Grands Composants

1. **Extraire la Logique**

   ```jsx
   // Avant : Tout dans le composant
   const MyComponent = () => {
     // 500+ lignes de code
   };

   // Après : Logique dans un hook
   const useMyComponentLogic = () => {
     // Logique métier
   };

   const MyComponent = () => {
     const { data, actions } = useMyComponentLogic();
     return <UI data={data} actions={actions} />;
   };
   ```

2. **Diviser en Sous-composants**

   ```jsx
   // Avant : Un gros composant
   const MyPage = () => {
     // Tout le code
   };

   // Après : Composants séparés
   const MyPage = () => (
     <>
       <PageHeader />
       <PageContent />
       <PageFooter />
     </>
   );
   ```

3. **Utiliser des Composants Réutilisables**
   - Créer une bibliothèque de composants communs
   - Réutiliser au maximum
   - Éviter la duplication

---

*Dernière mise à jour : 30/11/2026 (Jour 87)*
