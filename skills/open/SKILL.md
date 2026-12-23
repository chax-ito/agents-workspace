---
description: Ouvre Agents' Workspace dans le navigateur (la ville 3D qui pilote des équipes d'agents Claude Code sur tes dépôts git), en le démarrant s'il ne tourne pas encore.
disable-model-invocation: true
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" *)
  - PowerShell(node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" *)
effort: low
---

!`node "${CLAUDE_PLUGIN_ROOT}/app/web/lancer.js" --data "${CLAUDE_PLUGIN_DATA}/data"`

Ci-dessus, le compte rendu du lanceur d'Agents' Workspace. Redis-le à l'utilisateur en deux ou trois phrases, dans sa langue, sans rien inventer ni lancer d'autre commande. S'il signale un problème (un prérequis manquant, une installation ou un démarrage raté), dis exactement ce qu'il faut faire, comme le lanceur l'indique.
