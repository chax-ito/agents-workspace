# Intégration Claude Code (recherche du 2026-11-12)

État relevé le 2026-11-12 (SDK TypeScript 0.3.322 embarquant Claude Code 2.1.322 ; SDK Python 0.2.180). Une application locale tierce peut piloter Claude Code de trois façons : (1) le SDK in-process, c'est-à-dire query() en mode streaming input côté TypeScript et ClaudeSDKClient côté Python, qui embarque le harness Claude Code ; (2) la CLI headless claude -p avec --output-format stream-json et --input-format stream-json ; (3) les hooks, au nombre de 33 événements avec les types command, http, mcp_tool, prompt et agent, qui permettent d'observer en temps réel une session y compris lancée ailleurs, et même de répondre aux demandes de permission via PermissionRequest. Points d'attention : l'ancienne API v2 (unstable_v2_createSession, send/stream) a été retirée dans le SDK TS 0.3.142 ; aucune API documentée ne permet de s'attacher à un terminal interactif quelconque (seuls claude --bg/attach, /background, /remote-control et les hooks sont documentés) ; un login claude.ai dans une app tierce est encadré par les conditions d'Anthropic (voir authAndTerms). Sources principales : https://code.claude.com/docs/en/agent-sdk/overview.md , https://code.claude.com/docs/en/agent-sdk/typescript.md , https://code.claude.com/docs/en/agent-sdk/python.md , https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode.md , https://code.claude.com/docs/en/agent-sdk/permissions.md , https://code.claude.com/docs/en/agent-sdk/hooks.md , https://code.claude.com/docs/en/agent-sdk/cost-tracking.md , https://code.claude.com/docs/en/headless.md , https://code.claude.com/docs/en/cli-reference.md , https://code.claude.com/docs/en/hooks.md , https://code.claude.com/docs/en/worktrees.md , https://code.claude.com/docs/en/sessions.md , https://code.claude.com/docs/en/agent-view.md , https://code.claude.com/docs/en/remote-control.md , https://code.claude.com/docs/en/authentication.md , https://code.claude.com/docs/en/legal-and-compliance.md , https://code.claude.com/docs/en/agent-sdk/typescript-v2-preview , https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/latest , https://pypi.org/project/claude-agent-sdk/ , https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md

## Capacités

### Installation et versions du SDK _(verified)_

TypeScript : npm install @anthropic-ai/claude-agent-sdk (dernière version publiée 0.3.322, qui embarque Claude Code 2.1.322 selon le registre npm). Python : pip install claude-agent-sdk (0.2.180, Python >= 3.10). La version du SDK suit celle de Claude Code : une fonctionnalité qui exige une version de Claude Code demande un SDK de même patch ou plus récent. Le SDK TS embarque un binaire natif ; l'option pathToClaudeCodeExecutable permet d'utiliser un binaire claude installé séparément. Un bundle doit importer depuis @anthropic-ai/claude-agent-sdk/core (SDK >= 0.3.282).

Source : https://code.claude.com/docs/en/agent-sdk/typescript.md

### query() et options clés _(verified)_

TS : query({ prompt, options }) renvoie un objet Query (AsyncGenerator de SDKMessage). prompt = string ou AsyncIterable<SDKUserMessage>. Python : query(prompt=..., options=ClaudeAgentOptions(...)) renvoie un AsyncIterator de messages. Options : cwd ; resume (avec forkSession / fork_session, et resumeSessionAt pour un UUID de message) ; continue / continue_conversation ; permissionMode / permission_mode (default, dontAsk, acceptEdits, bypassPermissions, plan, auto) ; canUseTool / can_use_tool (n'est appelé que si ni une règle ni le mode n'ont tranché) ; hooks ; mcpServers / mcp_servers ; allowedTools / disallowedTools ; settingSources / setting_sources ([] désactive user, project et local) ; model ; includePartialMessages / include_partial_messages ; abortController ; systemPrompt = { type: 'preset', preset: 'claude_code', append } ; maxTurns ; maxBudgetUsd ; thinking ; enableFileCheckpointing.

Source : https://code.claude.com/docs/en/agent-sdk/typescript.md

### Méthodes du Query object et de ClaudeSDKClient _(verified)_

