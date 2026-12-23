# Stack technique (recherche du 2026-11-12)

## Couches recommandées

| Couche | Choix | Version | Pourquoi |
|---|---|---|---|
| Shell desktop | Electron (Chromium + Node embarqués), une seule BrowserWindow principale avec fenêtres détachables optionnelles | 45.x : 45.0.0 sorti le 21/10/2026 (Chromium 156, Node 24.22, V8 15.6) ; 45.1.0 vu le 28/10/2026 | Le Claude Agent SDK (TS), node-pty, better-sqlite3 et @parcel/watcher tournent tous dans le Node embarqué, sans sidecar. La version de Chromium est figée, donc WebGL2/WebGPU, les blocklists GPU et les bugs restent reproductibles, contrairement à WebView2 qui se met à jour seul. On a aussi utilityProcess et MessagePort pour isoler les tâches lourdes, ainsi que le tray, les notifications natives, les raccourcis globaux et l'ouverture dans l'éditeur ou l'explorateur. Le poids (~150 Mo) ne compte pas pour un outil de dev perso. |
| Build / outillage | electron-vite (Vite 8 + Rolldown) pour main/preload/renderer/utility, electron-builder (NSIS) pour le packaging. TypeScript strict de bout en bout. npm, ou pnpm avec node-linker=hoisted | Vite 8.1.x (8.0 stable le 12/03/2026), Rolldown 1.0.x (stable le 07/05/2026). Vérifier qu'electron-vite déclare bien la compatibilité Vite 8 | HMR instantané sur le renderer et un seul outil pour les 4 cibles. electron-builder gère @electron/rebuild et asarUnpack, indispensables pour les modules natifs. Le mode hoisted évite les problèmes de symlinks pnpm avec les addons natifs et le packaging Electron. |
| Architecture des processus | Main process minimal (fenêtres, cycle de vie, distribution des MessagePort) + 3 utilityProcess : agent-host (sessions Agent SDK), pty-host (node-pty), repo-host (git, watcher, SQLite). Le renderer parle à chaque host par un MessagePort direct (MessageChannelMain), sans passer par le main. | API utilityProcess d'Electron 45 | Les flux à haute fréquence (sortie PTY, tokens streamés, événements d'outils) ne doivent jamais transiter par le main ni le bloquer. Un crash de ConPTY ou d'une session n'emporte pas l'UI. C'est le modèle de VS Code (ptyHost) et la recommandation Electron (préférer utilityProcess à child_process.fork). Le core reste du Node pur : on peut l'exposer plus tard en WebSocket pour un mode navigateur. |
| Pilotage des sessions Claude | @anthropic-ai/claude-agent-sdk (TypeScript) dans agent-host : un query() par session en mode streaming input (prompt = AsyncIterable), cwd = chemin du worktree, settingSources ['user','project','local'] pour retrouver CLAUDE.md/skills/permissions de la CLI, includePartialMessages, hooks (PreToolUse/PostToolUse/Stop/Notification) et canUseTool relayé à l'UI. Secours : spawn de `claude -p --input-format stream-json --output-format stream-json`. | 0.3.30x (0.3.302 au 16/10/2026, le paquet bouge chaque semaine : `npm view @anthropic-ai/claude-agent-sdk version`). Python claude-agent-sdk 0.2.168 en comparaison | L'API couvre exactement le besoin. interrupt() sert à interrompre, setPermissionMode()/setModel() à changer de mode ou de modèle en vol, canUseTool aux bulles approuver/refuser dans le monde 3D. On a aussi listSessions({ includeWorktrees }), getSessionMessages() pour l'historique, forkSession/resume, startup() (et prewarm() en alpha) pour démarrer vite, close() pour un nettoyage propre, et des événements SDKTaskProgress pour les sous-agents. C'est le SDK le plus riche des deux langages, dans le même langage que l'UI. |
| Moteur 3D | three.js + @react-three/fiber 9 avec WebGLRenderer (WebGL2) en v1. Couche matériaux et effets isolée dans un module render/ pour migrer vers WebGPURenderer/TSL (R3F v10) quand ce sera stable. | three r186 (sept. 2026, r187 annoncé début nov. 2026) ; @react-three/fiber 9.6.x stable (9.6.1) ; v10 encore en alpha (« WebGPU first ») | C'est l'écosystème 3D web le plus vaste et celui où Claude Code est le plus productif (corpus R3F/drei énorme). La scène (dizaines à quelques centaines d'entités animées) tient largement en WebGL2 avec instancing : le goulot sera React/DOM, pas le GPU. R3F v10 est en alpha, l'API TSL bouge encore (PostProcessing renommé RenderPipeline en r183), et pmndrs/postprocessing ainsi que plusieurs shaders drei restent WebGL-only. On prend la maturité maintenant et on garde WebGPU en ligne de mire. |
| Helpers 3D | drei : CameraControls pour le fly-to fluide vers un projet, Instances/Merged, Detailed (LOD), Text (SDF troika), Billboard, Bvh, PerformanceMonitor + AdaptiveDpr, useGLTF, ContactShadows/AccumulativeShadows. Ajouter @react-three/postprocessing (bloom sélectif + outline + SMAA) et maath/easing pour le damping. @react-three/rapier seulement si un avatar a besoin de collisions. | drei 10.7.8 stable (août 2026, 11.x en alpha) ; @react-three/rapier 2.x (R3F 9 / React 19) ; @react-three/postprocessing : dernière 3.x à confirmer via npm | Ces briques couvrent le style « jeu lisible » (contours, halo de statut, ombres douces) sans écrire de shader. La caméra pilotée par CameraControls est plus facile à manier qu'un contrôleur à la troisième personne avec physique. |
| Pipeline d'assets | Blender pour la modélisation, le bake AO/lightmaps et les atlas. Export glTF/GLB, optimisation avec gltf-transform (meshopt ou Draco, textures KTX2/Basis), composants générés par gltfjsx --transform. Assets 100 % originaux. | dernières stables | Moins de draw calls et de VRAM, chargement rapide, et des composants React typés que Claude Code sait manipuler. |
| UI 2D (HUD) | React + Tailwind CSS + shadcn/ui (Radix). Ajouter cmdk (palette Ctrl+K : « aller au projet », « nouvelle session », « approuver tout »), react-resizable-panels (docking chat/diff/terminal), sonner (toasts) et un virtualiseur (TanStack Virtual) pour les longs transcripts. | React 19.3.x (19.3 le 09/09/2026 : ViewTransition et Fragment Refs stables) ; Tailwind 4.3.x (4.3 le 08/05/2026) ; shadcn CLI dernière | C'est ce qui donne la meilleure productivité avec Claude Code. Les panneaux denses (diff, chat, terminal, listes) sont bien plus faciles à rendre lisibles en DOM qu'en 3D. Le HUD est posé en overlay au-dessus du Canvas. |
| État client | zustand en slices (projects, worktrees, sessions, permissions, ui) avec subscribeWithSelector. Le 3D lit l'état par getState() ou par des abonnements transitoires dans useFrame, sans re-render React. Les événements agents sont normalisés en union discriminée AgentActivity (idle / thinking / reading / editing / running / waiting_permission / error / done). XState v5 seulement si le cycle de vie se complique. | zustand 5.x ; zod 4 pour les schémas IPC (à confirmer via npm) | Store minimal et partageable entre React DOM et R3F. Les mises à jour transitoires sont la clé des 60 fps quand des dizaines d'agents émettent des événements. |
| Terminaux embarqués | @xterm/xterm + addons webgl, fit, search, web-links et serialize côté renderer. node-pty dans pty-host avec useConptyDll: true (ConPTY/OpenConsole embarqués et plus récents). Sortie regroupée (~8–16 ms) avec contrôle de flux. | @xterm/xterm 6.0.0 + addon-webgl 0.18 / fit 0.10 / search 0.15 / web-links 0.11 / serialize 0.13 ; node-pty 1.1.x stable (1.2.0 en beta) | C'est la référence, utilisée par VS Code. xterm 6 a abandonné le renderer canvas : il reste WebGL ou DOM. node-pty repose sur ConPTY et n'a plus winpty. |
| Diff viewer | Monaco DiffEditor via @monaco-editor/react, bundlé en local avec loader.config({ monaco }) et workers Vite, et chargé en lazy. Pour une vue de revue multi-fichiers en lecture seule : @pierre/diffs (Shiki, virtualisation, composants React). | monaco-editor / @monaco-editor/react : dernières stables ; @pierre/diffs 1.5.x | Monaco offre le diff côte à côte ou inline à la VS Code, l'édition et la navigation entre hunks, et Claude Code le connaît parfaitement. Son poids n'a pas d'importance dans Electron. @pierre/diffs est plus léger pour afficher beaucoup de fichiers. |
| Git / worktrees | CLI Git for Windows appelée via execa, avec une fine couche typée qui parse les formats porcelain -z (`worktree list --porcelain -z`, `status --porcelain=v2 -z`, `diff --numstat -z`). File d'attente sérialisée par dépôt et retry sur index.lock. | execa 9.x ; Git for Windows récent (≥ 2.4x) | Seule la CLI couvre fidèlement les worktrees, les hooks, les credential helpers et la config utilisateur. Claude Code utilise de toute façon la même CLI et Git Bash. Pas de module natif à reconstruire. |
| Persistance | better-sqlite3 (mode WAL) + drizzle-orm dans repo-host. Contenu : projets, positions dans le monde, mapping session ↔ worktree, préférences, journal d'événements pour la timeline et le replay. | better-sqlite3 12.x et drizzle-orm : dernières stables, à confirmer via npm | Synchrone, rapide et éprouvé. Drizzle donne un schéma typé et des migrations. C'est le driver SQLite par défaut de Drizzle. |
| Surveillance de fichiers | @parcel/watcher (natif, récursif, ignore géré côté natif) sur les worktrees actifs, avec node_modules et .git/objects exclus. En option, surveillance de ~/.claude/projects/**/*.jsonl pour afficher en spectateur les sessions lancées hors de l'outil (CLI, app desktop). | @parcel/watcher 2.x | Utilisé par VS Code, il coûte bien moins de CPU que chokidar sur de gros arbres Windows. L'activité principale vient des événements de l'agent : le watcher ne sert qu'à compléter (modifs manuelles, sessions externes). |
| Communication temps réel | MessagePort entre renderer et hosts, avec une petite couche RPC typée (requêtes/réponses + flux d'événements validés par zod), ou comlink. Coalescence des événements à 10–20 Hz pour l'état UI et des tokens à 1 flush par frame. | API Electron native | Latence minimale, zéro copie inutile via le main. Le contrat typé partagé (paquet `protocol`) permet à Claude Code de modifier front et back en un seul passage. |
| Tests / qualité | Vitest (unitaires : parseurs git, mapping d'événements, reducers) + Playwright avec son support Electron (_electron.launch) pour l'E2E. ESLint + Prettier, ou Biome. | dernières stables | Les tests sur les parseurs porcelain et la machine d'états agent permettent d'itérer vite avec Claude Code sans casser le pilotage réel. |

## Justification

Recommandation : une stack 100 % TypeScript avec Electron 45, React 19.3 et React Three Fiber 9 (three.js r186/r187, WebGL2), le Claude Agent SDK TypeScript, xterm.js 6 + node-pty, Monaco, la CLI git via execa, et better-sqlite3 + drizzle.

Pourquoi : chaque contrainte dure tombe dans le même runtime Node/Chromium.
(a) Le SDK TypeScript est le plus riche des deux : streaming input, canUseTool, interrupt, setPermissionMode, hooks, listSessions({ includeWorktrees }), forkSession, startup/prewarm.
(b) node-pty/ConPTY est le standard Windows éprouvé par VS Code.
(c) La CLI git est la seule option fiable pour les worktrees.
(d) R3F + drei + un HUD React/shadcn donnent une 3D fluide et une UI texte riche sans pont entre deux mondes.
(e) Un seul langage, et celui où Claude Code est le plus productif.

Architecture conseillée :
- un main process très mince ;
- trois utilityProcess : agent-host, pty-host, repo-host ;
- des MessagePort directs vers le renderer ;
- un paquet `protocol` partagé (types + zod) ;
- un modèle d'événements normalisé AgentActivity (reading / editing / running / waiting_permission / error / done), dérivé des blocs tool_use (Read/Grep/Glob = lecture, Edit/Write = édition, Bash = commande) et des hooks, qui pilote directement les animations.

Comme le core est du Node pur, un mode « navigateur local » (serveur WebSocket sur 127.0.0.1 + token) reste possible plus tard sans réécriture.

État de l'art vérifié (nov. 2026) :
- Electron 45.0.0 est sorti le 21/10/2026 (Chromium 156, Node 24.22).
- three.js est en r186 (sept.) et r187 vient d'être annoncé.
- R3F 9.6.x est stable ; la v10 « WebGPU first » est encore en alpha.
- drei 10.7.8 est stable (11 en alpha).
- Babylon.js 9 (mars 2026), Godot 4.7 (juin, export web toujours en WebGL2 uniquement), Bevy 0.19 (juin), Tauri 2.12 (sept.).
- xterm 6.0 ; Vite 8 + Rolldown 1.0 ; React 19.3 ; Tailwind 4.3.

WebGPU :
- Chromium/Edge le livrent sur Windows (D3D12) depuis la v113, donc Electron 45 l'expose.
- WebView2 suit les versions d'Edge, mais je n'ai trouvé aucune déclaration officielle récente sur son activation par défaut. L'ancien ticket Tauri parlait d'un flag nécessaire en canal stable.
- Dans tous les cas, WebGPU n'est pas nécessaire au volume de cette scène. WebGPURenderer garde un fallback WebGL2 si tu veux explorer plus tard.

Points d'attention :
- Authentification : selon la doc de l'Agent SDK, sauf accord préalable, un produit tiers ne doit pas proposer la connexion claude.ai. Pour un outil distribué, il faut une clé API (ou Bedrock/Vertex). Pour un usage strictement personnel, vérifie les conditions en vigueur, ou pointe pathToClaudeCodeExecutable vers ta CLI.
- Branding : la charte de l'Agent SDK interdit d'appeler le produit « Claude Code » ou d'imiter ses visuels. Cela rejoint la contrainte IP : nom, logo et univers 100 % originaux.
- Versions : celles qui sont marquées « à confirmer » (zustand, better-sqlite3, drizzle, execa, monaco) n'ont pas pu être vérifiées en ligne. Lance `npm view <pkg> version` au scaffolding.

## Alternatives écartées

### Babylon.js 9 (3D)

- Pour : Moteur complet et TypeScript natif : Inspector, GUI, physique Havok, WebGPU mature, Frame Graph, éclairage clusterisé, rendu de grands mondes. Soutenu par Microsoft, version 9 sortie le 26/03/2026.
- Contre : API impérative. L'intégration React (react-babylonjs) est moins vivante que R3F, et Claude Code la connaît moins. Il faut un pont entre l'UI React et la scène, et le bundle est plus lourd.
- Verdict : Solide numéro 2. À choisir seulement si tu préfères un moteur « tout compris » impératif à l'écosystème React.

### PlayCanvas 2.x (+ @playcanvas/react)

- Pour : Très performant, WebGPU avec fallback WebGL2, excellent sur les Gaussian splats, moteur léger (v2.24).
- Contre : Workflow centré sur l'éditeur cloud. Liaisons React jeunes, écosystème et corpus plus petits.
- Verdict : Non retenu.

### Threlte 8 (Svelte 5)

- Pour : Peu de code passe-partout, bonnes performances, three.js en dessous, Threlte Studio.
- Contre : Écosystème plus réduit que drei. UI (shadcn-svelte/bits-ui) moins fournie. Claude Code est un peu moins fiable sur les runes Svelte 5 que sur React.
- Verdict : Valable si tu aimes Svelte, sinon React + R3F.

### WebGPURenderer + TSL dès la v1 (R3F 9 avec gl async, ou R3F v10 alpha)

- Pour : Pérenne : compute shaders, coût CPU par draw call plus bas, post-process TSL natif (RenderPipeline). La v10 en fait le chemin par défaut.
- Contre : R3F v10 est en alpha et l'API TSL bouge encore. pmndrs/postprocessing et plusieurs shaders drei sont WebGL-only. Le gain est nul à l'échelle de cette scène.
- Verdict : Pas en v1. Isoler render/ et migrer quand R3F v10 sera stable.

### Godot 4.7

- Pour : Excellent éditeur de niveaux, animation, physique Jolt par défaut, gratuit.
- Contre : Pas de terminal PTY, de diff ou de chat riche sans GDExtension ni WebView. L'Agent SDK exige un sidecar Node/Python et de l'IPC. L'UI texte dense est moins bonne que le web. L'export web est en WebGL2 uniquement.
- Verdict : Non : parfait pour un jeu, mauvais pour un outil de productivité centré sur le texte.

### Unity 6

- Pour : Outillage AAA, assets, animation.
- Contre : Lourd, licence, C#, UI Toolkit faible pour le diff et le terminal, sidecar obligatoire pour l'Agent SDK, itération lente.
- Verdict : Non.

### Bevy 0.19 (Rust)

- Pour : ECS très performant, Rust, rendu moderne.
- Contre : Pré-1.0 avec des ruptures tous les ~6 mois. UI (bevy_ui/Feathers) immature pour le diff, le terminal et le chat. Pas d'Agent SDK Rust. Temps de compilation pénalisants pour l'itération.
- Verdict : Non.

### Tauri 2.12 + sidecar Node

- Pour : Binaire et RAM réduits, backend Rust (portable-pty, gix), sécurité par capabilities.
- Contre : L'Agent SDK, node-pty et SQLite en Node imposent un sidecar (Node SEA) et un double pont IPC. WebView2 evergreen non figeable, sauf avec un runtime Fixed Version (+150 Mo). Aucune confirmation officielle récente sur WebGPU par défaut dans WebView2. Deux langages à maintenir.
- Verdict : Non retenu : la complexité ajoutée ne paie pas pour un outil perso.

### App web locale (serveur Node + navigateur)

- Pour : Boucle de dev la plus simple, rien à packager, accessible depuis une tablette ou un autre poste.
- Contre : Pas de tray, notifications natives ni raccourcis globaux. Onglet bridé en arrière-plan. Un serveur qui expose PTY + agent est un vecteur d'exécution de code à distance : il faut l'écouter sur 127.0.0.1 avec token et contrôle d'Origin.
- Verdict : Bon mode secondaire ou prototype. L'architecture recommandée le permet sans réécriture.

### Backend Python (claude-agent-sdk 0.2.x)

- Pour : SDK officiel, écosystème data.
- Contre : PTY Windows via pywinpty, packaging (PyInstaller) pénible, deux langages, SDK TS plus riche (prewarm, gestion des sessions, /core).
- Verdict : Non.

### Backend Rust

- Pour : Performance, binaires uniques.
- Contre : Pas d'Agent SDK : il faudrait parser le stream-json de la CLI soi-même. Itération plus lente pour un développeur seul.
- Verdict : Non.

### Spawn direct de la CLI `claude -p --output-format stream-json`

- Pour : Aucune dépendance SDK, version identique à ta CLI.
- Contre : Il faut réimplémenter le protocole de contrôle (permissions, interrupt, changement de mode) et suivre ses évolutions.
- Verdict : Plan B seulement. L'Agent SDK encapsule déjà tout ça.

### CodeMirror 6 merge / @pierre/diffs à la place de Monaco

- Pour : CM6 est léger et modulaire (merge unifié avec accepter/refuser). @pierre/diffs est basé sur Shiki, virtualisé et propose des composants React.
- Contre : Moins « VS Code » que Monaco, plus de code d'intégration pour l'édition.
- Verdict : @pierre/diffs en complément pour la revue multi-fichiers. Monaco reste le principal.

### simple-git / isomorphic-git / nodegit

- Pour : simple-git : API chaînable. isomorphic-git : JS pur, sans binaire git. nodegit : libgit2 natif.
- Contre : simple-git n'ajoute presque rien pour les worktrees (raw()). isomorphic-git n'a pas de support worktree de première classe et diverge de la vraie CLI. nodegit : module natif peu maintenu et rebuild Electron pénible.
- Verdict : execa + CLI git (simple-git acceptable). isomorphic-git et nodegit sont à éviter.

### node:sqlite (intégré à Node) au lieu de better-sqlite3

- Pour : Aucun rebuild natif.
- Contre : Pas de driver Drizzle officiel (adaptateur communautaire). Il manque stmt.raw() et transaction(). Statut dans le Node d'Electron à vérifier.
- Verdict : À réévaluer plus tard. better-sqlite3 pour l'instant.

### chokidar 5

- Pour : JS pur, ESM-only, une seule dépendance, Node 20+.
- Contre : Filtrage côté JS sur de gros arbres, CPU élevé rapporté sous Windows.
- Verdict : Repli acceptable. @parcel/watcher est préféré.

### drei <Html> pour toutes les étiquettes vs HUD overlay

- Pour : <Html> est pratique pour coller du DOM à un objet 3D.
- Contre : Chaque instance recalcule et réécrit un style DOM à chaque frame : coût de layout qui explose avec des dizaines d'agents.
- Verdict : HUD overlay + texte SDF et icônes instanciées dans la scène. <Html> limité à 1–3 éléments contextuels (menu de l'entité sélectionnée).

## Performance

- Budget de frame : 16,6 ms, dont ≤ 6–8 ms de JS par frame. Viser < 150–300 draw calls, < 1 M triangles et 1 seule lumière à ombres dynamiques. Contrôler en continu avec renderer.info, stats-gl ou r3f-perf (vérifier la compat R3F 9).
- Instancing systématique : un InstancedMesh (drei <Instances>/<Merged>) par type d'objet répété (corps d'agents, tuiles, props, icônes de statut). BatchedMesh pour le décor statique hétérogène. Fusionner le décor statique à l'export (gltf-transform) avec un atlas de textures.
- Animations d'agents : préférer des animations procédurales (bob, rotation, squash, émissif pulsé via uniform) ou des VAT (vertex animation textures) aux SkinnedMesh. Garder moins de ~15–20 squelettes animés en même temps, avec des clips partagés.
- frameloop hybride : passer à "demand" + invalidate() quand toutes les sessions sont idle et que la caméra est immobile, revenir à "always" dès qu'un agent travaille ou que la caméra bouge (setFrameloop via useThree). Laisser backgroundThrottling actif pour couper le rendu quand la fenêtre est cachée.
- Zéro re-render React par frame : muter les refs dans useFrame, lire le store zustand via getState()/abonnements transitoires, jamais de setState dans useFrame, aucune allocation par frame (réutiliser Vector3/Quaternion/Color).
- Coalescer les flux : événements agents agrégés à 10–20 Hz vers l'état UI, tokens streamés accumulés dans un buffer et rendus une fois par frame au maximum, sortie PTY regroupée par tranches de 8–16 ms côté pty-host avec contrôle de flux.
- LOD et culling : drei <Detailed> pour bâtiments et agents, imposteurs/billboards au loin, masquer les étiquettes et effets au-delà d'une distance, frustum culling actif, et <Bvh> ou des hitbox simplifiées (layer dédié) pour le raycasting au pointeur.
- Baking : AO, lightmaps et ombres du décor statique bakés dans Blender ; ContactShadows avec frames={1} ou AccumulativeShadows. Si des ombres dynamiques existent : shadowMap.autoUpdate = false avec mise à jour seulement au changement.
- Post-process minimal : 1–2 passes (bloom sélectif sur les statuts + outline/toon), antialias:false sur le contexte + SMAA, DPR plafonné à dpr={[1, 1.5]} avec <PerformanceMonitor>/<AdaptiveDpr> pour dégrader proprement.
- Texte et icônes : texte SDF (drei <Text>/troika) et sprites d'icônes instanciés plutôt que du DOM. HUD en overlay DOM. drei <Html> réservé à l'entité sélectionnée, sans occlude="blending".
- Pas de backdrop-filter (verre dépoli) au-dessus du Canvas animé : il recompose toute la zone à chaque frame. Utiliser des fonds semi-opaques pleins pour les panneaux.
- Contextes WebGL : Chromium en limite environ 16 actifs, et la scène en consomme un. N'attacher l'addon WebGL d'xterm qu'aux terminaux visibles, le disposer quand un onglet est caché (repli sur le renderer DOM) et gérer onContextLoss.
- Monaco et les panneaux lourds en lazy-load (import dynamique + Suspense), workers Monaco configurés via Vite, transcripts et listes de fichiers virtualisés (TanStack Virtual).
- Assets : GLB compressés (meshopt/Draco) avec textures KTX2/Basis, useGLTF.preload, Suspense avec un placeholder léger, et formes procédurales low-poly ou toon pour le style, moins coûteuses que des textures HD.
- GPU : Canvas avec gl={{ powerPreference: 'high-performance' }} et, sur portable hybride, le switch Electron force_high_performance_gpu. Vérifier app.getGPUFeatureStatus() au démarrage et proposer un mode « basse qualité ».

## Spécificités Windows

- node-pty / ConPTY : module natif à reconstruire pour l'ABI d'Electron (@electron/rebuild via electron-builder). Il faut VS Build Tools (charge « Desktop C++ », souvent avec les bibliothèques Spectre-mitigated) et Python. Activer useConptyDll: true pour profiter du conpty.dll/OpenConsole.exe embarqué, plus récent, et l'exécuter dans un utilityProcess (pty.kill() peut bloquer). Tuer l'arbre de processus (taskkill /T /F ou tree-kill) et libérer chaque PTY en fin de session pour éviter les fuites.
- Shells et encodage : détecter pwsh 7, puis Windows PowerShell 5.1, puis Git Bash (bash.exe --login -i). Forcer l'UTF-8 (TERM=xterm-256color ; sous PowerShell 5.1, [Console]::OutputEncoding = UTF8 / chcp 65001), sinon les accents français sortent corrompus.
- Claude Code sous Windows exige Git Bash. L'option env du SDK remplace l'environnement au lieu de le fusionner : passer { ...process.env, CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe' } avec un chemin résolu explicitement. Une app lancée depuis le menu Démarrer n'a pas forcément le même PATH que ton terminal.
- Electron 45 + ASAR : les descripteurs de fichiers ASAR bruts échouent désormais pour les addons natifs (EBADF), et on ne peut jamais lancer un exécutable depuis l'archive. Mettre en asarUnpack les **/*.node, le dossier conpty de node-pty, better-sqlite3, @parcel/watcher et le binaire claude.exe du paquet @anthropic-ai/claude-agent-sdk-win32-x64 (ou régler pathToClaudeCodeExecutable). Pour le bundling, voir l'entrée @anthropic-ai/claude-agent-sdk/core.
- Chemins longs : appliquer git config --global core.longpaths true et vérifier LongPathsEnabled. C'est un réglage système : l'outil doit seulement le détecter et l'expliquer, pas le modifier. Créer les worktrees dans une racine courte (ex. D:\wt\<repo>\<slug>) plutôt qu'en profondeur sous le projet.
- Noms de worktrees et branches : convertir en slug (feature/x devient feature-x) et refuser les noms réservés (CON, PRN, AUX, NUL, COM1–9, LPT1–9), les points ou espaces finaux et les collisions de casse (système de fichiers insensible à la casse).
- Normalisation des chemins : git renvoie C:/Users/..., Windows C:\Users\..., Git Bash /c/Users/.... Normaliser (path.win32 + lettre de lecteur et comparaison insensibles à la casse) avant de relier session, worktree et objet 3D, et avant de comparer avec le cwd des sessions SDK.
- Suppression de worktree : elle échoue si un processus garde un handle ou un cwd dedans (session agent, shell PTY, serveur de dev, VS Code, watcher, git fsmonitor--daemon, antivirus). Ordre : close() de la session, kill de l'arbre PTY, arrêt du watcher, `git fsmonitor--daemon stop`, puis `git worktree remove` avec retry/backoff, `--force` seulement après confirmation, et enfin `git worktree prune`. Rappel : le .git d'un worktree est un fichier, pas un dossier.
- Verrous git : plusieurs agents et l'UI peuvent lancer git en parallèle sur le même dépôt (index.lock, refs partagées entre worktrees). Sérialiser les opérations de l'outil par dépôt, réessayer sur index.lock et ne jamais supprimer un lock sans vérifier qu'aucun processus git ne tourne.
- Performance git : core.fsmonitor=true (FSMonitor intégré à Git for Windows) et core.untrackedCache=true accélèrent beaucoup git status sur les gros dépôts. Respecter .gitattributes et core.autocrlf pour éviter des diffs « fichier entier » dus aux fins de ligne, et prévoir un toggle « ignorer espaces/EOL » dans le diff.
- Antivirus : le scan temps réel de Defender ralentit les checkouts de worktree (chaque worktree est une copie complète), npm install par worktree, le spawn de processus et le démarrage d'Electron. Recommander un Dev Drive (ReFS + performance mode de Defender) pour les dépôts et worktrees. Exclusions et réglages Defender sont faits par toi, pas par l'outil. Une app non signée déclenche SmartScreen : signer ou lancer en dev.
- WebView2 (si Tauri) : le runtime evergreen change sous tes pieds. WebGPU dépend de la version Edge et de la blocklist GPU, sans confirmation officielle récente d'activation par défaut. Figer la version passe par le runtime Fixed Version (+~150 Mo). Dans Electron, Chromium est figé, mais la blocklist GPU peut quand même couper WebGL/WebGPU sur certains pilotes : tester navigator.gpu?.requestAdapter() et getGPUFeatureStatus(), avec repli WebGL2 ou qualité basse.
- GPU hybride : Windows peut affecter l'iGPU à l'app. Utiliser powerPreference high-performance, le switch force_high_performance_gpu et, au besoin, Paramètres > Graphismes par application.
- Mode web local : écouter sur 127.0.0.1 uniquement (0.0.0.0 déclenche le pare-feu Windows et expose le PTY), avec token + vérification d'Origin.
- pnpm : avec Electron et des modules natifs, utiliser node-linker=hoisted (ou npm) pour éviter les échecs de résolution et de packaging liés aux symlinks.

## Sources

- https://code.claude.com/docs/en/agent-sdk/typescript
- https://code.claude.com/docs/en/agent-sdk/overview
- https://www.developersdigest.tech/agent-frameworks/claude-agent-sdk
- https://www.electronjs.org/blog/electron-45-0
- https://newreleases.io/project/npm/electron/release/45.0.0
- https://electronjs.org/docs/latest/api/utility-process
- https://superset.sh/cs/blog/terminal-daemon-deep-dive
- https://v2.tauri.app/blog/tauri-2.12
- https://github.com/tauri-apps/tauri/issues/6381
- https://web.dev/blog/webgpu-supported-major-browsers
- https://learn.microsoft.com/microsoft-edge/web-platform/release-notes/148
- https://cgworld.jp/flashnews/01-202610-Threejs-r186.html
- https://techora.ru/news/three-js-r187-renderit-pochti-2-2026-11-04
- https://app.cinevva.com/es/news/2026-03-18-threejs-r183-render-pipeline
- https://www.utsubo.com/blog/threejs-2026-what-changed
- https://newreleases.io/project/npm/@react-three/fiber/release/10.0.0-alpha.6
- https://releasealert.dev/npmjs/@react-three/fiber
- https://newreleases.io/project/npm/@react-three/drei/release/10.7.8
- https://github.com/pmndrs/react-three-rapier
- https://blogs.windows.com/windowsdeveloper/2026/03/26/announcing-babylon-js-9-0
- https://newreleases.io/project/github/playcanvas/engine/release/v2.24.0
- https://threlte-git-studio-threlte.vercel.app/docs/learn/advanced/migration-guides
- https://app.cinevva.com/news/2026-06-19-godot-4-7-released
- https://bevy.org/news/bevy-0-19/
- https://newreleases.io/project/npm/@xterm/xterm/release/6.0.0
- https://gh.r-mj.com/wavetermdev/waveterm/pull/3095
- https://newreleases.io/project/github/microsoft/node-pty/release/v1.1.0-beta29
- https://cdn.jsdelivr.net/npm/@pierre/diffs@1.5.1/README.md
- https://www.pkgpulse.com/guides/monaco-editor-vs-codemirror-6-vs-sandpack-in-browser-2026
- https://rxdb.info/articles/electron-sqlite.html
- https://github.com/FedorenkoCodes/drizzle-orm-node-sqlite
- https://npm-compare.com/isomorphic-git,nodegit,simple-git
- https://vite.dev/blog/announcing-vite8
- https://voidzero.dev/posts/announcing-rolldown-1-0
- https://react.dev/blog/2026/09/09/react-19-3
- https://infoq.com/news/2026/04/tailwind-css-4-2-webpack
- https://gitforwindows.org/git-cannot-create-a-file-or-directory-with-a-long-path.html
- https://learn.microsoft.com/defender-endpoint/microsoft-defender-endpoint-antivirus-performance-mode
- https://github.com/anthropics/claude-code/issues/10152
