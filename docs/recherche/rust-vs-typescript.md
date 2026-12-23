# Rust + three.js ou TypeScript ? (analyse du 2026-11-12)

Réponse courte : non, pas pour cet outil. « Rust + three.js » veut dire concrètement Tauri 2 : un cœur Rust, et three.js qui tourne dans WebView2. Sous Windows, WebView2 est un Chromium, comme Electron. Le moteur installé sur cette machine est WebView2 157, contre Chromium 156 pour Electron 45. Le rendu three.js/WebGL2 (via ANGLE et D3D11) est donc le même dans les deux cas, et le code Rust ne rend pas une seule image plus vite. Sur la RAM, l'écart Electron/Tauri sous Windows est faible, voire inversé : Tauri #5889 mesure 370-399 Mo contre 312-318 Mo pour Electron. Surtout, la mémoire est dominée par les processus claude.exe : 215 à 350 Mo chacun, mesurés ici. Côté disque, le binaire claude.exe pèse à lui seul 346 Mo.

Le point qui tranche est l'intégration agent, cœur de valeur du projet. Anthropic ne publie l'Agent SDK qu'en TypeScript et en Python. Pour les autres langages, la doc officielle renvoie à `claude -p` en sous-processus. Les crates Rust existantes sont communautaires et souvent abandonnées. L'une d'elles (`claude-agent-sdk`) affiche même un dépôt anthropics/claude-agent-sdk-rust qui renvoie 404. La plus vivante est `claude-codes` 2.1.323 (10/11/2026), qui déclare elle-même : « The Claude CLI protocol is unstable and evolving ».

Le protocole de contrôle (control_request : initialize, can_use_tool, interrupt, set_permission_mode, set_model, hook_callback, etc.) n'a pas de spécification publique dédiée. La référence TS reconnaît qu'on peut le piloter directement et en documente des fragments, avec un tableau `capabilities` pour détecter les fonctionnalités, et le SDK Python (MIT) en est l'implémentation lisible. C'est un protocole semi-documenté et non garanti stable.

Un programme Rust qui se limite aux mécanismes documentés obtient le stream-json, les permissions via `--permission-prompt-tool` (serveur MCP) ou les hooks HTTP PermissionRequest, ainsi que `--resume`, `--fork-session` et `--rewind-files`. Il perd par rapport au SDK :
- l'interrupt propre sous Windows : pas de SIGINT, il faut alors le control_request ;
- setPermissionMode en vol ;
- setModel garanti en vol ;
- listSessions, getSessionMessages et forkSession(upToMessageId) ;
- getContextUsage ;
- startup/prewarm/reinitialize.

Verdict : rester sur TypeScript/Electron (option A). Si tu tiens à Rust, l'ajouter de façon ciblée via napi-rs ou WASM (option D), là où il a un effet mesurable, sans le mettre sur le chemin de l'agent.

## Faits établis