TS (Query) : interrupt(), setPermissionMode(mode), setModel(model), streamInput(), initializationResult() (commandes, modèles, agents, compte), supportedCommands/Models/Agents(), mcpServerStatus(), getContextUsage(), reconnectMcpServer / toggleMcpServer / setMcpServers, rewindFiles(userMessageId, {dryRun}) (nécessite enableFileCheckpointing), stopTask(), backgroundTasks(), close(). interrupt, setPermissionMode et setModel ne sont disponibles qu'en mode streaming input. Python (ClaudeSDKClient) : connect(), query(prompt, session_id), receive_messages(), receive_response() (s'arrête au ResultMessage), interrupt(), set_permission_mode(), disconnect(). Pour une conversation multi-tours en Python, ClaudeSDKClient est l'interface recommandée.

Source : https://code.claude.com/docs/en/agent-sdk/typescript.md

### Types de messages SDK (init, assistant, user, stream_event, result) _(verified)_

system subtype init (TS, SDKSystemMessage) : session_id, cwd, model, tools, permissionMode, apiKeySource, claude_code_version, mcp_servers, plugins, slash_commands, skills, capabilities (ex. interrupt_receipt_v1). assistant (SDKAssistantMessage) : message (BetaMessage avec id et usage), parent_tool_use_id, session_id. user (SDKUserMessage) : message, parent_tool_use_id, uuid (utilisable avec forkSession). stream_event (SDKPartialAssistantMessage, seulement avec includePartialMessages) : event = événement brut de l'API, parent_tool_use_id toujours null. result (SDKResultMessage) : subtype success ou error_max_turns, error_during_execution, error_max_budget_usd, error_max_structured_output_retries ; session_id, total_cost_usd, usage (boucle principale seule), modelUsage (par modèle, sous-agents inclus, costUSD), num_turns, duration_ms, permission_denials, errors. Autres : hook_started/hook_progress/hook_response (avec includeHookEvents), SDKTaskNotificationMessage. En Python, le init est un SystemMessage (subtype + data) ; le champ session_id dans data n'est pas confirmé par la doc lue.

Source : https://code.claude.com/docs/en/agent-sdk/typescript.md

### Mode streaming input (multi-tours, contrôle en cours de route) _(verified)_

Le prompt est un AsyncIterable<SDKUserMessage> alimenté au fil de l'eau ; les messages sont mis en file et traités séquentiellement ; interrupt() arrête le tour en cours sans tuer la session. Chaque tour émet son propre result, et en mode streaming les totaux de coût sont cumulatifs sur l'appel. La doc recommande ce mode (images, file de messages, interruption, permissions interactives, session persistante). Le mode single message est un one-shot sans interruption ni changement de mode en cours.

Source : https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode.md

### API de session du SDK (lister, relire, forker) _(verified)_

TS : listSessions({ dir?, limit?, includeWorktrees? }) renvoie SDKSessionInfo (sessionId, summary, lastModified, cwd, gitBranch, firstPrompt, customTitle, tag, createdAt), trié par lastModified décroissant ; getSessionMessages(sessionId, { dir, limit, offset, includeSystemMessages }) ; forkSession(sessionId, { dir, upToMessageId, title }) renvoie un nouveau sessionId utilisable avec resume. Python (fonctions synchrones) : list_sessions, get_session_messages, get_session_info, rename_session, tag_session, fork_session. L'ancienne API v2 unstable_v2_createSession / send() / stream() a été retirée dans le SDK TS 0.3.142 ; la doc v2 encore publiée est historique. Remplacer par query() avec AsyncIterable ou options.resume.

Source : https://code.claude.com/docs/en/agent-sdk/typescript.md

### CLI headless claude -p : flags utiles _(verified)_

