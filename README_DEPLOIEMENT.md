# C2PCT Smart Cards : installation, déploiement et exploitation

Ce guide est destiné à l'équipe qui reprend la plateforme. Il couvre l'installation locale, les variables d'environnement, la mise en service d'un serveur, le déploiement continu, ainsi que la sauvegarde et la restauration.

Le fonctionnement de l'application (pages, rôles, données de recherche) est décrit dans [README.md](README.md).

Toutes les valeurs de ce guide sont fictives (`c2pct.example.org`, `example-org`, etc.). Aucun secret ne doit être écrit dans le dépôt : les secrets vont dans le fichier `.env` du serveur (jamais versionné) ou dans les secrets GitHub.

---

## 1. Vue d'ensemble

```
Visiteur ──HTTPS──► Cloudflare ──HTTPS (Full strict)──► Caddy (ports 80/443 du serveur)
                                                          │  /api/*, /auth/*, /health, WebSocket /api/ws/...
                                                          ├──► backend  (FastAPI, gunicorn 1 worker)
                                                          │      └── migrations Alembic au démarrage
                                                          └──► frontend (Next.js, tout le reste)
             worker (tâches de fond : Observer, e-mails) ──┐
             backend ────────────────────────────────────── PostgreSQL 16 (aucun port publié)
             IA : Mistral (LLM_PROVIDER=mistral)
```

| Élément | Où |
|---|---|
| Pile locale | `docker-compose.yml` (db, backend, worker, frontend ; Ollama en option) |
| Pile serveur | `docker-compose.prod.yml` (caddy, frontend, backend, worker, db) |
| Proxy, HTTPS, en-têtes de sécurité | `Caddyfile` |
| Images | `ghcr.io/<propriétaire>/c2pct-backend:<SHA>` et `c2pct-frontend:<SHA>` |
| Intégration continue | `.github/workflows/ci.yml` (lint, types, tests, migrations) |
| Déploiement continu | `.github/workflows/deploy.yml`, `.github/scripts/` |
| Scripts serveur | `deploy/setup-server.sh`, `deploy/deploy.sh`, `deploy/backup.sh`, `deploy/restore.sh` |

**Une seule instance du backend.** Les séances de groupe en direct (WebSocket) vivent dans un seul processus. Leur état est écrit en base à chaque changement : un redémarrage ne perd rien, et les navigateurs se reconnectent tout seuls. Il ne faut donc **pas** augmenter le nombre de workers gunicorn ni lancer plusieurs conteneurs backend.

---

## 2. Installation locale

### Avec Docker (recommandé)

Prérequis : Docker Desktop (Windows ou macOS) ou Docker Engine (Linux).

Sous Windows, dans PowerShell :

```powershell
Copy-Item .env.example .env        # puis compléter .env (au minimum SECRET_KEY)
docker compose up --build
docker compose exec backend python -m app.db.seed          # cartes, une seule fois
```

- Frontend : http://localhost:3000. API : http://localhost:8000/docs (ports réglables avec `FRONTEND_PORT` et `BACKEND_PORT`).
- PostgreSQL est publié sur le port 5433 de la machine (`DB_PORT`), pour psql ou DBeaver.
- Les migrations sont appliquées automatiquement au démarrage du backend.
- IA locale : `LLM_PROVIDER=ollama`, puis `docker compose --profile ollama up --build`. Pour tester sans IA réelle : `LLM_PROVIDER=fake`.

Donner un rôle à un compte créé dans l'application :

```powershell
docker compose exec backend python -m scripts.make_admin prenom.nom@example.org
docker compose exec backend python -m scripts.make_teacher prenom.nom@example.org
```

### Sans Docker

Voir [README.md](README.md), section « Local development », option B (venv Python et `npm run dev`).

### Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
$env:LLM_PROVIDER="fake"
python -m pytest -q
cd ..\frontend
npm run lint
npx tsc --noEmit
npm test
```

Les tests backend utilisent une base SQLite en mémoire et ne touchent jamais la base du `.env`. La CI GitHub lance les mêmes commandes, et vérifie en plus les migrations sur une base PostgreSQL 16 vide.

---

## 3. Variables d'environnement

La référence est le fichier [.env.example](.env.example) à la racine : il est commenté, avec des valeurs fictives. Le même fichier sert en local et sur le serveur. Les deux fichiers compose lisent le `.env` placé à côté d'eux.

| Variable | Rôle |
|---|---|
| `SECRET_KEY` | **Obligatoire en production.** Elle signe les jetons de connexion et sert à calculer les `participant_code` de l'export de recherche. Si elle change, tout le monde est déconnecté et les codes de l'export changent. Générer : `python -c "import secrets; print(secrets.token_hex(32))"`. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Base de données (conteneur `db`). `DATABASE_URL` est construite par les fichiers compose à partir de ces trois valeurs. |
| `APP_ENV` | `development` en local. La pile serveur force `production` : `SECRET_KEY` devient obligatoire, et la documentation de l'API (`/docs`, `/redoc`, `/openapi.json`) est désactivée. |
| `LLM_PROVIDER`, `LLM_MODEL`, `MISTRAL_API_KEY` | IA : `mistral` en production ; vide = messages fixes, sans IA. |
| `AUDIO_MAX_BYTES` | Taille maximale d'un enregistrement audio. Les fichiers sont dans le volume `audio_data`. |
| `SMTP_*` | Envoi d'e-mails par le worker. `SMTP_HOST` vide = e-mails désactivés. |
| `AUTH_*` | Limites de tentatives sur `/auth` (voir la section 7). Les valeurs par défaut conviennent. |
| `DOMAIN`, `ACME_EMAIL` | Serveur seulement : domaine servi par Caddy, et e-mail du compte Let's Encrypt. |
| `GHCR_ORG`, `TAG` | Serveur seulement : propriétaire GitHub **en minuscules**, et SHA déployé. Sur un nouveau serveur, `TAG` reste vide : `deploy.sh` l'écrit après chaque déploiement réussi. |
| `S3_*`, `BACKUP_*` | Sauvegardes (voir la section 6). |

Côté frontend, `NEXT_PUBLIC_API_URL` est **intégrée à la construction de l'image**. Elle est vide en production : le navigateur appelle `/api` sur le même domaine, sans CORS. Elle ne se règle donc pas dans le `.env` du serveur.

---

## 4. Mettre en service un serveur

### 4.1 Ce qu'il faut avoir

| Besoin | Pour un premier test | Remarque |
|---|---|---|
| Un serveur Linux (VPS) dans l'Union européenne (RGPD) | **obligatoire** | Debian 12, Ubuntu 22.04 ou 24.04 ; 2 vCPU et 4 Go de RAM conseillés (limites mémoire de la pile : environ 3 Go). Plus tard, un second serveur, plus petit, pour la préproduction. |
| Une paire de clés SSH | **obligatoire** (gratuit) | Voir 4.2. |
| Les droits d'administration du dépôt GitHub | **obligatoire** | Pour créer l'environnement, les secrets et la variable `DEPLOY_ENABLED` (4.5). Le propriétaire du dépôt les a. |
| Un nom de domaine | facultatif | Pour un test, `<IP avec des tirets>.sslip.io` (service gratuit) pointe vers le serveur, et Caddy obtient quand même un certificat HTTPS (4.3). |
| Cloudflare | facultatif | Nécessite un vrai domaine (4.4). |
| Une clé API Mistral | facultatif | Sans clé, les agents affichent des messages fixes. |
| Un stockage S3 en Europe et une clé age | facultatif pour un test, **obligatoire avant de vrais participants** | Sauvegardes (section 6). |

Choix des fournisseurs (serveur, domaine, S3) : **non déterminé, à décider par l'équipe.**

### 4.2 Préparer le serveur (une seule fois)

Sur votre poste, dans PowerShell, créez une paire de clés SSH réservée au déploiement :

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\c2pct_deploy -C "c2pct-deploy"
Get-Content $HOME\.ssh\c2pct_deploy.pub     # la clé PUBLIQUE, à donner à l'hébergeur
```