- **SDK Agent officiel en Rust** _(verified)_ : Aucun. L'Agent SDK est « programmable in Python and TypeScript ». Pour un autre langage, la doc dit : « run the CLI as a subprocess with the -p flag ». L'organisation GitHub anthropics ne contient que claude-agent-sdk-python (MIT) et claude-agent-sdk-typescript ; elle n'a aucun dépôt Rust. — https://code.claude.com/docs/en/agent-sdk/overview.md ; https://api.github.com/orgs/anthropics/repos
- **Crate claude-agent-sdk (nom trompeur)** _(verified)_ : Version 0.1.1, publiée le 30/09/2025 et jamais mise à jour depuis. Ses métadonnées pointent vers github.com/anthropics/claude-agent-sdk-rust, qui renvoie 404, et son propriétaire sur crates.io est un compte individuel. Ce n'est pas un SDK Anthropic. — https://crates.io/api/v1/crates/claude-agent-sdk ; https://github.com/anthropics/claude-agent-sdk-rust (404)
- **Crate claude-codes (la plus suivie)** _(verified)_ : Version 2.1.323 (10/11/2026), calée sur la version de la CLI que sa suite live a validée (2.1.322 testée). Elle fournit des clients sync et async (Tokio) et des types serde du protocole JSONL. Le contrôle couvre can_use_tool, hook_callback, mcp_message, initialize, interrupt et apply_flag_settings. Il n'y a pas de requêtes typées pour set_permission_mode, set_model, get_context_usage ni rewind_files. Le crate prévient : « The Claude CLI protocol is unstable and evolving ». Il a 29 étoiles et docs.rs ne liste qu'une cible Linux. — https://docs.rs/claude-codes/latest/claude_codes/ ; https://docs.rs/crate/claude-codes/latest/source/src/io/control.rs ; https://github.com/meawoppl/rust-code-agent-sdks
- **Autres crates communautaires** _(verified)_ : - claude-agent-sdk-rs 0.6.4 (09/02/2026) : 78 étoiles, 14 issues ouvertes. Il revendique « 100% feature parity with Python SDK » et offre interrupt, 6 types de hooks, SDK MCP in-process et fork_session, avec une CLI ≥ 2.0.0. listSessions, rewind et context usage ne sont pas documentés.
- cc-sdk 0.8.1 (03/04/2026).
- claude-code-agent-sdk 0.1.39 (13/02/2026).
- claude-agents-sdk 0.1.7 (22/02/2026).
- claude-agent-sdk-rust 1.0.0 (03/03/2026, 536 téléchargements).
- claude-code-sdk-rust 0.4.1 (21/07/2026).
- anthropic-agent-sdk 0.2.75 (23/12/2025).
Aucun n'est officiel. La plupart n'ont plus de release depuis 3 à 10 mois, alors que la CLI publie une version quasi quotidienne. — https://crates.io/api/v1/crates/<nom> (interrogé le 12/11/2026) ; https://github.com/tyrchen/claude-agent-sdk-rs
- **Statut du protocole de contrôle stream-json** _(verified)_ : Il n'existe aucune page de spécification. La CLI reference documente seulement `--input-format stream-json`. La référence TypeScript reconnaît pourtant l'existence d'un « wire protocol » qu'un client peut piloter seul. Elle écrit « if you parse the wire protocol yourself » et « A client that drives the CLI's control protocol directly ». Elle documente aussi des fragments : l'enveloppe { type: "control_request", request_id, request }, la réponse initialize avec pending_permission_requests, interrupt avec cancel_queued, et `capabilities` (interrupt_receipt_v1, etc.) pour détecter les fonctionnalités. Le protocole est donc toléré et versionné par capabilities, mais non spécifié comme interface stable. — https://code.claude.com/docs/en/agent-sdk/typescript.md ; https://code.claude.com/docs/en/cli-reference.md
- **Implémentation de référence lisible du protocole** _(verified)_ : Le SDK Python (MIT), dans src/claude_agent_sdk/_internal/query.py, envoie les sous-types initialize, interrupt, set_permission_mode, set_model, rewind_files, get_context_usage, mcp_status, mcp_reconnect, mcp_toggle et stop_task. Il traite en entrée can_use_tool, hook_callback et mcp_message. Le dépôt TypeScript ne contient pas les sources du SDK, seulement CHANGELOG et exemples. Le SDK Python est donc le modèle à suivre pour un client Rust. — https://github.com/anthropics/claude-agent-sdk-python/blob/main/src/claude_agent_sdk/_internal/query.py ; https://api.github.com/repos/anthropics/claude-agent-sdk-typescript/contents
- **Fonctions de session du SDK** _(likely)_ : listSessions, getSessionMessages et forkSession(upToMessageId) sont des fonctions autonomes du SDK, pas des commandes du processus claude. SDKSessionInfo.fileSize est « Only populated for local JSONL storage », et le SDK Python contient un sessions.py de 81 Ko. Elles lisent donc les transcripts JSONL, dont la doc dit que le format est interne. Aucune commande CLI ne liste l'historique en JSON : `claude agents --json` ne couvre que les sessions actives ou d'arrière-plan. Une app Rust doit tenir son propre index et son propre journal d'événements. — https://code.claude.com/docs/en/agent-sdk/typescript.md ; https://code.claude.com/docs/en/cli-reference.md ; https://code.claude.com/docs/en/sessions.md
- **Mécanismes documentés utilisables depuis Rust** _(verified)_ : - Flux : `claude -p --input-format stream-json --output-format stream-json --verbose`, avec `--include-partial-messages`, `--replay-user-messages` et `--include-hook-events`. La CLI émet system/init (avec capabilities), assistant, user, stream_event, api_retry, permission_denied et result.
- Sessions : `--resume <id|chemin.jsonl>`, `--fork-session` (historique complet uniquement), `--session-id`, `--model` et `--permission-mode`.
- Permissions : `--permission-prompt-tool mcp__<srv>__<tool>`, un outil MCP chargé via `--mcp-config` (http possible). Un hook PermissionRequest (type http possible) peut aussi approuver un run en mode Manual.
- `--permission-prompts none` sert pour les runs sans hôte. — https://code.claude.com/docs/en/headless.md ; https://code.claude.com/docs/en/cli-reference.md ; https://code.claude.com/docs/en/hooks.md
- **Interrupt sous Windows sans protocole de contrôle** _(likely)_ : La doc dit : « To end the turn instead, send SIGINT, or call the Agent SDK's interrupt() ». SIGTERM sort avec le code 143 et laisse le tour inachevé. Or Windows n'a pas de signaux POSIX : la doc Node indique que 'SIGINT' y « terminate[s] the process forcefully and abruptly ». En Rust, il faudrait passer par GenerateConsoleCtrlEvent et des groupes de console, ce qui est fragile et non documenté pour claude.exe. En pratique, l'interruption propre d'un tour passe par le control_request interrupt sur stdin. — https://code.claude.com/docs/en/headless.md ; https://nodejs.org/api/child_process.html
- **Rewind, modèle et mode sans SDK** _(likely)_ : - Rewind : documenté hors session active via `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true claude -p --resume <id> --rewind-files <uuid>`. Le flag est absent de --help.
- Modèle : en -p, `/model sonnet` est accepté avec sa valeur en argument. Son effet au milieu d'une session stream-json n'est pas documenté explicitement.
- Mode de permission : aucune commande documentée pour le changer en vol. Il faut soit relancer avec `--resume <id> --permission-mode X`, soit appliquer sa propre politique dans le serveur MCP de permission ou le hook.
- getContextUsage : pas d'équivalent CLI. On peut l'estimer depuis l'usage des messages assistant et result et les hooks PreCompact/PostCompact. — https://code.claude.com/docs/en/agent-sdk/file-checkpointing.md ; https://code.claude.com/docs/en/headless.md
- **Taille du binaire agent** _(verified)_ : claude.exe 2.1.322 pour Windows pèse 346 496 160 octets (installation npm locale). Le paquet @anthropic-ai/claude-agent-sdk-win32-x64 0.3.322 fait 346,5 Mo décompressés, et le SDK JS seul (@anthropic-ai/claude-agent-sdk) 5,2 Mo. Embarquer l'agent coûte 346 Mo quel que soit le shell, sauf à utiliser la CLI installée (pathToClaudeCodeExecutable en TS, chemin direct en Rust). — Mesure locale le 12/11/2026 ; https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-win32-x64/latest
- **RAM réelle par agent** _(verified)_ : Mesure locale le 12/11/2026 (Get-Process) : chaque processus claude.exe CLI 2.1.321/2.1.322 en cours occupe 215 à 350 Mo de working set, et un processus node 45 à 80 Mo. Avec 10 agents, on atteint environ 2 à 3,5 Go. L'écart de base entre Electron et Tauri (0 à 150 Mo) devient marginal. — Mesure locale (PowerShell Get-Process) sur la machine de développement
- **RAM Tauri vs Electron sous Windows** _(likely)_ : WebView2 est un Chromium, donc Tauri lance lui aussi des processus msedgewebview2 (GPU, renderer, utility). Dans l'issue Tauri #5889 (Windows 10), Tauri utilise 370 à 399 Mo contre 312 à 318 Mo pour Electron sur les mêmes sites. Un mainteneur résume : « you're basically benchmarking Webkit against Chromium ». Les gros écarts publiés en faveur de Tauri viennent de macOS (WKWebView). La mesure date de 2022 à 2024 : la tendance est fiable, les chiffres sont anciens. — https://github.com/tauri-apps/tauri/issues/5889
- **Moteur de rendu three.js : WebView2 vs Electron** _(likely)_ : Electron 45 embarque Chromium 156. Le runtime WebView2 evergreen installé sur la machine est la version 157.0.4341.46. Le moteur est le même (Blink, V8, ANGLE sur D3D11), donc three.js en WebGL2 tourne à performance égale à version égale. Le cœur Rust ne change rien au rendu. Avantage Electron : la version est figée et reproductible. Avantage WebView2 : le runtime est partagé, déjà présent sur Windows 11, et se met à jour seul. — https://www.electronjs.org/blog/electron-45-0 ; dossier local EdgeWebView/Application
- **Cadence WebView2** _(verified)_ : Le runtime WebView2 passe à une cadence de 2 semaines à partir de la version 152 ou 153 (août-septembre 2026, les sources divergent sur la borne), sans changement d'API. Le moteur change donc environ toutes les deux semaines sous l'application. Seul le runtime Fixed Version, plus lourd, permet de le figer. — https://github.com/MicrosoftEdge/WebView2Announcements/issues/137 ; https://blogs.windows.com/msedgedev/2026/08/24/webview2-is-moving-to-a-2-week-release-cadence/
- **WebGPU dans WebView2** _(uncertain)_ : Je n'ai trouvé aucune déclaration officielle de Microsoft sur l'activation de WebGPU par défaut dans WebView2 stable. Dans Tauri #6381 (fermée « not planned »), WebGPU fonctionnait en 2023 via `--enable-unsafe-webgpu` dans additionalBrowserArgs. En février 2025, à la question « Electron est-il le meilleur choix pour WebGPU multiplateforme ? », un mainteneur Tauri a répondu « yes ». Il faut le tester sur la machine avec navigator.gpu?.requestAdapter(). Pour la v1, ce n'est pas bloquant : WebGL2 suffit. — https://github.com/tauri-apps/tauri/issues/6381
- **GPU haute performance dans WebView2** _(verified)_ : Dans WebView2Feedback #5072, powerPreference 'high-performance' restait sur l'iGPU parce que le processus GPU de WebView2 est séparé. À partir de Chromium 145, `--force_high_performance_gpu` passé via CoreWebView2EnvironmentOptions « appears to work properly » (issue fermée le 11/12/2025). Electron dispose du même switch. — https://github.com/MicrosoftEdge/WebView2Feedback/issues/5072
- **Versions Tauri** _(likely)_ : tauri 2.12.5 (06/11/2026), wry 0.57.2 et tauri-plugin-shell 2.6.0, avec une branche 3.0.0-alpha.6. Selon les notes de release relayées par un site miroir, Tauri 3 alpha introduit un runtime CEF optionnel (tauri-runtime-cef), c'est-à-dire un Chromium embarqué et figeable. Ce runtime est encore en alpha. — https://crates.io/api/v1/crates/tauri ; https://newreleases.io/project/github/tauri-apps/tauri/release/tauri-v3.0.0-alpha.0
- **Sidecar Node dans Tauri** _(verified)_ : Le guide officiel compile le script Node avec pkg (@yao-pkg/pkg). On le déclare dans bundle.externalBin avec le suffixe `-<target-triple>.exe`, et il faut la capability shell:allow-execute avec sidecar: true. Le guide précise qu'embarquer le runtime Node directement est « usually larger ». Une application Node SEA (`node --build-sea`) pèse environ la taille de node.exe : node.exe 26.10 fait 104,7 Mo sur cette machine. — https://v2.tauri.app/learn/sidecar-nodejs/ ; https://nodejs.org/api/single-executable-applications.html ; mesure locale
- **IPC Tauri** _(likely)_ : L'IPC Tauri passe par la sérialisation, sans mémoire partagée utilisable. Channel<T> est recommandé pour les flux. Un commentaire de channel.rs (tauri 2.6.x) indique qu'un JSON de moins de ~8 Ko passe environ 2 fois plus vite par eval que par fetch sur WebView2 v135. Je n'ai trouvé aucun benchmark de débit publié. Côté Electron, des MessagePort relient directement le renderer et les utilityProcess. — https://docs.rs/crate/tauri/2.6.2/source/src/ipc/channel.rs ; https://github.com/tauri-apps/tauri/discussions/5690
- **Crates Rust pour PTY, watcher, SQLite, MCP et notifications** _(verified)_ : - portable-pty 0.9.0 : dernière publication le 11/02/2025. Il gère ConPTY, et le dépôt wezterm reste actif avec des commits pty d'août-septembre 2026 non publiés.
- tauri-plugin-pty 0.3.1 : peu utilisé.
- notify 8.2.2 (9.0 en rc).
- rusqlite 0.42.0 et sqlx 0.9.0.
- tauri-plugin-notification 2.8.1.
- rmcp 3.9.0, le SDK MCP Rust officiel (modelcontextprotocol/rust-sdk).
- tauri-specta 2.0.0-rc.28 (toujours en RC) et ts-rs 12.0.1 pour générer les types TS.
xterm.js reste côté webview dans tous les cas. — https://crates.io/api/v1/crates/<nom> (interrogé le 12/11/2026) ; https://api.github.com/repos/wezterm/wezterm/commits?path=pty
- **git2 (libgit2)** _(likely)_ : git2 0.21.0 (06/10/2026), avec libgit2 1.9.3 d'après libgit2-sys 0.18.4+1.9.3. Repository offre worktree (ajout), worktrees (liste), find_worktree, statuses, merge_trees et merge_commits (Index de merge en mémoire). Worktree offre lock, unlock, is_locked, prune, is_prunable et validate, mais pas de remove : on passe par prune avec options. Contrairement à la CLI, libgit2 n'exécute ni les hooks git ni les credential helpers de la même façon : la CLI reste préférable pour les mutations. — https://docs.rs/git2/latest/git2/struct.Worktree.html ; https://docs.rs/git2/latest/git2/struct.Repository.html
- **gix (gitoxide)** _(verified)_ : gix 0.90.0 (22/10/2026). D'après crate-status, sont faits : ouvrir et lister les worktrees, créer des worktrees liés, status index/worktree, merge de blobs à trois voies, merge_trees et merge_commits. Restent à faire : move, remove et repair de worktrees, la comparaison arbre/index, les accélérateurs pour gros dépôts (fsmonitor, untracked-cache) et l'orchestration complète du merge. Il convient bien à la lecture rapide, pas encore aux mutations de worktree. — https://raw.githubusercontent.com/GitoxideLabs/gitoxide/main/crate-status.md ; https://docs.rs/gix/latest/gix/struct.Repository.html
- **napi-rs** _(verified)_ : napi 3.16.2 et napi-derive 3.7.1 (11/11/2026), @napi-rs/cli 3.10.12. Node-API rend le binaire « ABI-compatible with later Node.js releases », le fichier index.d.ts est « the generated TypeScript declarations », et MSVC Build Tools est requis sous Windows (déjà nécessaire pour node-pty). Dans Electron 45, les .node doivent être en asarUnpack. — https://napi.rs/docs/introduction/getting-started ; https://crates.io/api/v1/crates/napi ; https://www.electronjs.org/blog/electron-45-0
- **Compilation Rust/Tauri sous Windows** _(likely)_ : Plusieurs rapports concordent :
- environ 10 s de compilation incrémentale pour une app Tauri v2 neuve sous Windows ;
- des plaintes de « Around 300 rust libraries » recompilées et de plus de 30 s de rebuild (sur M2 Max) ;
- un mainteneur : « nothing we can do since this seems like a Rust issue ».
Remèdes cités : target-dir séparé pour rust-analyzer, Dev Drive, profil dev réglé. Le front garde le HMR de Vite dans les deux shells : seul le backend Rust paie ce coût. — https://github.com/tauri-apps/tauri/issues/8920 ; https://dev.to/ahonn/how-to-make-your-tauri-dev-faster-2en1 ; https://corrode.dev/blog/tips-for-faster-rust-compile-times/
- **Taille Electron** _(likely)_ : L'archive electron-v45.3.1-win32-x64.zip pèse 158,4 Mo. Un installeur NSIS d'app Electron tourne autour de 100 à 120 Mo, contre quelques Mo pour Tauri, puisque WebView2 est préinstallé sur Windows 11. Ces deux ordres de grandeur sont des estimations. Les deux sont éclipsés par claude.exe (346 Mo) si on l'embarque. — https://api.github.com/repos/electron/electron/releases/tags/v45.3.1