claude -p 'prompt' --output-format text|json|stream-json ; --verbose ; --include-partial-messages (requiert -p et stream-json) ; --input-format stream-json (entrée JSON sur stdin pour multi-tours) ; --replay-user-messages (accusé des messages entrants) ; --include-hook-events ; --forward-subagent-text ; --resume <id|nom|chemin.jsonl> (avec un prompt, envoie un tour de suivi) ; --continue / -c ; --session-id <uuid> (UUID valide obligatoire) ; --fork-session ; -n / --name ; --permission-mode (default, acceptEdits, plan, auto, dontAsk, bypassPermissions, manual) ; --permission-prompt-tool mcp__<serveur>__<outil> ; --permission-prompts none (refuse au lieu d'attendre l'hôte) ; --settings (fichier ou JSON, 2 Mo max) ; --setting-sources user,project,local ; --allowedTools / --disallowedTools ; --max-budget-usd ; --max-turns ; --json-schema ; --bare (recommandé pour les appels scriptés, mais ne lit ni OAuth ni keychain) ; -w / --worktree [nom|#PR] ; --bg ; --desktop ; --remote-control / --rc. Codes de sortie : 0 en cas de succès, non nul en cas d'échec ; SIGTERM sort avec 143 et laisse le tour inachevé ; SIGINT ou interrupt() termine le tour proprement.

Source : https://code.claude.com/docs/en/cli-reference.md

### Format stream-json (sortie CLI) _(verified)_

Premier événement system/init (session_id, model, tools, mcp_servers, plugins, plugin_errors, mcp_server_errors, capabilities), précédé éventuellement de plugin_install et de hook_started/hook_progress/hook_response pour les hooks SessionStart/Setup. Ensuite : stream_event (événements bruts de l'API, dont text_delta, si --include-partial-messages), assistant et user (avec parent_tool_use_id pour les sous-agents), system/api_retry (attempt, max_retries, retry_delay_ms, error_status, error), permission_denied, hook events si --include-hook-events. La dernière ligne est le message result avec coût, usage et session_id.

Source : https://code.claude.com/docs/en/headless.md

### Worktrees natifs (--worktree / -w) _(verified)_

claude -w <nom> crée <repo>/.claude/worktrees/<nom>/ sur une branche worktree-<nom> (nom généré si omis). Relancer avec le même nom rouvre le worktree. claude --worktree '#1234' (ou URL de PR/MR) crée le worktree depuis la PR, dans .claude/worktrees/pr-1234 (mettre le # entre guillemets). .worktreeinclude (syntaxe gitignore) copie les fichiers ignorés comme .env dans chaque nouveau worktree. worktree.baseRef = fresh (défaut, branche par défaut du remote) ou head (HEAD local). Nettoyage : en session interactive, un worktree propre est supprimé à la sortie, sinon Claude propose de le garder ou de le supprimer ; les runs -p ne nettoient pas (utiliser git worktree remove). Sous-agents : isolation: worktree dans le frontmatter. Hooks WorktreeCreate (commande qui écrit le chemin sur stdout ; HTTP : hookSpecificOutput.worktreePath) et WorktreeRemove remplacent la logique git (SVN, Perforce...). Pendant une session dans un worktree, ${CLAUDE_PROJECT_DIR} reste à la racine projet, tandis que le champ cwd de l'entrée de hook suit le worktree. Les sessions en arrière-plan qui éditent sont isolées automatiquement (désactivable par worktree.bgIsolation = none).

Source : https://code.claude.com/docs/en/worktrees.md

### Hooks : liste des événements et types de handlers _(verified)_

33 événements. Par session : SessionStart, SessionEnd, Setup. Par tour : UserPromptSubmit, UserPromptExpansion, Stop, StopFailure. Boucle agentique : PreToolUse, PermissionRequest, PermissionDenied, PostToolUse, PostToolUseFailure, PostToolBatch. Sous-agents et tâches : SubagentStart, SubagentStop, TaskCreated, TaskCompleted, TeammateIdle. Autres : Notification, MessageDisplay, InstructionsLoaded, ConfigChange, CwdChanged, DirectoryAdded, FileChanged, WorktreeCreate, WorktreeRemove, PreCompact, PostCompact, PreModelSwitch, PostModelSwitch, Elicitation, ElicitationResult. Types de handlers : command (JSON sur stdin), http (POST du JSON d'entrée), mcp_tool, prompt (évaluation par un modèle, 30 s par défaut), agent (expérimental, 60 s). Timeout par défaut 600 s pour command, http et mcp_tool. Champs communs : session_id, transcript_path, cwd, permission_mode, hook_event_name, prompt_id, scratchpad_dir, effort, agent_id, agent_type.

Source : https://code.claude.com/docs/en/hooks.md

### Hooks : champs d'entrée et décisions utiles à un visualiseur _(verified)_

PreToolUse : tool_name, tool_input, tool_use_id ; décision via hookSpecificOutput.permissionDecision = allow, deny, ask ou defer. PostToolUse : tool_name, tool_input, tool_response, tool_use_id, duration_ms ; PostToolUseFailure : error, is_interrupt. PermissionRequest : tool_name, tool_input, permission_suggestions (pas de tool_use_id) ; décision via hookSpecificOutput.decision.behavior = allow ou deny ; exit 2 ignoré. Notification : message, title, notification_type (permission_prompt, idle_prompt, auth_success, elicitation_dialog...). Stop : last_assistant_message, stop_hook_active (exit 2 ou decision block relance la conversation). SubagentStop : agent_id, agent_transcript_path. SessionStart : source (startup, resume, clear, compact, fork), model. SessionEnd : reason. UserPromptSubmit : prompt. PreCompact / PostCompact : matcher manual ou auto. WorktreeCreate : name. Codes de sortie d'une commande : 0 = succès (un JSON sur stdout est appliqué), 2 = bloquant selon l'événement (stderr = raison), autre = erreur non bloquante.

Source : https://code.claude.com/docs/en/hooks.md

### Hooks HTTP _(verified)_

Le corps de la requête est le JSON d'entrée en POST (Content-Type application/json). Les headers acceptent $VAR seulement pour les variables listées dans allowedEnvVars. Réponse 2xx vide = succès ; 2xx avec objet JSON = décision appliquée comme pour une commande ; non-2xx, erreur de connexion ou contenu non JSON = erreur non bloquante ; timeout = hook annulé. onFailure: block (Claude Code 2.1.295 ou plus) bloque en cas d'échec. Conséquence : un hook HTTP sur PreToolUse ou PermissionRequest peut garder la réponse ouverte jusqu'au clic de l'utilisateur dans l'interface (timeout 600 s par défaut), ce qui fournit un mécanisme d'approbation à distance pour une session CLI. Si le visualiseur est éteint, l'échec est non bloquant et Claude retombe sur le flux de permission normal.

Source : https://code.claude.com/docs/en/hooks.md

### Hooks SDK (callbacks in-process) _(verified)_

options.hooks = { NomEvenement: [{ matcher, hooks: [callback], timeout, onFailure }] }. Callback TS : (input, toolUseID, { signal }) ; Python : (input_data, tool_use_id, context). Retour {} = ne rien changer ; hookSpecificOutput permet allow, deny, ask, defer, updatedInput et updatedToolOutput (PostToolUse) ; { async: true } pour les effets de bord sans attente. En TS, tous les événements sont disponibles (dont SessionStart, SessionEnd, WorktreeCreate, PostToolBatch, MessageDisplay). En Python, il n'y a pas de callbacks SessionStart/SessionEnd (à mettre en hooks command dans settings avec settingSources incluant project). Dans une session SDK, les notifications émises sont limitées (permission_prompt après environ 6 s d'attente sur canUseTool, plugin_notification, elicitation ; idle_prompt n'est pas émis).

Source : https://code.claude.com/docs/en/agent-sdk/hooks.md

### Permissions : ordre d'évaluation et approbation _(verified)_

Ordre : 1) hooks (un deny l'emporte ; un allow ne contourne pas les règles deny et ask) ; 2) règles deny (disallowed_tools et settings) ; 3) règles ask ; 4) mode de permission ; 5) règles allow (allowed_tools et settings) ; 6) canUseTool. Les appels approuvés plus tôt n'atteignent jamais canUseTool, donc un contrôle placé là est contourné. dontAsk refuse sans appeler canUseTool ; bypassPermissions n'est pas limité par allowed_tools ; plan envoie les éditions à canUseTool ; auto utilise un classifieur modèle. Règles scopées : Bash(npm test *). Pour un visualiseur d'approbation : canUseTool (SDK) ou hook PermissionRequest (CLI ou HTTP). Avec Claude Code 2.1.302 ou plus, un claude -p sans mode explicite démarre en Manual : une demande de permission est refusée sauf si un hook PermissionRequest ou --permission-prompt-tool l'approuve.

Source : https://code.claude.com/docs/en/agent-sdk/permissions.md

### Stockage des sessions sur disque _(verified)_

Transcripts JSONL : ~/.claude/projects/<projet>/<session-id>.jsonl. <projet> = chemin du répertoire de travail où chaque caractère non alphanumérique devient un tiret (ex. un chemin Windows donne un nom du type C--Users-...). Au-delà de 200 caractères, le nom est tronqué et suivi d'un hash. CLAUDE_CONFIG_DIR remplace la racine ~/.claude ; CLAUDE_CODE_PROJECT_DIR_NAME fixe le nom du dossier projet. Rétention par défaut : 30 jours (cleanupPeriodDays). Le format des entrées est interne et peut changer d'une version à l'autre : ne pas le parser en production. Interfaces stables : SDK listSessions et getSessionMessages, stream-json, /export, et transcript_path reçu par les hooks. Les sessions créées avec -p ou le SDK n'apparaissent ni dans le sélecteur /resume ni dans --continue, mais restent reprenables par --resume <id>.

Source : https://code.claude.com/docs/en/sessions.md

### Reprise, fork et branchement _(verified)_

claude --resume <id> cherche dans le projet courant et ses worktrees, puis dans tous les projets de la machine ; claude --resume <nom> ; claude --resume <chemin.jsonl>. claude -p --resume <id> 'prompt' envoie un tour de suivi et renvoie la réponse en JSON (session_id, result, total_cost_usd). --fork-session crée un nouvel ID en gardant l'original ; /branch fait de même dans une session. Côté SDK : resume plus forkSession (ou forkSession seul) et resumeSessionAt. Deux terminaux qui reprennent la même session sans fork entrelacent leurs messages dans un seul transcript. Une session qui se termine dans un worktree revient dans ce worktree à la reprise si le dossier existe encore.

Source : https://code.claude.com/docs/en/sessions.md

### S'attacher à une session interactive déjà ouverte (terminal ou app desktop) _(verified)_

Aucune API générique documentée ne permet à une app tierce de prendre le contrôle d'une session interactive ouverte dans un terminal ou dans l'app desktop (conclusion par absence dans les pages lues, confiance likely). Moyens documentés : (a) sessions lancées avec claude --bg ou basculées en arrière-plan avec /background (alias /bg) ; claude agents --json liste les sessions (state : working, blocked, done, failed, stopped) ; claude attach <id|nom> ouvre une session dans le terminal ; claude logs, claude stop, claude respawn, claude rm (la transcription reste accessible via --resume). (b) /remote-control (alias /rc) dans une session interactive, pilotable depuis claude.ai/code et l'app mobile ; une seule connexion active à la fois. (c) Hooks HTTP déclarés globalement pour observer toutes les sessions locales. (d) claude --desktop --continue ou --resume <id> ouvre la session dans l'app Desktop (macOS et Windows x64, abonnement requis).

Source : https://code.claude.com/docs/en/agent-view.md

### Agent view et sessions d'arrière-plan _(verified)_

claude --bg 'prompt' lance une session en arrière-plan et rend la main immédiatement ; claude --bg --exec 'cmd' lance une commande shell comme job. Superviseur local ; l'état détaillé dans ~/.claude/jobs/<id>/state.json n'est pas stable, il faut passer par claude agents --json [--all] (champs id, sessionId, name, cwd, state, waitingFor, status, pid, startedAt). --bg ne peut pas être combiné avec -p. Agent view est en research preview : l'interface et le JSON peuvent évoluer. Désactivable par disableAgentView ou CLAUDE_CODE_DISABLE_AGENT_VIEW. Les variables CLAUDE_CONFIG_DIR sont respectées par le superviseur.

Source : https://code.claude.com/docs/en/agent-view.md

### Authentification : API key vs abonnement _(verified)_

Ordre de priorité des identifiants : 1) fournisseur cloud (CLAUDE_CODE_USE_BEDROCK, _VERTEX, _FOUNDRY) ; 2) ANTHROPIC_AUTH_TOKEN (Bearer) ; 3) ANTHROPIC_API_KEY (en -p toujours utilisée si présente ; en interactif, une confirmation une fois) ; 4) apiKeyHelper ; 5) CLAUDE_CODE_OAUTH_TOKEN, généré par claude setup-token, valable un an, pour les abonnements Pro, Max, Ultra, Team ou Enterprise, sans Remote Control ni connecteurs claude.ai ; 6) profils Anthropic ou fédération ; 7) connexion par abonnement via /login (le défaut pour les abonnés). Stockage Windows : dans le dossier .claude du profil utilisateur (.credentials.json, hérite des ACL du profil). claude auth status renvoie du JSON avec authMethod (none, claude.ai, oauth_token, api_key, api_key_helper, third_party). En mode --bare, OAuth et keychain ne sont pas lus : il faut ANTHROPIC_API_KEY ou apiKeyHelper.

