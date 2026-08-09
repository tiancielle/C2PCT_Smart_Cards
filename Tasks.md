# C2PCT Card Deck - Roadmap : Mécaniques Éducatives & Système Multi-Agents

## 🎯 Objectif
Développer une plateforme web d'accompagnement cognitif intégrant des mécaniques de jeu avancées (Peer Justification, Worst-Case Scenario) et une architecture IA Multi-Agents (LangGraph) alimentée par Gemma (Développement) et Gemini (Production).

---

## 📋 Task Checklist

### Phase 1 : Réduction de la Charge Cognitive & Méthodologie
*Préparer une interface minimaliste et mettre en place nos règles de génération de code.*

- [x] **DevOps - Structured Prompting :** Créer un fichier `prompts_library.md` contenant les templates Zero-Shot pour l'Agent IA de codage (séparation stricte de la logique métier et de l'UI/UX RTL pour l'Arabe).
- [x] **Frontend - Distribution Séquentielle :** Modifier le composant d'affichage des cartes pour ne charger que les cartes de la catégorie en cours (ex: "Comprendre le problème").
- [x] **Frontend - UI Minimaliste & Instructions :** Simplifier l'interface de l'espace de jeu. Afficher des instructions ultra-courtes (max 2 phrases).
- [x] **Frontend - Barre de Progression :** Ajouter un indicateur visuel clair montrant l'étape C2PCT actuelle pour situer l'effort cognitif.

### Phase 2 : Le Workflow "Worst-Case Scenario"
*Forcer un changement de perspective avant de concevoir la solution finale.*

- [x] **Backend - Mise à jour du Schéma :** Modifier la table `Sessions` pour inclure un champ `scenario_type` (`ENUM: 'worst_case', 'best_case'`).
- [x] **Frontend - Round 1 (Le Pire Scénario) :** Implémenter l'écran demandant à l'utilisateur de créer une solution délibérément mauvaise ou exclusive avec les cartes.
- [x] **Frontend - Transition de Phase :** Créer un écran de réflexion intermédiaire ("Pourquoi cette solution était-elle mauvaise ?").
- [x] **Frontend - Round 2 (Le Scénario Idéal) :** Implémenter le deuxième round pour concevoir la solution optimale, enrichie par les erreurs du Round 1.

### Phase 3 : Mode Groupe & Justification par les Pairs
*Connecter les joueurs en temps réel et les forcer à argumenter leurs choix.*

- [x] **Backend - WebSockets :** Créer un gestionnaire de salles avec FastAPI et Redis pour lier 4 à 6 participants à un même `workshop_id`.
- [x] **Frontend - Synchronisation UI :** S'assurer que le tirage/placement d'une carte apparaît instantanément sur l'écran des autres joueurs.
- [x] **Frontend - Mécanique de Justification :** Obliger le groupe à écrire *pourquoi* une séquence de cartes est logique avant de la valider.
- [x] **Frontend - Mécanique de Vote :** Ajouter des boutons "Accepter" et "Refuser" sur l'écran des pairs (validation à l'unanimité).

### Phase 4 : Architecture IA Multi-Agents (LangGraph)
*Orchestrer le système d'accompagnement cognitif avec LangChain/LangGraph.*

- [x] **Backend - Configuration LLM :** Mettre en place un wrapper de modèle dynamique (Gemma via Groq/Ollama pour l'environnement local/dev, prêt à basculer sur Gemini API pour la production).
- [x] **Backend - Définition du `State` :** Créer la classe `AgentState` (TypedDict) contenant l'historique, l'étape C2PCT, les cartes sélectionnées et les métadonnées de session.
- [x] **Backend - Nœud : Agent Facilitateur :** Créer l'agent principal (Superviseur) chargé de guider le workshop, reformuler les tâches et router les requêtes vers les autres agents si nécessaire.
- [x] **Backend - Nœud : Agent Coach Cognitif :** Créer l'expert logique. Le prompter pour analyser le raisonnement, détecter les blocages/biais, et recommander des stratégies C2PCT (Guess and Test, Make a Drawing, etc.).
- [x] **Backend - Nœud : Agent Créativité :** Créer l'expert divergent. Le prompter pour stimuler l'exploration et générer des alternatives quand le groupe stagne.
- [x] **Backend - Routage Conditionnel (Edges) :** Implémenter la logique de routage dans LangGraph pour que le Facilitateur décide quel agent doit intervenir selon le contexte.

### Phase 5 : L'Observateur Cognitif & Dashboard Scientifique
*Collecter et restituer la donnée silencieusement.*

- [x] **Backend - Nœud Silencieux : Agent Observateur :** Créer un agent LangGraph qui s'exécute en parallèle (ou en fin de boucle) sans jamais répondre à l'utilisateur.
- [x] **Backend - Extraction de Données :** Prompter l'Observateur pour extraire des indicateurs (patterns, temps, stratégies) sous forme de JSON structuré.
- [x] **Backend - Insertion BDD :** Lier l'Observateur à la base de données PostgreSQL pour enregistrer automatiquement ces événements scientifiques.
- [x] **Frontend - Dashboard Admin :** Créer les vues de visualisation des statistiques et d'export (CSV, PDF, Excel) pour les chercheurs.