# C2PCT Card Deck - Phase 2 (Plateforme Complète & Multi-Agents)

## 🎯 Objectif de la Phase 2
Transformer le MVP de collecte de données en une plateforme SaaS internationale, multi-utilisateurs (individuel et groupe), intégrant un tableau de bord scientifique complexe et préparant le terrain pour les agents IA (Facilitateur, Coach, Créativité, Observateur).

## 🛠 Tech Stack Ajoutée
*   **Authentification:** JWT avec FastAPI (raw python-jose + bcrypt direct).
*   **Temps Réel:** WebSockets (FastAPI) + Redis Pub/Sub pour le mode Groupe.
*   **Internationalisation (i18n):** `next-intl` (Next.js) pour FR, EN, ES, AR (RTL).
*   **Exports Data (Backend):** `pandas` (CSV/Excel), `WeasyPrint` ou `ReportLab` (PDF).
*   **Data Viz (Frontend):** `Recharts` ou `Chart.js`.

---

## 📋 Task Checklist

### Étape 1 : Refonte de la Base de Données & Authentification (Backend) ✅
- [x] **Modèles SQLAlchemy (Mise à jour) :**
    - [x] Créer la table `User` avec les champs de profil : `discipline`, `niveau_etude`, `experience_ia`, `experience_recherche`, `pays`, `langue`, `role` (Admin/Participant).
    - [x] Créer la table `Workshop` (id, nom, admin_id, date_creation).
    - [x] Mettre à jour `Session` pour inclure `workshop_id`, `mode` (Individuel/Groupe), `status`.
    - [x] Créer la table de liaison `SessionParticipants` pour les groupes de 4 à 6 personnes.
    - [x] `Interactions` → stockées en JSONB dans `sessions.card_sequence` (conforme aux Guidelines).
- [x] **Alembic :** Migration `a81e886d8384` générée et appliquée avec succès.
- [x] **Authentification (API) :** Routes `/auth/register`, `/auth/login`, `/auth/me` opérationnelles. JWT retourné à chaque login/register. 14/14 tests passent.



### Étape 2 : Internationalisation & Interface Utilisateur (Frontend) ✅
- [x] **Configuration i18n :** `next-intl` installé et configuré (FR, EN, ES, AR). Middleware proxy configuré.
- [x] **Support RTL :** `dir="rtl"` activé dynamiquement dans le layout `[locale]` pour l"Arabe.
- [x] **Pages d"Authentification :** Pages `/login` et `/register` (2 étapes avec profil complet) créées avec traductions complètes.
- [x] **Tableau de bord Utilisateur :** Vue `/dashboard` implémentée listant les sessions complétées et les défis (phases C2PCT).
- [x] **Pages Principales Refondues :** `cards`, `complete` et `landing` migrées vers le système de routage international avec hooks `next-intl`.


### Étape 3 : Mode Individuel & Introduction IA ✅
- [x] **Workflow Frontend :** Tunnel de session complété (saisie de réponse, évaluation, feedback AI mocké).
- [x] **API Réponses :** Route POST `/api/sessions/{id}/coach` créée avec sauvegarde incrémentale en base.
- [x] **Agent Coach Cognitif (Base) :** Mock intelligent intégré analysant la longueur de réponse et la phase courante pour renvoyer un conseil de relance.

### Étape 4 : Mode Groupe (Temps Réel) ✅
- [x] **Architecture WebSockets :** Gestionnaire FastAPI WebSocket + Redis PubSub implémentés (`ws_router.py`, `redis.py`).
- [x] **Lobby & Synchronisation :** Page `/lobby` pour héberger/rejoindre via code à 6 chiffres.
- [x] **Cartes Partagées :** Synchronisation de `draw_card` et `next_phase` via WebSockets.
- [x] **Zone de Collaboration :** Espace `textarea` partagé et Chat Room d'équipe sur `/group`.
- [x] **Synthèse Collective :** Endpoint `/api/groups/{id}/summary` créé pour la génération finale du rapport.

### Étape 5 : Dashboard Scientifique (Admin/Chercheur) ✅
- [x] **API Statistiques :** Routes sécurisées (`require_admin`) `/api/admin/stats/overview` créées, agrégant sessions, durée moyenne et démographie.
- [x] **UI Dashboard :** Page `/admin` créée dans Next.js avec `Recharts` (PieChart disciplines + BarChart modes).
- [x] **Moteur d'Export :** Endpoints `/api/admin/export/csv` et `/export/excel` implémentés avec `pandas` + `openpyxl`.
- [x] **Export PDF :** Stylesheet `@media print` (`export.css`) permettant l'export des graphiques Recharts en PDF via le navigateur.

---

## 🚨 Règles pour l'Agent IA (Rappels)
*   **Base de Données :** Toute modification de schéma DOIT passer par Alembic (`alembic revision --autogenerate -m "description"`).
*   **WebSockets :** Gérer proprement les déconnexions pour éviter les fuites de mémoire.
*   **i18n :** Ne pas coder de texte en dur dans les composants React. Utiliser systématiquement les clés de traduction.
*   **Validation :** Valider strictement les entrées d'inscription avec Pydantic pour s'assurer que les données démographiques (pays, langue, niveau) sont standardisées.