Source : https://code.claude.com/docs/en/authentication.md

### Conditions d'usage : abonnement claude.ai dans une app construite sur l'Agent SDK _(verified)_

Texte de la page Agent SDK (note) : sauf accord préalable, Anthropic n'autorise pas les développeurs tiers à proposer une connexion claude.ai ou des limites de débit pour leurs produits, y compris les agents construits sur l'Agent SDK ; il faut utiliser les méthodes d'authentification par clé API. Page Legal and compliance : l'OAuth est destiné aux achats de plans Free, Pro, Max, Ultra, Team et Enterprise pour un usage ordinaire des applications natives ; les développeurs qui construisent des produits avec l'Agent SDK doivent utiliser une clé API via la Console ou un fournisseur cloud ; Anthropic n'autorise pas à proposer une connexion claude.ai dans sa propre app, ni à router des requêtes via des identifiants de plan Free, Pro, Max ou Ultra au nom de ses utilisateurs, ni à collecter, stocker ou intermédier des identifiants ou jetons de session claude.ai. Exception rappelée : un utilisateur final peut se connecter au binaire Claude Code non modifié avec son propre abonnement. Les limites affichées pour Pro, Max et Ultra supposent un usage ordinaire et individuel de Claude Code et de l'Agent SDK. Usage du nom : ne pas appeler le produit « Claude Code » ou « Claude Code Agent » ; « Claude Agent » ou « X Powered by Claude » sont permis. Le SDK est régi par les Commercial Terms dès qu'il alimente un produit vendu à des clients.