Lors de la création du serveur, l'hébergeur demande une clé SSH : collez la clé **publique** (`.pub`). Ne donnez jamais le fichier sans extension : c'est la clé privée.

Copiez `deploy/setup-server.sh` sur le serveur, puis lancez-le en root. Remplacez `root` par `debian` ou `ubuntu` si l'hébergeur vous a donné cet utilisateur, et lancez alors le script avec `sudo bash`.

```powershell
scp -i $HOME\.ssh\c2pct_deploy deploy\setup-server.sh root@<IP>:/root/
ssh -i $HOME\.ssh\c2pct_deploy root@<IP>
```
```bash
bash /root/setup-server.sh
```

Le script :

- crée l'utilisateur `deploy` (groupes `docker` et `sudo`), lui donne la clé SSH déjà présente sur le serveur, et lui demande un mot de passe, qui sert seulement à `sudo` ;
- n'autorise plus que la connexion SSH par clé : plus de mot de passe ni de connexion root. Il refuse de le faire si aucune clé n'est trouvée, pour éviter de vous enfermer dehors ;
- ouvre le pare-feu ufw sur les ports 22, 80 et 443 seulement ;
- installe fail2ban (protection de SSH), les mises à jour de sécurité automatiques et Docker (avec rotation des journaux) ;
- installe age et prépare `/opt/c2pct` (appartenant à `deploy`) ;
- programme la sauvegarde chaque nuit à 03:15 UTC (`/etc/cron.d/c2pct-backup`). Tant que les sauvegardes ne sont pas configurées, elle échoue avec un message clair dans `/var/log/c2pct-backup.log`.

**Avant de fermer la première session**, vérifiez dans une **seconde** fenêtre PowerShell : `ssh -i $HOME\.ssh\c2pct_deploy deploy@<IP>`.

Remarques :

- Docker publie ses ports sans passer par ufw. Dans `docker-compose.prod.yml`, seul Caddy publie des ports (80 et 443), et la base n'en publie aucun : n'ajoutez pas de `ports:` à `db`.
- ufw limite SSH à 6 connexions en 30 secondes par adresse IP. Le workflow de déploiement fait donc passer toutes ses commandes par une seule connexion.
- Le groupe `docker` donne l'équivalent des droits root : la clé de déploiement est donc une clé sensible.
- Les mises à jour automatiques ne redémarrent pas le serveur. Si `/var/run/reboot-required` existe, redémarrez-le à un moment calme.

### 4.3 Le fichier .env du serveur

Préparez-le sur votre poste, sous le nom `serveur.env` : ce nom est ignoré par git, il ne sera pas commité.

```powershell
Copy-Item .env.example serveur.env
python -c "import secrets; print(secrets.token_hex(32))"     # pour SECRET_KEY
python -c "import secrets; print(secrets.token_hex(24))"     # pour POSTGRES_PASSWORD
notepad serveur.env
```

À remplir :

| Variable | Valeur |
|---|---|
| `SECRET_KEY`, `POSTGRES_PASSWORD` | les deux valeurs générées ci-dessus |
| `DOMAIN` | votre domaine ; pour un test sans domaine : l'IP du serveur avec des tirets, suivie de `.sslip.io` (par exemple `203-0-113-10.sslip.io` pour `203.0.113.10`) |
| `ACME_EMAIL` | une vraie adresse e-mail. Let's Encrypt refuse les adresses en `example.org`. |
| `GHCR_ORG` | le propriétaire du dépôt GitHub, **en minuscules** |
| `LLM_PROVIDER`, `MISTRAL_API_KEY` | `mistral` et la clé ; pour un test sans IA, `LLM_PROVIDER=fake` |
| `TAG` | laisser vide |
| `S3_*`, `BACKUP_AGE_RECIPIENT` | peuvent attendre un premier test (section 6) |