## Options comparées

### A. TypeScript seul (Electron, stack actuelle)

**Architecture** : Electron 45.3.x (Chromium 156, Node 24.22) avec un main process mince et trois utilityProcess :
- agent-host : Agent SDK TS ;
- pty-host : node-pty ;
- repo-host : CLI git via execa, @parcel/watcher, better-sqlite3.
Le renderer embarque React 19.3, R3F 9.8, three r187, xterm 6 et Monaco. Des MessagePort relient directement le renderer et chaque host, avec un paquet `protocol` (types + zod) partagé.

**Intégration agent** : @anthropic-ai/claude-agent-sdk 0.3.32x tourne in-process, avec pathToClaudeCodeExecutable pointé sur la CLI installée. Toute la surface officielle est disponible :
- query() en streaming input et canUseTool (suggestions, blockedPath, decisionReason, requestId) ;
- interrupt() avec reçu, setPermissionMode/setModel/applyFlagSettings en vol ;
- hooks en callbacks ;
- listSessions({ includeWorktrees }), getSessionMessages, forkSession(upToMessageId) ;
- getContextUsage, rewindFiles, startup()/prewarm(), reinitialize() après coupure.
Le SDK suit la CLI version pour version.

**Pour**

- 100 % de la surface officielle de l'agent, maintenue par Anthropic.
- Un seul langage et un seul contrat IPC typé, front et back modifiables en une passe.
- Chromium figé, ce qui rend la 3D et la blocklist GPU reproductibles. Switch force_high_performance_gpu et getGPUFeatureStatus disponibles.
- node-pty/ConPTY éprouvé dans VS Code, CLI git fidèle pour les worktrees.
- Corpus TS/React/R3F énorme : Claude Code y est le plus productif.
- WebGPU disponible via Chromium si besoin plus tard.

**Contre**

- Installeur d'environ 100 à 120 Mo, sans importance pour un outil personnel.
- Modules natifs à gérer (node-pty, better-sqlite3) : asarUnpack, rebuild, MSVC.
- Montée de version d'Electron à suivre (cadence de 8 semaines).

