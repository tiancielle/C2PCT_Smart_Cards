# C2PCT Card Deck - Roadmap : Mécaniques Éducatives & Système Multi-Agents

## 🎯 Objectif

Développer une plateforme web d'accompagnement cognitif intégrant des mécaniques de jeu avancées (Peer Justification, Worst-Case Scenario) et une architecture IA Multi-Agents (LangGraph) alimentée par Gemma (Développement) et Gemini (Production).

---

## 📋 Task Checklist

### Phase 1 : Réduction de la Charge Cognitive & Méthodologie

_Préparer une interface minimaliste et mettre en place nos règles de génération de code._

- [x] **DevOps - Structured Prompting :** Créer un fichier `prompts_library.md` contenant les templates Zero-Shot pour l'Agent IA de codage (séparation stricte de la logique métier et de l'UI/UX RTL pour l'Arabe).
- [x] **Frontend - Distribution Séquentielle :** Modifier le composant d'affichage des cartes pour ne charger que les cartes de la catégorie en cours (ex: "Comprendre le problème").
- [x] **Frontend - UI Minimaliste & Instructions :** Simplifier l'interface de l'espace de jeu. Afficher des instructions ultra-courtes (max 2 phrases).
- [x] **Frontend - Barre de Progression :** Ajouter un indicateur visuel clair montrant l'étape C2PCT actuelle pour situer l'effort cognitif.

### Phase 2 : Le Workflow "Worst-Case Scenario"

_Forcer un changement de perspective avant de concevoir la solution finale._

- [x] **Backend - Mise à jour du Schéma :** Modifier la table `Sessions` pour inclure un champ `scenario_type` (`ENUM: 'worst_case', 'best_case'`).
- [x] **Frontend - Round 1 (Le Pire Scénario) :** Implémenter l'écran demandant à l'utilisateur de créer une solution délibérément mauvaise ou exclusive avec les cartes.
- [x] **Frontend - Transition de Phase :** Créer un écran de réflexion intermédiaire ("Pourquoi cette solution était-elle mauvaise ?").
- [x] **Frontend - Round 2 (Le Scénario Idéal) :** Implémenter le deuxième round pour concevoir la solution optimale, enrichie par les erreurs du Round 1.

### Phase 3 : Mode Groupe & Justification par les Pairs

_Connecter les joueurs en temps réel et les forcer à argumenter leurs choix._

- [x] **Backend - WebSockets :** Créer un gestionnaire de salles avec FastAPI et Redis pour lier 4 à 6 participants à un même `workshop_id`.
- [x] **Frontend - Synchronisation UI :** S'assurer que le tirage/placement d'une carte apparaît instantanément sur l'écran des autres joueurs.
- [x] **Frontend - Mécanique de Justification :** Obliger le groupe à écrire _pourquoi_ une séquence de cartes est logique avant de la valider.
- [x] **Frontend - Mécanique de Vote :** Ajouter des boutons "Accepter" et "Refuser" sur l'écran des pairs (validation à l'unanimité).

### Phase 4 : Architecture IA Multi-Agents (LangGraph)

_Orchestrer le système d'accompagnement cognitif avec LangChain/LangGraph._