Source : https://code.claude.com/docs/en/legal-and-compliance.md

### Suivi coûts, tokens et contexte par session _(verified)_

total_cost_usd est une estimation client-side (table de prix embarquée), pas la facture ; ne pas facturer des utilisateurs sur cette valeur. result.usage ne couvre que la boucle principale ; result.modelUsage (costUSD, inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens, costBasis) couvre tout l'arbre, sous-agents inclus, et doit être préféré. Dans un message assistant, output_tokens est un placeholder : lire les tokens de sortie dans le result. Dédupliquer les messages assistant par message.id. En mode streaming, les totaux du result sont cumulatifs sur l'appel (ne pas les sommer). Un /clear remet les totaux à zéro (SDKConversationResetMessage). Une reprise de session inclut les totaux précédents (Claude Code 2.1.277 ou plus). maxBudgetUsd / --max-budget-usd plafonne les dépenses de l'appel. Contexte : Query.getContextUsage() donne la répartition de la fenêtre. Cache : ENABLE_PROMPT_CACHING_1H ou CLAUDE_CODE_PROMPT_CACHE_TTL (5m ou 1h).

Source : https://code.claude.com/docs/en/agent-sdk/cost-tracking.md

### Remote Control (accès distant officiel) _(verified)_

claude --remote-control 'Nom' démarre une session interactive locale pilotable depuis claude.ai/code et l'app Claude mobile ; /remote-control (alias /rc) l'active dans une session existante. La session reste exécutée sur la machine locale. Conditions : abonnement Pro, Max, Ultra, Team ou Enterprise ; les clés API ne sont pas supportées ; sur Team et Enterprise, un Owner doit activer le toggle dans les réglages admin. Une seule connexion active par session : une autre connexion la reprend. Ce n'est pas un canal de transport pour une app tierce, mais un accès distant officiel à une session locale.