**Taille et mémoire** : Installeur d'environ 100 à 120 Mo (zip Electron 158 Mo), sans claude.exe si l'on utilise la CLI installée, ou +346 Mo si on embarque le binaire du SDK. RAM de base d'environ 300 Mo (main, GPU, renderer et 3 utility ; 312-318 Mo dans Tauri #5889), plus 215 à 350 Mo par agent actif (mesuré).

**Vélocité de dev** : La meilleure des quatre. HMR du renderer en moins d'une seconde, redémarrage de main/utility en 1 à 2 s avec electron-vite. Un seul toolchain (npm, tsc, vitest, Playwright _electron). Aucun contrat à dupliquer entre deux langages.

**Verdict** : Recommandé. Rust n'apporte ici aucun gain de rendu ni de mémoire significatif, alors que cette option garde l'intégration agent officielle complète.

### B. Tauri 2 (cœur Rust) + sidecar Node pour l'Agent SDK

**Architecture** : Tauri 2.12 avec un cœur Rust qui gère fenêtres, tray, notifications (tauri-plugin-notification), PTY (portable-pty), git (CLI ou git2/gix), notify et rusqlite. La WebView2 reprend le même front React/R3F/xterm/Monaco. Un sidecar Node (pkg ou SEA, bundle.externalBin) héberge l'Agent SDK TS, qui pilote lui-même claude.exe. Les flux font plusieurs sauts : WebView ⇄ Rust (commands et Channel), Rust ⇄ Node (stdio JSON lines ou socket), Node ⇄ claude.exe (stdio, géré par le SDK). Variante plus saine : la WebView parle directement au sidecar Node par un WebSocket sur 127.0.0.1 avec token. Rust n'y relaie pas les flux agents et le contrat est découpé par domaine plutôt que doublé.

**Intégration agent** : Même surface officielle que A (canUseTool, interrupt, setPermissionMode, sessions, rewind, etc.), mais derrière un contrat IPC maison entre le sidecar et le reste. Chaque nouvelle méthode du SDK est à exposer à la main. Démarrage et arrêt du sidecar, ainsi que sa reprise après crash, sont à gérer.

**Pour**

- Garde le SDK officiel complet.
- Installeur Tauri léger et sécurité par capabilities.
- Backend Rust pour PTY, git, watcher et SQLite si on veut apprendre Rust.
- WebView2 déjà présent sur Windows 11.

**Contre**

- Trois runtimes (Rust, Node, WebView) et deux contrats IPC, soit la complexité maximale.
- Le sidecar Node pèse environ 70 à 105 Mo (environ la taille de node.exe), ce qui annule l'argument de taille.
- Pas de gain de RAM : WebView2 est un Chromium (#5889), et un Node tourne de toute façon.
- Moteur WebView2 non figé, mis à jour toutes les 2 semaines. WebGPU non confirmé officiellement.
- portable-pty sans release depuis février 2025 ; node-pty est mieux éprouvé sous Windows.
- Packaging du sidecar suffixé par target triple, sans le modèle MessagePort/utilityProcess d'Electron.

**Taille et mémoire** : Installeur : Tauri (quelques Mo) plus sidecar Node d'environ 70 à 105 Mo, plus 346 Mo si claude.exe est embarqué. RAM : processus WebView2 comparables au renderer et au GPU d'Electron, plus 10 à 30 Mo pour le cœur Rust et 50 à 90 Mo pour Node, plus les agents. Total équivalent à A, à ±100 Mo près.

**Vélocité de dev** : La plus lente : trois chaînes d'outils (cargo, npm, bundler de sidecar), compilation Rust incrémentale de 10 à 30 s et plus sous Windows pour le backend, et chaque fonctionnalité agent à traverser deux frontières.

**Verdict** : Non. Cette option cumule les coûts d'A (Node) et de C (Rust) sans bénéfice mesurable pour cet outil.

### C. Tauri 2 en Rust pur qui pilote la CLI claude en stream-json

**Architecture** : Tauri 2.12. Pour chaque session, tokio::process lance `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages [--resume|--fork-session] --permission-prompt-tool mcp__app__approve --mcp-config <json>`. Le cœur parse le JSONL avec serde et pousse les événements vers la WebView par Channel<T>. Les permissions passent par un serveur MCP HTTP hébergé dans le processus Rust (rmcp 3.9), ou par un hook HTTP PermissionRequest (axum) injecté via --settings, sans --bare. Historique et index des sessions sont stockés dans SQLite (rusqlite) à partir du flux, plutôt que de parser les JSONL internes. Deux sous-variantes :
- C1 se limite aux mécanismes documentés ;
- C2 implémente aussi le protocole de contrôle, en s'inspirant du SDK Python (MIT) ou via le crate claude-codes.

**Intégration agent** : Ce que C1 obtient :
- prompts multi-tours en stream-json ;
- approbation et refus via l'outil MCP ou le hook HTTP ;
- reprise via --resume et fork complet via --fork-session ;
- rewind hors session via --rewind-files ;
- changement de modèle par `/model x` (probable) ou relance.
Ce que C1 perd par rapport au SDK TS :
- interrupt propre sous Windows, faute de SIGINT : il faut le control_request ou tuer puis reprendre ;
- setPermissionMode en vol (il faut relancer avec --resume ou émuler côté app) ;
- setModel garanti, applyFlagSettings, getContextUsage (à estimer depuis usage) ;
- listSessions, getSessionMessages et forkSession(upToMessageId) ;
- startup/prewarm/reinitialize et pending_permission_requests ;
- hooks en callbacks in-process, remplacés par des hooks HTTP ;
- SDK MCP in-process, remplacé par un serveur MCP HTTP.
C2 récupère l'essentiel (can_use_tool, interrupt, set_permission_mode, set_model, get_context_usage, rewind_files) au prix d'un protocole « unstable and evolving » qu'il faut suivre à chaque version de la CLI.

**Pour**

- Un seul runtime backend, binaire Rust léger, pas de Node.
- Contrôle fin des processus, mémoire et concurrence maîtrisées (tokio).
- C1 ne repose que sur des interfaces documentées : stream-json, MCP, hooks HTTP, flags.
- rmcp, git2/gix, notify et rusqlite sont mûrs ou vivants.

**Contre**

- Pas de SDK officiel : on réimplémente la couche de contrôle (C2) ou on se contente d'une surface réduite (C1).
- Sous Windows, l'interruption propre exige de toute façon le control_request semi-documenté.
- La CLI publie quasiment chaque jour : il faut épingler la version, tester contre la CLI réelle et surveiller les capabilities.
- Crates communautaires peu maintenues ; la meilleure (claude-codes) n'affiche qu'une cible Linux.
- Gestion de session (liste, historique, fork partiel) à reconstruire.
- Mêmes limites WebView2 que B : moteur non figé, WebGPU incertain.
- Deux langages (Rust et TS) et un contrat IPC à maintenir (tauri-specta encore en RC, ou ts-rs).

**Taille et mémoire** : Installeur de quelques Mo (sans claude.exe, ou +346 Mo avec). RAM : WebView2 comparable à Electron, plus 10 à 30 Mo pour le cœur Rust, plus 215 à 350 Mo par agent. Gain d'environ 100 à 200 Mo au mieux par rapport à A, soit moins de 5 à 10 % avec 10 agents.

**Vélocité de dev** : Démarrage lent : il faut d'abord écrire la couche agent (parsing, permissions, sessions, reprise) avant de faire de la 3D. Compilation Rust de 10 à 30 s par itération côté backend, plus la maintenance continue face aux évolutions de la CLI. Claude Code sait écrire du Rust, mais la boucle compile/borrow-check et le double contrat ralentissent nettement par rapport à A.

**Verdict** : Viable techniquement, mais pas pertinent ici. À ne choisir que si tu veux Rust pour lui-même et acceptes de suivre un protocole non garanti. Dans ce cas, prendre C2, épingler la version de la CLI et tester avec des captures réelles.

### D. Electron TypeScript + modules natifs Rust ponctuels (napi-rs)

**Architecture** : La stack A, plus un workspace `native/` de crates compilées en .node par napi-rs 3.x, chargées dans repo-host ou agent-host (utilityProcess). Optionnellement, du Rust compilé en WASM (wasm-bindgen) dans un Web Worker du renderer pour la simulation du monde. Les fonctions exposées sont pures et le binaire est en asarUnpack. Le fichier index.d.ts est généré, donc aucun contrat écrit à la main.

**Intégration agent** : Identique à A : Agent SDK TS officiel complet. Rust reste hors du chemin agent.

**Pour**

- Rust uniquement là où il a un effet mesurable, retirable à tout moment.
- Types TS générés par napi, sans second contrat IPC.
- Node-API est ABI-stable : pas de rebuild à chaque montée d'Electron, à vérifier pour chaque version.
- MSVC est déjà requis pour node-pty, donc pas de nouvelle contrainte système.
- Le WASM en Web Worker décharge le thread principal pour la génération procédurale et le pathfinding, ce qui aide directement aux 60 fps.
- Le projet utilise déjà du Rust/WASM sans le dire : @react-three/rapier.

**Contre**

- Toolchain Rust en plus (cargo, napi build, prebuilds win32-x64-msvc).
- Gains probables faibles : git est lié à des E/S et à des processus, et le rendu est limité par le GPU et React. Il faut profiler avant.
- Une crate mal bornée (callbacks, ThreadsafeFunction) complique le débogage.
- Compilation Rust lente sur les itérations du module, mais isolée du reste.

**Taille et mémoire** : Comme A, plus 1 à 10 Mo par module .node ou .wasm. RAM négligeable en plus.

**Vélocité de dev** : Proche de A. Le coût Rust reste localisé aux modules, et le reste du projet garde HMR et TS de bout en bout.

**Verdict** : Meilleur compromis si tu tiens à Rust : profite de Rust sans payer le prix d'un second runtime ni d'un protocole agent non officiel.

## Recommandation

Garder l'option A (Electron 45 + TypeScript + Agent SDK TS) comme socle, et n'ajouter du Rust que selon l'option D, après profilage.

Pourquoi Rust + three.js via Tauri n'est pas plus pertinent ici :
1. Le rendu three.js est identique : WebView2 157 et Chromium 156 d'Electron utilisent le même moteur. Les 60 fps dépendent du nombre de draw calls, de React et du DOM, pas du langage du backend.
2. La mémoire est dominée par les processus claude.exe (215 à 350 Mo chacun, mesurés). Sous Windows, Tauri ne fait pas mieux qu'Electron, et parfois moins bien (#5889).
3. La taille est éclipsée par claude.exe (346 Mo), et un outil personnel n'a pas de contrainte d'installeur.
4. Surtout, la valeur du projet est le pilotage des agents. Le SDK officiel n'existe qu'en TS et en Python. Un backend Rust impose soit un sidecar Node (B, qui cumule les coûts), soit la réimplémentation d'un protocole de contrôle semi-documenté et déclaré instable (C). Sous Windows, même l'interruption propre d'un tour exige ce protocole, faute de SIGINT.

Pour garder la porte ouverte : isoler agent-host derrière le paquet `protocol` (zod) et garder le front R3F indépendant du shell. Un portage vers Tauri ne toucherait alors que le backend.

Réévaluer Tauri si l'une de ces conditions apparaît :
- Anthropic publie un SDK Rust officiel ou une spécification stable du protocole stream-json ;
- le runtime CEF de Tauri 3 (Chromium figé) passe en stable ;
- l'outil doit être distribué largement avec un petit installeur, sans embarquer claude.exe.

## Si tu veux du Rust malgré tout

Mettre Rust là où il a un effet mesurable, derrière des frontières simples, et jamais sur le chemin de l'agent.

1) Rust compilé en WASM dans un Web Worker du renderer, pour la simulation du monde :
- génération procédurale des quartiers et îlots par projet et worktree, et layout (force-directed ou grille) des entités ;
- pathfinding et steering des agents, tri des instances.
La sortie est un Float32Array, ou un SharedArrayBuffer si l'on active COOP/COEP sur le protocole de l'app, consommé directement par les InstancedMesh dans useFrame. C'est le seul endroit où Rust peut aider les 60 fps, en sortant du calcul du thread principal. La physique, si besoin, est déjà en Rust/WASM via @react-three/rapier.