- [x] **Backend - Configuration LLM :** Mettre en place un wrapper de modèle dynamique (Gemma via Groq/Ollama pour l'environnement local/dev, prêt à basculer sur Gemini API pour la production).
- [x] **Backend - Définition du `State` :** Créer la classe `AgentState` (TypedDict) contenant l'historique, l'étape C2PCT, les cartes sélectionnées et les métadonnées de session.
- [x] **Backend - Nœud : Agent Facilitateur :** Créer l'agent principal (Superviseur) chargé de guider le workshop, reformuler les tâches et router les requêtes vers les autres agents si nécessaire.
- [x] **Backend - Nœud : Agent Coach Cognitif :** Créer l'expert logique. Le prompter pour analyser le raisonnement, détecter les blocages/biais, et recommander des stratégies C2PCT (Guess and Test, Make a Drawing, etc.).
- [x] **Backend - Nœud : Agent Créativité :** Créer l'expert divergent. Le prompter pour stimuler l'exploration et générer des alternatives quand le groupe stagne.
- [x] **Backend - Routage Conditionnel (Edges) :** Implémenter la logique de routage dans LangGraph pour que le Facilitateur décide quel agent doit intervenir selon le contexte.

### Phase 5 : L'Observateur Cognitif & Dashboard Scientifique

_Collecter et restituer la donnée silencieusement._

- [x] **Backend - Nœud Silencieux : Agent Observateur :** Créer un agent LangGraph qui s'exécute en parallèle (ou en fin de boucle) sans jamais répondre à l'utilisateur.
- [x] **Backend - Extraction de Données :** Prompter l'Observateur pour extraire des indicateurs (patterns, temps, stratégies) sous forme de JSON structuré.
- [x] **Backend - Insertion BDD :** Lier l'Observateur à la base de données PostgreSQL pour enregistrer automatiquement ces événements scientifiques.
- [x] **Frontend - Dashboard Admin :** Créer les vues de visualisation des statistiques et d'export (CSV, PDF, Excel) pour les chercheurs.

### Phase 6 : Intégration API & Streaming des Agents (Backend ↔ Frontend)

_Exposer le cerveau LangGraph pour une communication fluide en temps réel avec l'interface Next.js._

- [x] **Backend - Endpoint Streaming :** Créer une route (ex: WebSocket ou Server-Sent Events) pour gérer le streaming en temps réel des réponses de l'architecture Multi-Agents.
- [x] **Backend - Payload Enrichi :** Configurer les réponses de l'API pour inclure les métadonnées de l'agent actif (`agent_type: "facilitator" | "coach" | "creativity"`) en plus du texte.
- [x] **Frontend - Hook de Communication :** Implémenter le custom hook `useAgentChat.ts` pour gérer l'historique des messages, la réception du flux textuel et les états de chargement de l'IA.

### Phase 7 : Interface Visuelle Contextuelle des Agents (UI/UX)
*Remplacer le chat classique par des interventions interactives et ciblées.*

- [ ] **Frontend - Agent Facilitateur (L'Assistant Pop-up) :** Créer un système de modales non-bloquantes (façon "Uno assistant") qui s'affichent automatiquement lors des changements de phase. L'interface doit présenter les objectifs de l'étape courante, guider l'utilisateur et introduire les cartes de manière ludique.
- [ ] **Frontend - Agent Coach (Bouton "Je suis bloqué") :** Implémenter un bouton "Got stuck" toujours visible dans l'espace de jeu. 
- [ ] **Frontend - Menu des Stratégies (Coach) :** Créer le menu de sélection qui s'ouvre après avoir cliqué sur "Got stuck". Il doit afficher les 12 techniques C2PCT (Guess and Test, Make a Drawing, Use a Variable, etc.) de manière claire et cliquable.
- [ ] **Frontend - Agent Créativité (Bouton "Éclairez-moi") :** Ajouter un bouton contextuel "Enlighten me" (icône ampoule) attaché *directement* à l'interface de la carte active sur le plateau.

### Phase 8 : Flux Logique & Exécution des Actions Agents
*Connecter ces nouveaux boutons aux bons nœuds LangGraph avec le bon contexte.*

- [ ] **Frontend/Backend - Déclencheurs du Facilitateur :** Câbler le frontend pour qu'il appelle le nœud `Facilitateur` de LangGraph à chaque changement d'état du jeu (ex: passage de la Phase Comprendre à la Phase Décomposer) afin de générer le texte du pop-up d'assistance.
- [ ] **Frontend/Backend - Flux du Coach Cognitif :** Configurer la requête API pour que, lorsque l'utilisateur sélectionne une technique dans le menu "Got stuck" (ex: *Make a List*), le backend instruise le Coach IA d'utiliser *strictement* cette méthode pour formuler son aide.
- [ ] **Frontend/Backend - Flux de l'Agent Créativité :** Câbler le bouton "Enlighten me" pour qu'il envoie automatiquement à l'Agent Créativité (via l'API) le contenu de la *carte spécifique* que l'utilisateur est en train de regarder, afin de générer des idées alternatives hyper-ciblées.
- [ ] **Frontend - Affichage des Résultats :** Créer la modale ou le tiroir (drawer) qui affichera la réponse finale générée par le Coach ou l'Agent Créativité après avoir cliqué sur leurs boutons respectifs.