Source : https://code.claude.com/docs/en/remote-control.md

## Hooks utiles au visualiseur

- **SessionStart** : Apparition d'un agent dans le monde 3D (source : startup, resume, clear, compact ou fork ; model). Pour resume, seconds_since_last_response et context_tokens permettent d'afficher l'âge de la session.
- **SessionEnd** : Départ de l'agent du monde ; reason (clear, resume, logout, prompt_input_exit, other). Timeout très court (1,5 s) : ne rien faire de lourd.
- **UserPromptSubmit** : Passage en état Working et affichage du prompt dans la bulle de l'agent (champ prompt).
- **PreToolUse** : Animation de l'outil en cours (tool_name : Read, Edit, Write, Bash, Grep, Agent...) avec tool_input pour le détail. Peut servir de point d'approbation en HTTP : allow, deny, ask ou defer. Un hook qui ne répond pas bloque l'appel au timeout.
- **PostToolUse** : Fin d'action réussie ; duration_ms et tool_response pour l'effet visuel de fin ; un diff peut être reconstruit à partir de tool_input pour Edit et Write.
- **PostToolUseFailure** : Etat Error sur l'agent (error, is_interrupt pour distinguer une interruption utilisateur d'une vraie erreur).
- **PermissionRequest** : Etat Waiting for permission. Un hook HTTP peut garder la réponse ouverte jusqu'au clic dans l'UI, puis renvoyer hookSpecificOutput.decision.behavior allow ou deny (exit 2 est ignoré pour cet événement).
- **PermissionDenied** : Refus automatique par le mode auto : journalisation et indicateur d'attention, sans bloquer.
- **Notification** : Signal d'attente selon notification_type : permission_prompt (en CLI et SDK) ou idle_prompt (interactif seulement, pas émis en SDK).
- **Stop** : Tour terminé : passage en état Done et aperçu via last_assistant_message. Ne jamais renvoyer exit 2 ou decision block en mode observation, car cela relance la conversation.
- **StopFailure** : Tour terminé sur une erreur API : état Failed avec l'erreur associée (événement TS SDK et hooks CLI).
- **SubagentStart** : Création d'un satellite ou PNJ enfant rattaché à l'agent parent ; agent_id et agent_type.
- **SubagentStop** : Fin du satellite ; agent_transcript_path pour ouvrir le détail du sous-agent.
- **PreCompact** : Animation de compaction de contexte (matcher manual ou auto). Source utile pour l'indicateur de fenêtre de contexte.
- **PostCompact** : Fin de compaction : réinitialiser la jauge de contexte (SDK TS et hooks CLI).
- **WorktreeCreate** : Apparition d'un worktree dans le monde ; name. Pertinent seulement si l'app remplace la création git par un hook (WorktreeCreate command ou HTTP, qui doit renvoyer worktreePath).
- **WorktreeRemove** : Disparition du worktree du monde (seulement pour les worktrees créés par un hook WorktreeCreate).
- **TaskCreated / TaskCompleted** : Affichage des tâches sur l'agent (outil TaskCreate).
- **Elicitation / ElicitationResult** : Etat Waiting for user input quand un serveur MCP demande une information ; passage en Working après ElicitationResult.
- **MessageDisplay** : Bulle de texte complète une fois un message assistant terminé (texte entier, pas de delta). Pour du texte en direct, utiliser stream_event avec includePartialMessages.

