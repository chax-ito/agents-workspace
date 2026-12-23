---
description: Arrête Agents' Workspace (son serveur, les sessions de ses membres et ce qu'il a lancé). Ses membres reprendront leur conversation au prochain lancement.
disable-model-invocation: true
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" *)
  - PowerShell(node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" *)
effort: low
---

!`node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" --close --data "${CLAUDE_PLUGIN_DATA}/data"`

Ci-dessus, le compte rendu du lanceur d'Agents' Workspace. Redis-le à l'utilisateur en une ou deux phrases, dans sa langue, sans rien inventer ni lancer d'autre commande.
