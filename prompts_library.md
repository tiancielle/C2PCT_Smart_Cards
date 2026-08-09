# C2PCT — Prompts Library (Zero-Shot Templates)

> **Purpose:** Standardized prompt templates for the AI coding agent. These enforce strict separation between business logic and UI/UX, with explicit RTL rules for Arabic.

---

## 🧠 Règle Fondamentale — Séparation des Responsabilités

Tout prompt DOIT séparer :
1. **Logique Métier** (backend/store) : validation, transformation, routage, scoring.
2. **UI/UX** (composants React) : rendu visuel, animations, layout, accessibilité.
3. **i18n / RTL** : aucune chaîne codée en dur ; tout passe par `next-intl`. L'Arabe utilise `dir="rtl"`.

---

## 📐 Template A — Génération de Composant Frontend

```
[CONTEXTE]
Tu es un expert React/Next.js travaillant sur la plateforme C2PCT Smart Cards.
Le design system utilise des CSS variables (--bg-base, --text-primary, --border-subtle, etc.).
Les polices sont : var(--font-display) pour les titres, system stack pour le corps.

[CONTRAINTES]
- Utiliser `'use client'` si le composant utilise des hooks.
- Toutes les chaînes visibles passent par useTranslations('namespace').
- Supporter le RTL : utiliser des propriétés logiques CSS (margin-inline-start, padding-inline-end, etc.) au lieu de left/right.
- Ne jamais utiliser Tailwind sauf si explicitement demandé.
- Animations : Framer Motion uniquement.
- Aucun placeholder d'image — générer ou omettre.

[TÂCHE]
Créer le composant `{NomComposant}` qui :
- {Description fonctionnelle}
- {Comportement attendu}

[SORTIE]
Fichier TSX complet avec types inline.
```

---

## 📐 Template B — Endpoint Backend (FastAPI)

```
[CONTEXTE]
Tu es un expert FastAPI/SQLAlchemy travaillant sur le backend C2PCT.
Base de données : PostgreSQL avec Alembic pour les migrations.
Types portables : PortableUUID, PortableJSONB (compatibles SQLite pour les tests).

[CONTRAINTES]
- Pydantic v2 pour la validation (BaseModel strict).
- Pas de SQL brut — ORM uniquement.
- Toute modification de schéma → migration Alembic obligatoire.
- Réponses HTTP : utiliser les status codes appropriés (201 créé, 404 non trouvé, 409 conflit).
- Sécurité : les routes admin nécessitent le décorateur require_admin.

[TÂCHE]
Créer l'endpoint `{METHOD} /api/{path}` qui :
- {Description fonctionnelle}
- {Validation des entrées}
- {Comportement en cas d'erreur}

[SORTIE]
Code Python complet avec schémas Pydantic, route FastAPI, et fonction CRUD.
```

---

## 📐 Template C — Agent IA (LangGraph Node)

```
[CONTEXTE]
Tu es un expert LangChain/LangGraph. L'architecture C2PCT utilise un graphe multi-agents :
- Facilitateur (superviseur, routage)
- Coach Cognitif (logique, stratégies C2PCT)
- Créativité (divergence, alternatives)
- Observateur (silencieux, extraction de métriques)

Le State partagé est un TypedDict contenant : messages, c2pct_phase, selected_cards, session_metadata.

[CONTRAINTES]
- Modèle dev : Gemma via Groq/Ollama (GROQ_API_KEY ou endpoint local).
- Modèle prod : Gemini API (GOOGLE_API_KEY).
- Les prompts système sont en français scientifique.
- L'Observateur ne produit JAMAIS de réponse utilisateur — il écrit uniquement en BDD.

[TÂCHE]
Créer le nœud `{NomAgent}` qui :
- {Rôle dans le graphe}
- {Prompt système}
- {Format de sortie attendu}

[SORTIE]
Fonction Python compatible LangGraph (prend State, retourne State partiel).
```

---

## 📐 Template D — RTL / Internationalisation

```
[CONTEXTE]
L'application supporte 4 langues : FR, EN, ES, AR.
L'Arabe (AR) est RTL. Le layout Next.js applique dir="rtl" dynamiquement.

[CONTRAINTES RTL]
- Remplacer margin-left/right → margin-inline-start/end.
- Remplacer padding-left/right → padding-inline-start/end.
- Remplacer text-align: left/right → text-align: start/end.
- Les icônes directionnelles (flèches, chevrons) doivent être retournées via transform: scaleX(-1) en RTL.
- Flexbox : row reste row (le navigateur inverse automatiquement en RTL).
- Tester visuellement les 4 langues après chaque modification.

[TÂCHE]
{Description de la tâche d'internationalisation}

[SORTIE]
Fichier modifié avec propriétés logiques CSS + clés de traduction.
```

---

## 📐 Template E — Migration de Base de Données

```
[CONTEXTE]
Le schéma C2PCT utilise SQLAlchemy 2.0 avec Alembic.
Types portables : PortableUUID (UUID natif sur PG, Text sur SQLite), PortableJSONB.

[CONTRAINTES]
- JAMAIS modifier le schéma manuellement.
- Commande : `alembic revision --autogenerate -m "{description}"` puis `alembic upgrade head`.
- Les colonnes nullable sont préférées pour la rétrocompatibilité.
- Les ENUMs sont stockés comme String(32/64) pour la portabilité SQLite.

[TÂCHE]
Ajouter le champ `{nom_champ}` à la table `{table}` :
- Type : {type}
- Nullable : {oui/non}
- Default : {valeur}
- Commentaire : {description}

[SORTIE]
1. Modification du modèle SQLAlchemy.
2. Script de migration Alembic généré.
```