2) napi-rs (napi 3.x) dans repo-host ou agent-host, uniquement pour un point chaud mesuré. Candidats :
- un scanner multi-worktrees en lecture avec gix ou git2 : status, ahead/behind, et détection de conflits par merge_trees en mémoire, sans lancer un processus git toutes les secondes ;
- un index plein texte du journal d'événements et des transcripts de l'app (tantivy) ;
- un fuzzy finder de fichiers (nucleo) ;
- le diff de très gros fichiers (imara-diff).
Garder la CLI git pour toutes les mutations : worktree add/remove/lock, commit, push, hooks et credential helpers. Le fichier index.d.ts est généré par napi : aucun contrat écrit à la main. Mettre les .node en asarUnpack et ne produire que des prebuilds win32-x64-msvc.

3) Des outils Rust autonomes derrière une interface documentée, donc sans couplage privé :
- un serveur MCP (rmcp 3.9) qui expose l'état du monde aux agents, par exemple des outils « signaler une étape » ou « demander une revue » que le monde 3D anime ;
- ou un petit relais de hooks HTTP.

Règles :
- Profiler d'abord avec DevTools Performance, r3f-perf ou renderer.info.
- Une crate correspond à une fonction pure ou à des buffers, sans callbacks bavards.
- Isoler le tout dans un workspace `native/` avec la CI.
- Sous Windows, utiliser un Dev Drive et un target-dir séparé pour rust-analyzer, pour limiter les temps de compilation.

Si tu veux malgré tout un backend Tauri, la meilleure forme est C2. Concrètement :
- prendre claude-codes, ou une implémentation calquée sur query.py du SDK Python (MIT) ;
- épingler la version de la CLI et vérifier les `capabilities` au démarrage ;
- gérer les permissions par can_use_tool, avec un repli MCP via --permission-prompt-tool ;
- tenir son propre index des sessions en SQLite ;
- écrire des tests de non-régression sur des captures stream-json réelles à chaque mise à jour de claude.

## Vérification adversariale

J'ai vérifié 20 affirmations structurantes en interrogeant directement les sources primaires le 12/11/2026 : code.claude.com, l'API GitHub, crates.io, docs.rs, le registre npm, releases.electronjs.org, des issues Tauri et WebView2, nodejs.org. J'ai aussi fait des mesures locales avec Get-Process et des tailles de fichiers.

Je n'ai pas pu réfuter la thèse centrale. L'Agent SDK n'est publié qu'en Python et en TypeScript, et la doc renvoie les autres langages vers `claude -p`. Le dépôt anthropics/claude-agent-sdk-rust renvoie 404, aussi bien sur le web que via l'API. Les crates Rust sont communautaires. Le protocole de contrôle n'a pas de spécification dédiée, mais la doc TS le reconnaît et en documente des fragments. Le SDK Python implémente bien les sous-types annoncés. Electron 45 embarque Chromium 156 et la machine a WebView2 157. Sur la mémoire, Tauri #5889 donne 370-399 Mo contre 312-318 Mo pour Electron. Le binaire claude.exe pèse 346 496 160 octets.