## Authentification et conditions d'usage

Authentification (doc authentication) : deux familles. (1) Abonnement claude.ai (Pro, Max, Ultra, Team, Enterprise) via claude / /login (OAuth), défaut pour les abonnés ; claude setup-token produit un jeton longue durée d'un an pour CI et scripts (CLAUDE_CODE_OAUTH_TOKEN) mais ne donne accès ni à Remote Control ni aux connecteurs claude.ai. (2) Clé API Console via ANTHROPIC_API_KEY (ou apiKeyHelper, ou un fournisseur cloud Bedrock, Vertex, Foundry). Attention : si ANTHROPIC_API_KEY est défini dans l'environnement, Claude Code l'utilise dès que l'utilisateur l'approuve, ce qui fait facturer l'API et non l'abonnement ; l'app doit vérifier l'environnement (claude auth status donne authMethod) avant de lancer des sessions et afficher le mode de facturation actif. Conditions (doc legal-and-compliance et doc Agent SDK overview) : Anthropic n'autorise pas les développeurs tiers à proposer une connexion claude.ai ou des limites de débit de l'abonnement dans leur produit, ni à router des requêtes via des identifiants d'abonnement au nom de leurs utilisateurs, ni à collecter ou stocker les jetons OAuth ou de session. Les développeurs doivent utiliser une clé API (Console) ou un fournisseur cloud. Exception documentée : un utilisateur final peut se connecter au binaire Claude Code non modifié avec son propre abonnement. Interprétation pour ce projet (non juridique, à valider) : un outil strictement personnel qui pilote le binaire officiel installé, déjà connecté par l'utilisateur, sans lire ni stocker les jetons, reste dans l'esprit de cette exception ; dès qu'il est distribué à d'autres personnes, ou qu'il relaie des identifiants, il faut passer par une clé API. Les Commercial Terms s'appliquent à l'usage du SDK dans un produit vendu. Nom et branding : ne pas appeler le produit « Claude Code » ni reprendre son logo ; « Claude Agent » ou « <Nom> Powered by Claude » sont permis. Pour des questions de conformité, la doc renvoie vers le contact commercial d'Anthropic.

## Architecture d'intégration recommandée