Envoyez-le sur le serveur, protégez-le, puis supprimez la copie locale. Le dossier du projet est synchronisé par OneDrive : les secrets ne doivent pas y rester.

```powershell
scp -i $HOME\.ssh\c2pct_deploy serveur.env deploy@<IP>:/opt/c2pct/.env
ssh -i $HOME\.ssh\c2pct_deploy deploy@<IP> "chmod 600 /opt/c2pct/.env"
Remove-Item serveur.env
```

### 4.4 Cloudflare

Dans le tableau de bord Cloudflare du domaine :

1. **DNS** : un enregistrement `A` (et `AAAA` si le serveur a une IPv6) vers le serveur, avec le **proxy activé** (nuage orange).
2. **SSL/TLS → Overview** : mode **Full (strict)**. Cloudflare vérifie alors le certificat du serveur, qui est obtenu par Caddy auprès de Let's Encrypt.
3. **SSL/TLS → Edge Certificates** : laissez **« Always Use HTTPS » désactivé**. Caddy redirige déjà HTTP vers HTTPS, et cette redirection doit rester côté serveur pour que Let's Encrypt puisse valider le domaine en HTTP (port 80) lors de la première obtention et des renouvellements. Pour la même raison, n'activez pas le HSTS de Cloudflare : Caddy envoie déjà l'en-tête HSTS.
4. **Network** : WebSockets **activé** (c'est la valeur par défaut). Les séances de groupe en dépendent.

Si le premier certificat n'arrive pas (dans les journaux : `docker compose -f docker-compose.prod.yml logs caddy`), passez l'enregistrement DNS en « DNS only » (nuage gris) le temps du premier déploiement, puis réactivez le proxy.

**Vraie IP des visiteurs.** Toutes les requêtes arrivent depuis des adresses Cloudflare. Le `Caddyfile` fait confiance aux plages d'adresses de Cloudflare (`trusted_proxies`) et lit l'IP réelle dans l'en-tête `CF-Connecting-IP`, qu'un visiteur ne peut pas falsifier à travers Cloudflare. Caddy transmet ensuite au backend un `X-Forwarded-For` qui ne contient que cette adresse. Une requête qui contournerait Cloudflare n'est pas crue : son IP est celle de la connexion. Les plages de Cloudflare changent rarement ; vérifiez-les de temps en temps sur https://www.cloudflare.com/ips/ et mettez à jour le `Caddyfile`.

Variante possible (non testée) : un certificat « Origin CA » de Cloudflare à la place de Let's Encrypt, avec une directive `tls /chemin/cert.pem /chemin/key.pem` dans le `Caddyfile` et le dossier monté dans le conteneur `caddy`.

### 4.5 GitHub

Ces réglages demandent les droits d'administration du dépôt : c'est le propriétaire du dépôt qui les fait. `GHCR_ORG` est le nom de ce compte GitHub, en minuscules (les images sont publiées sous `ghcr.io/<propriétaire>/`).

Dans **Settings → Environments**, créez les environnements :

| Environnement | Protection | Secrets |
|---|---|---|
| `staging` (suffit pour un premier test) | aucune | `DEPLOY_HOST` (IP ou nom du serveur), `DEPLOY_USER` (`deploy`), `DEPLOY_SSH_KEY` (contenu **complet** de la clé **privée** `c2pct_deploy`, lignes BEGIN et END comprises), `DEPLOY_KNOWN_HOSTS` (recommandé) |
| `production` (plus tard) | **Required reviewers** (une ou deux personnes) ; **Deployment branches** : `master` uniquement | les mêmes secrets, avec les valeurs du serveur de production |

Pour copier la clé privée sans l'afficher à l'écran : `Get-Content $HOME\.ssh\c2pct_deploy -Raw | Set-Clipboard`, puis collez-la dans GitHub.

Pour `DEPLOY_KNOWN_HOSTS`, lancez `ssh-keyscan -t ed25519 <IP>`, vérifiez que l'empreinte correspond à celle affichée sur le serveur par `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`, puis collez la ligne obtenue. Sans ce secret, le workflow accepte la clé du serveur à la première connexion et affiche un avertissement.

Enfin, **activez le déploiement** : dans **Settings → Secrets and variables → Actions → Variables**, créez la variable de dépôt `DEPLOY_ENABLED` avec la valeur `true`. Tant qu'elle n'existe pas, le workflow Deploy ne construit et ne déploie rien : ses jobs apparaissent « skipped », sans erreur.

Les images sont publiées sur ghcr.io avec le jeton automatique du workflow. Aucun autre secret n'est nécessaire. Les paquets sont privés par défaut : le serveur s'y connecte pendant le déploiement avec ce même jeton, valable seulement le temps du job.

### 4.6 Premier déploiement

1. Poussez sur `master`. Si `DEPLOY_ENABLED` a été créée après le dernier push, relancez la CI : **Actions → CI →** dernier run de `master` **→ Re-run all jobs**. Une fois la CI verte, le workflow **Deploy** construit les images (environ 10 minutes la première fois) et déploie en préproduction.
2. Ouvrez `https://<DOMAIN>`. Le premier certificat HTTPS peut prendre une minute.
3. Sur le serveur, une seule fois :
   ```bash
   cd /opt/c2pct
   docker compose -f docker-compose.prod.yml exec backend python -m app.db.seed
   docker compose -f docker-compose.prod.yml exec backend python -m scripts.make_admin prenom.nom@example.org
   ```
   Le compte doit d'abord avoir été créé dans l'application.
4. Faites un essai de sauvegarde et de restauration (section 6.4) **avant** d'accueillir de vrais participants.

---

## 5. Déploiement continu

### 5.1 Ce qui se passe

```
fusion sur master ─► CI (lint, types, tests, migrations) ─► verte ?
   └─► Deploy / build : images backend et frontend, étiquetées par le SHA du commit, poussées sur ghcr.io
        └─► Deploy / staging : copie des fichiers sur le serveur, puis deploy/deploy.sh <SHA>
Production : Actions ─► Deploy ─► Run workflow (branche master, SHA facultatif)
        └─► approbation dans l'environnement « production » ─► deploy/deploy.sh <SHA>
```

Le workflow copie sur le serveur `docker-compose.prod.yml`, `Caddyfile` et `deploy/*.sh`. Le `.env` du serveur n'est jamais copié ni modifié, sauf la ligne `TAG`.

En production, on déploie un SHA **déjà passé par la préproduction** : les images ne sont pas reconstruites. Si le champ est laissé vide, c'est le dernier commit de `master` qui est déployé. Pour revenir à une version précédente, relancez le workflow avec l'ancien SHA.

### 5.2 Ce que fait deploy/deploy.sh

1. `pg_dump` de la base dans `/opt/c2pct/backups/predeploy-<date>-<ancien SHA>.dump`. Les 10 derniers sont gardés sur le serveur ; ils ne sont pas chiffrés et ne quittent pas le serveur.
2. `docker compose -f docker-compose.prod.yml pull`, puis `up -d` avec le nouveau `TAG`, puis rechargement de Caddy. Si le téléchargement échoue, rien n'est modifié.
3. Pendant 60 secondes, vérification que le backend répond sur `/health` et que le frontend répond.
4. Ensuite :
   - **Réussite** : `TAG=<nouveau SHA>` est écrit dans le `.env`, et les images inutilisées de plus d'une semaine sont supprimées.
   - **Échec** : les journaux sont affichés et la version précédente est remise en route. Si la nouvelle version avait déjà modifié le schéma de la base (migration Alembic), la base est d'abord remise dans l'état du dump de l'étape 1, car l'ancien code ne démarre pas sur un schéma plus récent. Le workflow se termine en échec.

Attention : dans ce dernier cas, ce qui a été écrit en base entre le dump et le retour arrière (quelques minutes au plus) est perdu.

### 5.3 À la main, sur le serveur

```bash
cd /opt/c2pct
deploy/deploy.sh <SHA>                     # déployer ou revenir à un SHA (les images doivent être accessibles)
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f --tail 100 backend worker
```

Si les paquets ghcr.io sont privés, connectez-vous d'abord avec un jeton GitHub personnel limité à `read:packages` : `docker login ghcr.io -u <utilisateur>`. Déconnectez-vous ensuite avec `docker logout ghcr.io`.

---

## 6. Sauvegarde et restauration

### 6.1 Clé de chiffrement

Les sauvegardes sont chiffrées avec [age](https://age-encryption.org). Sur un poste de confiance (pas sur le serveur) :

```bash
age-keygen -o c2pct-backup-key.txt
# Public key: age1....   ← valeur de BACKUP_AGE_RECIPIENT dans le .env du serveur
```

`c2pct-backup-key.txt` est la clé **privée**. Gardez-la hors ligne, en **deux exemplaires** (par exemple un gestionnaire de mots de passe d'équipe et un support chiffré rangé à part). Sans elle, les sauvegardes sont illisibles, pour un attaquant comme pour vous.

### 6.2 Sauvegarde quotidienne

`deploy/backup.sh` tourne chaque nuit (cron installé par `setup-server.sh`). Son journal est `/var/log/c2pct-backup.log`.

- Le `pg_dump` est chiffré à la volée : rien de lisible n'est écrit sur le disque.
- Il est envoyé dans `s3://<S3_BUCKET>/<BACKUP_S3_PREFIX>/daily/`, et aussi dans `weekly/` le dimanche et dans `monthly/` le 1er du mois.
- Rotation : les 7 derniers fichiers quotidiens, les 4 hebdomadaires et les 3 mensuels sont gardés (`BACKUP_KEEP_*`).
- Le client S3 (AWS CLI) tourne dans un conteneur : il fonctionne avec tout stockage compatible S3 (`S3_ENDPOINT`).

Lancer une sauvegarde à la main, puis vérifier :

```bash
/opt/c2pct/deploy/backup.sh
/opt/c2pct/deploy/restore.sh --list
```

**Non sauvegardé :** les enregistrements audio (volume `audio_data`) et les certificats de Caddy (régénérés automatiquement). Si les enregistrements audio deviennent des données de recherche à conserver, il faudra ajouter leur sauvegarde (**à décider par l'équipe**).

### 6.3 Restaurer

`deploy/restore.sh` **remplace toute la base**. Il demande de taper `restore` pour confirmer.

```bash
cd /opt/c2pct
deploy/restore.sh --list
# Copier la clé privée sur le serveur, en mémoire seulement, le temps de la restauration :
#   scp c2pct-backup-key.txt deploy@<serveur>:/dev/shm/key.txt
deploy/restore.sh c2pct/daily/c2pct-db-20261214T031500Z.dump.age --identity /dev/shm/key.txt
shred -u /dev/shm/key.txt

# Ou depuis un dump local d'avant déploiement (non chiffré) :
deploy/restore.sh backups/predeploy-20261214T101500Z-<sha>.dump
```

Le script arrête le backend et le worker, supprime puis recrée la base, charge le dump et relance toute la pile. Au démarrage, le backend applique les migrations plus récentes que le dump (`alembic upgrade head`).

### 6.4 Tester la restauration

Une sauvegarde qui n'a jamais été restaurée n'est pas une sauvegarde. Une fois par mois, et après chaque changement important :

1. Restaurez la dernière sauvegarde S3 sur le serveur de **préproduction** (commandes de la section 6.3).
2. Connectez-vous et vérifiez quelques séances, ainsi que l'export CSV.
3. Notez la date du test.

---

## 7. Sécurité et exploitation

- **Limites de connexion** (`backend/app/core/rate_limit.py`). Au-delà d'une limite, l'API répond `429` avec un en-tête `Retry-After`, et la page affiche « Trop de tentatives ». Les compteurs sont en mémoire : ils repartent à zéro au redémarrage du backend.

  | Limite | Valeur par défaut |
  |---|---|
  | Échecs de connexion pour une même adresse e-mail | 5 par 15 minutes (un succès remet le compteur à zéro) |
  | Échecs de connexion depuis une même IP | 50 par 15 minutes |
  | Inscriptions depuis une même IP | 50 par heure |

  Une classe entière partage souvent la même IP publique d'établissement : c'est pourquoi les limites par IP sont larges. Elles se règlent avec les variables `AUTH_*`.
- **Documentation de l'API** désactivée en production (`/docs`, `/redoc`, `/openapi.json` renvoient 404). Elle reste disponible en local.
- **En-têtes de sécurité** : HSTS, CSP, `X-Frame-Options`, etc., dans le `Caddyfile`. Les polices sont hébergées sur le serveur : aucune requête vers Google.
- **Journaux** : `docker compose -f docker-compose.prod.yml logs <service>`. Ils sont tournés par Docker (`/etc/docker/daemon.json`).
- **Mise à jour des images de base** (`postgres:16-alpine`, `caddy:2`) : `docker compose -f docker-compose.prod.yml pull db caddy`, puis `up -d`. Faites une sauvegarde avant.
- **Supervision et alertes** (serveur hors service, disque plein, sauvegarde en échec) : **non mises en place, à décider.** Une sonde externe sur `https://<domaine>/health` est le minimum conseillé.

---

## 8. Dépannage

| Symptôme | Piste |
|---|---|
| Le workflow Deploy reste gris (« skipped ») | La variable de dépôt `DEPLOY_ENABLED` n'existe pas ou ne vaut pas `true` (4.5), ou la CI n'était pas verte, ou ne venait pas d'un push sur `master`. |
| `Connection timed out` ou `refused` sur le port 22 dans le workflow | Serveur éteint, mauvaise `DEPLOY_HOST`, ou adresse bloquée par fail2ban : `sudo fail2ban-client status sshd` sur le serveur. |
| `Permission denied (publickey)` dans le workflow | Vérifiez les secrets `DEPLOY_SSH_KEY` (clé privée complète, lignes BEGIN et END comprises) et `DEPLOY_USER`, ainsi que `~deploy/.ssh/authorized_keys`. |
| `Host key verification failed` | La clé du serveur a changé (serveur réinstallé ?) : mettez à jour `DEPLOY_KNOWN_HOSTS` après vérification. |
| `pull failed` | Image absente sur ghcr.io (le SHA n'a pas été construit) ou `GHCR_ORG` pas en minuscules. |
| Erreur Cloudflare 526 | Caddy n'a pas encore de certificat valide : voir la section 4.4. |
| Erreur Cloudflare 502 ou 521 | Pile arrêtée, ou ports 80/443 fermés : `docker compose -f docker-compose.prod.yml ps`, puis `sudo ufw status`. |
| Les séances de groupe se reconnectent en boucle | Vérifiez que les WebSockets sont activés chez Cloudflare, et les journaux du backend. |
| « Trop de tentatives » pour toute une classe | Augmentez `AUTH_LOGIN_MAX_FAILURES_PER_IP` ou `AUTH_REGISTER_MAX_PER_IP` dans le `.env`, puis `deploy/deploy.sh <TAG actuel>`. |
| `backup.sh` échoue | Consultez `/var/log/c2pct-backup.log`, puis vérifiez `S3_*`, `BACKUP_AGE_RECIPIENT` et que le conteneur `db` tourne. |