Erreurs à corriger :
- tauri 2.12.5 date du 21/10/2026, pas du 06/11/2026 ; le 06/11 correspond à 3.0.0-alpha.6.
- git2 0.21.0 date du 18/05/2026, pas du 06/10/2026, qui est la date de mise à jour des métadonnées. Il exige libgit2-sys ^0.18.4, donc une installation neuve résout 0.18.8+1.9.7, soit libgit2 1.9.7 et non 1.9.3.
- La cadence WebView2 de 2 semaines démarre en v152 selon l'annonce officielle, avec une première release le 24/08/2026 ; il n'y a donc pas de divergence entre v152 et v153.
- RAM mesurée maintenant : 257 à 359 Mo de working set par processus claude.exe CLI, contre 215 à 350 Mo annoncés.
- `claude agents --json --all` inclut aussi les sessions d'arrière-plan terminées.
- Dans #8920, je n'ai pas trouvé la mesure d'environ 10 s sous Windows ; seuls les plus de 30 s sur M2 Max y figurent.

Reste non vérifiable : l'activation par défaut de WebGPU dans WebView2 stable. Je n'ai trouvé aucune doc Microsoft dans un sens ou dans l'autre, et seul un test navigator.gpu dans un hôte WebView2 trancherait.

Nuances à ajouter :
- claude-codes parse aussi une réponse `get_usage` (coût et usage de session, pas l'usage du contexte).
- claude-agent-sdk-rs a un dépôt actif jusqu'au 04/10/2026, sans nouvelle release depuis février. Son README annonce aussi le changement de permissions et de modèle en vol.
- La fermeture de #5072 et la phrase « appears to work properly » viennent du rapporteur (Scirra), pas de Microsoft.
- gitoxide précise lui-même que crate-status.md est « Generated by Codex » : c'est indicatif.
- L'idée que, sous Windows, seul le control_request interrompt proprement est une inférence non documentée. Les citations sur lesquelles elle repose sont exactes : la doc de Claude Code sur SIGINT/SIGTERM et la doc Node sur Windows.

| Verdict | Affirmation | Correction | Source |
|---|---|---|---|
| confirmed | Il n'existe aucun SDK Agent officiel en Rust : la doc dit « programmable in Python and TypeScript » et, pour un autre langage, renvoie au CLI en sous-processus avec -p. L'organisation anthropics n'a aucun dépôt Rust. Le crate `claude-agent-sdk` 0.1.1 (30/09/2025) pointe vers anthropics/claude-agent-sdk-rust, qui renvoie 404 : ce n'est pas un SDK Anthropic. | Formulation exacte de la doc : « run the CLI as a subprocess with the `-p` flag and `--output-format json` ». Une recherche GitHub `org:anthropics claude-agent-sdk` ne renvoie que trois dépôts : claude-agent-sdk-python, claude-agent-sdk-typescript et claude-agent-sdk-demos. Le dépôt anthropics/claude-agent-sdk-rust renvoie 404, en web comme via l'API. Le crate claude-agent-sdk n'a que deux versions, 0.1.0 et 0.1.1, toutes deux du 30/09/2025, pour 4 320 téléchargements. | https://code.claude.com/docs/en/agent-sdk/overview.md ; https://api.github.com/search/repositories?q=org:anthropics+claude-agent-sdk ; https://api.github.com/repos/anthropics/claude-agent-sdk-rust (404) ; https://crates.io/api/v1/crates/claude-agent-sdk |
| confirmed | Le crate `claude-codes` 2.1.323 (10/11/2026) a été validé contre la CLI 2.1.322 et déclare « The Claude CLI protocol is unstable and evolving ». Côté contrôle, il couvre can_use_tool, hook_callback, mcp_message, initialize, interrupt et apply_flag_settings, mais pas set_permission_mode, set_model, get_context_usage ni rewind_files. Il a 29 étoiles et docs.rs ne liste qu'une cible Linux. | Dans control.rs, l'enum `ControlRequestPayload` contient exactement CanUseTool, HookCallback, McpMessage, Initialize, Interrupt et ApplyFlagSettings. Nuance : le crate type aussi la réponse au control request `get_usage` (`GetUsageResponse` : coût, durées, lignes modifiées, usage par modèle). Ce n'est pas l'équivalent de getContextUsage. La cible docs.rs est uniquement x86_64-unknown-linux-gnu. | https://crates.io/api/v1/crates/claude-codes ; https://docs.rs/claude-codes/latest/claude_codes/ ; https://docs.rs/crate/claude-codes/latest/source/src/io/control.rs ; https://api.github.com/repos/meawoppl/rust-code-agent-sdks |
| confirmed | Crates communautaires : claude-agent-sdk-rs 0.6.4 (09/02/2026), 78 étoiles, 14 issues ouvertes, revendique « 100% feature parity with Python SDK » et exige une CLI ≥ 2.0.0. claude-agent-sdk-rust 1.0.0 (03/03/2026) compte 536 téléchargements. Aucun n'est officiel. | Les chiffres sont exacts : 78 étoiles, 14 issues ouvertes, et pour claude-agent-sdk-rust, dépôt Wally869, 536 téléchargements. Nuances : - Le dépôt de claude-agent-sdk-rs a reçu des push jusqu'au 04/10/2026 : il est actif, mais sans nouvelle release depuis février. - Son README annonce aussi « change permissions, switch models mid-execution ». - Son fork_session sert à repartir d'un contexte neuf ; ce n'est pas un fork partiel jusqu'à un message. | https://api.github.com/repos/tyrchen/claude-agent-sdk-rs ; https://raw.githubusercontent.com/tyrchen/claude-agent-sdk-rs/master/README.md ; https://crates.io/api/v1/crates/claude-agent-sdk-rs ; https://crates.io/api/v1/crates/claude-agent-sdk-rust |
| confirmed | Le protocole de contrôle stream-json n'a pas de page de spécification. La référence TS reconnaît pourtant un « wire protocol » qu'un client peut piloter directement. Elle documente des fragments : l'enveloppe { type: "control_request", request_id, request }, pending_permission_requests dans la réponse à initialize, cancel_queued sur interrupt, et des capabilities (interrupt_receipt_v1…). Le protocole est donc toléré et versionné, mais pas spécifié comme interface stable. | Les citations sont exactes : « A client that drives the CLI's control protocol directly… can set `cancel_queued: true` » et « if you parse the wire protocol yourself ». pending_permission_requests exige la CLI v2.1.268 ou plus, et interrupt_cancel_queued_v1 la v2.1.219 ou plus. Nuance : headless.md documente aussi publiquement le tableau `capabilities` du message system/init, qui « nam[es] the protocol behaviors this Claude Code version implements », pour détecter les fonctionnalités. Ces capabilities ne sont donc pas internes, même si la liste des requêtes de contrôle n'a pas de spécification dédiée. | https://code.claude.com/docs/en/agent-sdk/typescript.md ; https://code.claude.com/docs/en/headless.md ; https://code.claude.com/docs/en/cli-reference.md |
| confirmed | Le SDK Python (MIT) est l'implémentation lisible du protocole. Son query.py envoie initialize, interrupt, set_permission_mode, set_model, rewind_files, get_context_usage, mcp_status, mcp_reconnect, mcp_toggle et stop_task. Il traite en entrée can_use_tool, hook_callback et mcp_message. Le dépôt TypeScript ne contient pas les sources du SDK, et sessions.py pèse environ 81 Ko. | J'ai extrait tous ces sous-types du query.py actuel sur main (58 Ko). Il traite aussi en entrée task_started, task_updated et task_notification. La licence est MIT, Copyright 2025 Anthropic, PBC. sessions.py fait 81 385 octets. Le dépôt TS ne contient que .claude, .github, CHANGELOG.md, CLAUDE.md, LICENSE.md, README.md, examples et scripts, sans aucune source du SDK. | https://raw.githubusercontent.com/anthropics/claude-agent-sdk-python/main/src/claude_agent_sdk/_internal/query.py ; https://api.github.com/repos/anthropics/claude-agent-sdk-typescript/contents |
| confirmed | listSessions, getSessionMessages et forkSession(upToMessageId) sont des fonctions autonomes du SDK. SDKSessionInfo.fileSize est « Only populated for local JSONL storage ». Le format des transcripts JSONL est interne. Aucune commande CLI ne liste l'historique en JSON : `claude agents --json` ne couvre que les sessions actives. Sur Query existent interrupt, setPermissionMode, setModel, applyFlagSettings, getContextUsage, rewindFiles et reinitialize ; startup et prewarm sont des fonctions autonomes. | Tout est confirmé, à une précision près sur la CLI. `claude agents --json` affiche les sessions actives, mais `--json --all` « also includes completed background sessions ». Cela ne donne pas tout l'historique interactif, mais ce n'est pas limité aux sessions actives. sessions.md écrit : « The entry format is internal to Claude Code and changes between versions ». prewarm est marqué alpha. setPermissionMode, setModel et applyFlagSettings ne fonctionnent qu'en mode streaming input. | https://code.claude.com/docs/en/agent-sdk/typescript.md ; https://code.claude.com/docs/en/sessions.md ; https://code.claude.com/docs/en/cli-reference.md |
| confirmed | Mécanismes documentés utilisables depuis Rust : - `-p --input-format stream-json --output-format stream-json --verbose`, avec --include-partial-messages, --replay-user-messages et --include-hook-events ; - les événements system/init (avec capabilities), api_retry et permission_denied ; - `--permission-prompt-tool mcp__<srv>__<tool>`, chargé via --mcp-config ; - un hook PermissionRequest, possible en type http, pour approuver en mode Manual ; - `--permission-prompts none`. | Tous ces flags figurent dans cli-reference.md. headless.md dit qu'en mode Manual, sous -p, un appel qui demande une approbation est refusé « unless something approves it, such as a PermissionRequest hook or a --permission-prompt-tool ». Les hooks acceptent `type: "http"`, et la doc ne restreint pas ce type pour PermissionRequest ; seuls SessionStart et Setup sont restreints. Précisions à ajouter : - l'outil de permission ne peut pas approuver un outil MCP marqué requiresUserInteraction (CLI v2.1.199 ou plus) ; - les hooks passés via --settings ne tournent pas en --bare ; - --permission-prompts exige la CLI v2.1.259 ou plus ; - depuis la v2.1.302, `-p` démarre en mode Manual par défaut. | https://code.claude.com/docs/en/cli-reference.md ; https://code.claude.com/docs/en/headless.md ; https://code.claude.com/docs/en/hooks.md |
| confirmed | Interrupt et autres opérations sans SDK : - la doc dit « To end the turn instead, send SIGINT, or call the Agent SDK's interrupt() » ; - SIGTERM fait sortir avec le code 143 et laisse le tour inachevé ; - sous Windows, Node indique que 'SIGINT' « terminate[s] the process forcefully » ; - le rewind hors session passe par `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true claude -p --resume <id> --rewind-files <uuid>`, flag absent de --help ; - `/model sonnet` est accepté avec -p. | Toutes les citations sont exactes, dans headless.md et dans la doc Node child_process : « 'SIGKILL', 'SIGTERM', 'SIGINT' and 'SIGQUIT' terminate the process forcefully and abruptly ». file-checkpointing.md écrit : « The `--rewind-files` flag doesn't appear in `claude --help` output, but the CLI accepts it ». headless.md liste `/model`, `/effort`, `/fast` comme acceptant une valeur en argument avec -p. En revanche, la conclusion « sous Windows, seul le control_request interrompt proprement » est une inférence. La doc de Claude Code ne dit rien de spécifique à Windows sur l'interruption, et elle reste non vérifiée par un test. | https://code.claude.com/docs/en/headless.md ; https://nodejs.org/api/child_process.html ; https://code.claude.com/docs/en/agent-sdk/file-checkpointing.md |
| confirmed | Tailles et mémoire de l'agent : - claude.exe 2.1.322 pour Windows pèse 346 496 160 octets ; - le paquet @anthropic-ai/claude-agent-sdk-win32-x64 0.3.322 fait environ 346,5 Mo, et le SDK JS 5,2 Mo ; - node.exe 26.10 pèse 104,7 Mo ; - chaque processus claude.exe CLI occupe 215 à 350 Mo de working set. | Tailles confirmées : claude.exe fait 346 496 160 octets (installation npm et extension VS Code 2.1.322). Le paquet win32-x64 0.3.322 fait 346 496 736 octets décompressés, et @anthropic-ai/claude-agent-sdk 0.3.322 fait 5 182 651 octets. node.exe v26.10.0 pèse 104 714 056 octets. RAM mesurée maintenant avec Get-Process, sur 7 processus claude.exe CLI 2.1.321/2.1.322 : 257, 277, 277, 281, 302, 350 et 359 Mo. La fourchette observée est donc de 257 à 359 Mo, pas de 215 à 350 Mo. L'ordre de grandeur et la conclusion (environ 2,5 à 3,5 Go pour 10 agents) restent valables. | Mesure locale le 12/11/2026 (Get-Item, Get-Process) ; https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-win32-x64/latest ; https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/latest |
| confirmed | Tauri #5889, sous Windows 10 : Tauri utilise 370 à 399 Mo contre 312 à 318 Mo pour Electron. Un mainteneur résume : « you're basically benchmarking Webkit against Chromium ». Les mesures datent de 2022 à 2024. | Les chiffres sont exacts : Postman 399 Mo contre 318 Mo, vscode.dev 370 Mo contre 312 Mo. La citation est de JonasKruckenberg, membre du projet, le 02/01/2023. L'issue a été ouverte par jviotti le 21/12/2022 et fermée par lui-même le 17/05/2024, comme discussion sans action. Les mesures elles-mêmes datent de fin 2022. | https://github.com/tauri-apps/tauri/issues/5889 |
| confirmed | Electron 45 embarque Chromium 156 et Node 24.22. Le runtime WebView2 installé sur la machine est la version 157.0.4341.46, donc le moteur de rendu est le même. L'archive electron-v45.3.1-win32-x64.zip pèse 158,4 Mo. | Electron 45.3.1 (11/11/2026) embarque Chromium 156.0.8078.96 et Node 24.22.2. Côté WebView2, le registre EdgeUpdate et le dossier EdgeWebView\Application indiquent 157.0.4341.46 ; un dossier 156.0.4314.58 subsiste. Le zip pèse 158 352 921 octets. | https://releases.electronjs.org/releases.json ; https://api.github.com/repos/electron/electron/releases/tags/v45.3.1 ; registre local HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5} |
| confirmed | Le runtime WebView2 passe à une cadence de 2 semaines à partir de la version 152 ou 153 (août-septembre 2026, les sources divergent), sans changement d'API. | Il n'y a pas d'ambiguïté. L'annonce officielle indique « starting with Edge / WV2 v152 ». La première release à 2 semaines est sortie le 24/08/2026, puis toutes les 2 semaines à partir du 07/09/2026. La dernière version majeure à 4 semaines est la v151 (03/08/2026). L'annonce précise : « no changes to the WebView2 API ». | https://github.com/MicrosoftEdge/WebView2Announcements/issues/137 |
| confirmed | WebView2Feedback #5072 : powerPreference 'high-performance' restait sur l'iGPU. À partir de la v145, `--force_high_performance_gpu` passé via CoreWebView2EnvironmentOptions « appears to work properly ». L'issue a été fermée le 11/12/2025. | La citation et la date sont exactes. Précision : le commentaire et la fermeture (motif « completed ») viennent du rapporteur, Ashley de Scirra, et non de Microsoft. C'est un constat utilisateur, pas une garantie officielle. | https://github.com/MicrosoftEdge/WebView2Feedback/issues/5072 |
| unverifiable | WebGPU dans WebView2 : il n'existe pas de déclaration officielle de Microsoft. Dans Tauri #6381 (fermée « not planned »), WebGPU fonctionnait en 2023 via `--enable-unsafe-webgpu` dans additionalBrowserArgs. En février 2025, un mainteneur Tauri a répondu « yes » à la question « Electron est-il meilleur pour WebGPU multiplateforme ? ». | Les faits tirés de #6381 sont confirmés : fermeture « not planned » le 01/03/2023 ; FabianLars écrit que le flag via additionalBrowserArgs fonctionne en stable, « windows only » ; question de gavan-x et réponse « yes » le 28/02/2025. En revanche, l'état de WebGPU par défaut dans WebView2 stable reste non vérifiable. Aucune page learn.microsoft.com ne mentionne WebGPU. La seule réponse Microsoft trouvée date de mars 2022 (#2233) : « The WebView2 implementation will be based on the Edge implementation ». Elle ne dit rien de l'activation par défaut. Il faut tester navigator.gpu?.requestAdapter() dans un vrai hôte WebView2. | https://github.com/tauri-apps/tauri/issues/6381 ; https://github.com/MicrosoftEdge/WebView2Feedback/issues/2233 |
| incorrect | tauri 2.12.5 date du 06/11/2026, avec wry 0.57.2 et une branche 3.0.0-alpha.6. Selon les notes relayées par un site miroir, Tauri 3 alpha introduit un runtime CEF optionnel (tauri-runtime-cef), encore en alpha. | tauri 2.12.5 a été publié le 21/10/2026. La date du 06/11/2026 est celle de tauri 3.0.0-alpha.6 et de la mise à jour du crate. wry 0.57.2 date bien du 10/11/2026. Le runtime CEF est confirmé directement par les releases GitHub, sans passer par le miroir : tauri-runtime-cef v3.0.0-alpha.7 publié le 06/11/2026, et le crate sur crates.io existe depuis le 13/09/2026. | https://crates.io/api/v1/crates/tauri ; https://crates.io/api/v1/crates/wry ; https://api.github.com/repos/tauri-apps/tauri/releases ; https://crates.io/api/v1/crates/tauri-runtime-cef |
| confirmed | portable-pty 0.9.0 a été publié pour la dernière fois le 11/02/2025. Il gère ConPTY, et le dépôt wezterm reste actif avec des commits pty d'août-septembre 2026 non publiés. | 0.9.0, publié le 11/02/2025, reste la dernière version. Les sources contiennent src/win/conpty.rs (ConPtySystem, ConPtyMasterPty, ConPtySlavePty) et psuedocon.rs. Les derniers commits sur le chemin pty datent du 18/08, du 25/08 et du 12/09/2026. | https://crates.io/api/v1/crates/portable-pty ; https://docs.rs/crate/portable-pty/0.9.0/source/src/win/ ; https://api.github.com/repos/wezterm/wezterm/commits?path=pty |
| incorrect | git2 0.21.0 date du 06/10/2026 et embarque libgit2 1.9.3 (libgit2-sys 0.18.4+1.9.3). Repository offre worktree, worktrees, find_worktree, statuses, merge_trees et merge_commits. Worktree offre lock, unlock, is_locked, prune, is_prunable et validate, mais pas de remove. | git2 0.21.0 a été publié le 18/05/2026 ; le 06/10/2026 est la date de mise à jour des métadonnées du crate. Il dépend de libgit2-sys ^0.18.4, donc une installation neuve résout 0.18.8+1.9.7 (21/08/2026), soit libgit2 1.9.7 et non 1.9.3. La partie API est exacte : Worktree n'a pas de remove (seulement prune avec WorktreePruneOptions valid, locked et working_tree), et Repository a aussi graph_ahead_behind. | https://crates.io/api/v1/crates/git2 ; https://crates.io/api/v1/crates/git2/0.21.0/dependencies ; https://crates.io/api/v1/crates/libgit2-sys ; https://docs.rs/git2/0.21.0/git2/struct.Worktree.html |
| confirmed | gix 0.90.0 (22/10/2026). Sont faits : ouvrir et lister les worktrees, créer des worktrees liés, status index/worktree, merge de blobs à trois voies, merge_trees et merge_commits. Restent à faire : move, remove et repair de worktrees, la comparaison arbre/index, fsmonitor/untracked-cache et l'orchestration du merge. | Tout est confirmé dans crate-status.md. Ajouts : - « obtain 'prunable' information » et l'exécution des hooks (gix-hook) sont aussi non faits, ce qui renforce l'usage de la CLI pour les mutations ; - le fichier précise lui-même « Generated by Codex, but still good for an overview » : il est indicatif, pas contractuel. | https://raw.githubusercontent.com/GitoxideLabs/gitoxide/main/crate-status.md ; https://crates.io/api/v1/crates/gix |
| confirmed | napi 3.16.2 et napi-derive 3.7.1 (11/11/2026), @napi-rs/cli 3.10.12. Node-API rend le binaire « ABI-compatible with later Node.js releases », index.d.ts contient les déclarations TypeScript générées, et MSVC Build Tools est requis sous Windows. | Les versions et dates sont exactes. Citations exactes : « Node-API makes a native binary ABI-compatible with later Node.js releases that provide the Node-API level », « `index.d.ts`, the generated TypeScript declarations when type generation is enabled » et « MSVC Build Tools on Windows ». Les déclarations ne sont générées que si la génération de types est activée. | https://napi.rs/docs/introduction/getting-started ; https://crates.io/api/v1/crates/napi ; https://registry.npmjs.org/@napi-rs/cli/latest |
| confirmed | Sidecar Node dans Tauri : le guide compile avec pkg (@yao-pkg/pkg), déclare le binaire dans bundle.externalBin avec un suffixe -<target-triple>.exe et exige shell:allow-execute avec sidecar: true ; embarquer Node est « usually larger ». IPC : channel.rs (tauri 2.6.x) indique qu'un JSON de moins de ~8 Ko passe environ 2 fois plus vite par eval que par fetch sur WebView2 v135. | Le guide est confirmé ; la formulation exacte est « usually larger than a `pkg` packaged application ». Dans channel.rs de tauri 2.6.2, on trouve `MAX_JSON_DIRECT_EXECUTE_THRESHOLD: usize = 8192`, avec le commentaire « 8192 byte JSON payload runs roughly 2x faster through eval than through fetch on WebView2 v135 ». Autre point, non retenu dans ce tableau : dans Tauri #8920, « Around 300 rust libraries », la réponse de amrbashir (21/02/2024) et la mesure de plus de 30 s sur M2 Max sont confirmées, mais l'issue ne contient pas la mesure d'environ 10 s sous Windows. | https://v2.tauri.app/learn/sidecar-nodejs/ ; https://docs.rs/crate/tauri/2.6.2/source/src/ipc/channel.rs ; https://github.com/tauri-apps/tauri/issues/8920 |