Architecture recommandée : hybride, centrée sur le SDK TypeScript, en trois couches.
1) Backend local Node/TypeScript (process principal de l'app desktop ou serveur localhost). Il importe @anthropic-ai/claude-agent-sdk et ouvre, pour chaque session pilotée, une query() en mode streaming input (AsyncIterable de SDKUserMessage, une file par session). Il fournit : envoi de prompt (push dans la file), interrupt() (bouton Stop), setPermissionMode() et setModel() en cours de session, canUseTool branché sur l'UI 3D pour approuver ou refuser, et les hooks in-process pour les événements temps réel. result.modelUsage sert au suivi de coût. Pointer pathToClaudeCodeExecutable vers le claude installé et épingler la version du SDK sur celle du CLI (le SDK suit la version de Claude Code).
2) Hooks HTTP en observation passive, déclarés globalement (~/.claude/settings.json) pour voir aussi les sessions ouvertes dans un terminal ou dans l'app Desktop. Événements à brancher : SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, Notification, Stop, StopFailure, SubagentStart, SubagentStop, PreCompact, PostCompact, SessionEnd. Répondre immédiatement 2xx vide pour l'observation, avec des timeouts courts. Pour l'approbation à distance sur une session CLI, garder PermissionRequest ouvert jusqu'au clic. Dédupliquer quand les deux sources (SDK et hooks) sont actives : même session_id et même tool_use_id. Les hooks de settings s'appliquent aussi aux sessions SDK si settingSources inclut user ou project.
3) Spawn de la CLI en stream-json : à réserver aux cas où la session doit survivre à l'app (claude --bg puis claude agents --json, claude attach, claude logs), ou à un backend non TypeScript. Il faut alors écrire soi-même la plomberie de permission (--permission-prompt-tool ou hook PermissionRequest).
Worktrees : créer et lister avec git worktree (ou claude -w), mapper chaque worktree à son cwd, utiliser .worktreeinclude pour .env, et ne pas utiliser bgIsolation si l'app gère elle-même l'isolation. Historique : listSessions et getSessionMessages du SDK, jamais le parsing du JSONL. Reprise : resume avec l'ID stocké, fork via forkSession. Sur Windows 11, les hooks command dépendent du shell : préférer les hooks HTTP ou les callbacks SDK ; passer les chemins contenant # entre guillemets en PowerShell.

## Points d'attention

- Plusieurs pages ont été lues en partie seulement (troncature). Les schémas complets de Stop, SubagentStop, SessionEnd et WorktreeCreate dans la référence hooks, ainsi que la signature exacte de canUseTool (page user-input non lue), sont à confirmer dans la doc complète avant implémentation.
- Python : le champ session_id du message init n'est pas confirmé dans la doc lue ; le lire dans message.data sur la version installée.
- L'API v2 de session (unstable_v2_createSession, send, stream) a été retirée dans le SDK TS 0.3.142 : tout tutoriel qui l'utilise est obsolète.
- Agent view (claude agents, --bg) est en research preview : l'interface et le JSON peuvent changer. Ne pas lire state.json dans ~/.claude/jobs, qui n'est pas stable.
- Format des transcripts JSONL : interne et non stable entre versions. Utiliser le SDK, stream-json ou les hooks.
- Coûts : total_cost_usd et modelUsage sont des estimations client-side, pas la facturation ; n'en faire aucune base de facturation pour les utilisateurs.
- Versions : nombreux flags et champs exigent des versions récentes (par exemple 2.1.295 pour onFailure block, 2.1.277 pour la restauration des totaux, 2.1.302 pour le mode Manual de -p, 2.1.285 pour --desktop). Épingler la version de Claude Code dans l'app et vérifier au démarrage.
- --bare est présenté comme le mode recommandé pour les appels scriptés et deviendra probablement le défaut de -p ; il désactive hooks, CLAUDE.md et OAuth. Ne pas l'utiliser si l'app repose sur l'abonnement.
- Une session lancée avec -p ou le SDK n'apparaît pas dans le sélecteur /resume ni dans --continue : l'app doit garder ses propres index de session_id.
- Le hook PreToolUse en HTTP peut ralentir Claude si le visualiseur répond lentement (timeout 600 s par défaut) : prévoir un timeout court en mode observation.
- Sous Windows, --desktop est disponible seulement sur macOS et Windows x64 avec abonnement ; l'argument --worktree '#1234' doit être entre guillemets en PowerShell.
- Le tour d'une session SIGTERM n'est pas terminé (code 143) : pour arrêter proprement, utiliser interrupt() ou SIGINT.
- Les conditions d'usage ci-dessus sont une lecture des docs officielles, pas un avis juridique ; pour une distribution à des tiers, demander confirmation à Anthropic (formulaire commercial cité dans la doc legal-and-compliance).
