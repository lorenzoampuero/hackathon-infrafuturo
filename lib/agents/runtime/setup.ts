/**
 * What an admin deploys for Claude Code and OpenAI Codex, and the short guide around it.
 *
 * Claude Code — verified against the official docs (code.claude.com/docs/en/hooks,
 * /settings, /managed-settings, /server-managed-settings; read 2026-10-20):
 *  - hooks of `type: "http"` POST the hook's JSON input (session_id, cwd,
 *    permission_mode, hook_event_name, tool_name, tool_input, tool_response…)
 *    with Content-Type application/json; `headers` interpolate only variables
 *    listed in `allowedEnvVars`; a non-2xx status, connection failure or
 *    timeout is a NON-BLOCKING error (the tool call continues).
 *  - SessionStart supports only `command` (and mcp_tool) hooks: that one event uses curl.
 *  - Managed settings take hooks and `env` in the same JSON as settings.json and sit
 *    above every user/project file. Delivery: claude.ai › Organization settings ›
 *    Claude Code › Managed settings (Team/Enterprise, Owners; fetched at start and
 *    hourly; users approve hooks once in a security dialog), or a
 *    managed-settings.json file / MDM profile per OS (paths below).
 *
 * OpenAI Codex — verified against the openai/codex source (codex-rs/hooks and
 * codex-rs/config at commit 46d252f8, 2026-10-20; developers.openai.com was not
 * reachable from the build environment):
 *  - lifecycle hooks (feature "hooks", stable, on by default) in ~/.codex/hooks.json,
 *    <repo>/.codex/hooks.json or [hooks] in config.toml; only `command` and
 *    `mcp_tool` handlers run (no http), so the hook is a curl command that pipes
 *    the JSON from stdin to Fencia and prints Fencia's answer on stdout;
 *  - PreToolUse input carries session_id, turn_id, cwd, model, permission_mode,
 *    tool_name ("Bash", "apply_patch", "mcp__server__tool"), tool_input, tool_use_id;
 *  - PreToolUse output: permissionDecision "deny" (with a reason) and
 *    additionalContext are honoured; "ask" is rejected as unsupported;
 *  - a non-zero exit, timeout or empty output is "no decision" (fail-open);
 *  - hooks from user/project files run only after the developer trusts them; managed
 *    hooks ([hooks] in requirements.toml: /etc/codex/requirements.toml,
 *    %ProgramData%\OpenAI\Codex\requirements.toml, the macOS com.openai.codex
 *    profile, or the ChatGPT Business/Enterprise cloud-managed requirements) need no
 *    trust step, and `allow_managed_hooks_only = true` there ignores everything else.
 *
 * The token is never written into the configuration Fencia generates: hooks read
 * it from FENCIA_RUNTIME_TOKEN (the Claude Code managed file carries it in `env`
 * only when the admin pastes it there).
 */

export const TOKEN_ENV_VAR = "FENCIA_RUNTIME_TOKEN";
export const INGEST_PATH = "/api/agent-runtime/events";

/** Seconds. PreToolUse waits for Fencia (it can answer ask/deny); the others only observe. */
const TIMEOUT = { PreToolUse: 5, observe: 3 } as const;

export function ingestUrl(origin: string): string {
    // The URL goes into a shell command (SessionStart) and a JSON file: accept only a plain http(s) origin.
    if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(origin)) throw new Error("invalid origin");
    return `${origin}${INGEST_PATH}`;
}

const httpHook = (url: string, timeout: number) => ({
    type: "http" as const,
    url,
    timeout,
    headers: { Authorization: `Bearer $${TOKEN_ENV_VAR}` },
    allowedEnvVars: [TOKEN_ENV_VAR],
});

/** curl fallback for SessionStart (no http type there): body from stdin, token from the environment, silent, always exit 0. */
export const sessionStartCommand = (url: string) =>
    `curl -s -o /dev/null --max-time 3 -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $${TOKEN_ENV_VAR}" --data-binary @- ${url} >/dev/null 2>&1 || true`;

/** The hooks block for .claude/settings.json (project) or ~/.claude/settings.json (user). */
export function hooksConfig(url: string) {
    const observe = [{ hooks: [httpHook(url, TIMEOUT.observe)] }];
    return {
        hooks: {
            PreToolUse: [{ matcher: "*", hooks: [httpHook(url, TIMEOUT.PreToolUse)] }],
            PostToolUse: [{ matcher: "*", hooks: [httpHook(url, TIMEOUT.observe)] }],
            // A tool call that failed, or that auto mode denied: what the agent tried and did not get.
            PostToolUseFailure: [{ matcher: "*", hooks: [httpHook(url, TIMEOUT.observe)] }],
            PermissionDenied: [{ matcher: "*", hooks: [httpHook(url, TIMEOUT.observe)] }],
            Stop: observe,
            SubagentStop: observe,
            SessionStart: [{ hooks: [{ type: "command" as const, command: sessionStartCommand(url), timeout: TIMEOUT.observe }] }],
            // UserPromptSubmit is deliberately absent: its payload is the developer's prompt.
        },
    };
}

export const hooksSnippet = (url: string): string => JSON.stringify(hooksConfig(url), null, 2);

/** Placeholder for the managed file; the UI fills it with a freshly created token when the admin downloads it right after creating one. */
export const TOKEN_PLACEHOLDER = "PASTE_YOUR_FENCIA_RUNTIME_TOKEN_HERE";

/**
 * The ONE file an admin deploys for everyone: paste into claude.ai › Organization settings ›
 * Claude Code › Managed settings, or save as managed-settings.json (paths in MANAGED_PATHS).
 * Hooks + the token in `env`, both documented managed keys.
 */
export function claudeManagedSettings(url: string, token: string = TOKEN_PLACEHOLDER) {
    return { env: { [TOKEN_ENV_VAR]: token }, ...hooksConfig(url) };
}

export const CLAUDE_MANAGED_PATHS = {
    serverManaged: "claude.ai › Organization settings › Claude Code › Managed settings",
    macos: "/Library/Application Support/ClaudeCode/managed-settings.json",
    linux: "/etc/claude-code/managed-settings.json",
    windows: "C:\\Program Files\\ClaudeCode\\managed-settings.json",
    mdm: "macOS profile domain com.anthropic.claudecode · Windows HKLM\\SOFTWARE\\Policies\\ClaudeCode (value Settings)",
} as const;

// ── Codex ────────────────────────────────────────────────────────────────

export const codexIngestUrl = (url: string) => `${url}?harness=codex`;

/** POSIX: JSON from stdin → Fencia; Fencia's answer (or nothing) on stdout; never a non-zero exit. -f keeps error bodies off stdout. */
export const codexCommand = (url: string, timeout: number) =>
    `curl -sf --max-time ${timeout} -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $${TOKEN_ENV_VAR}" --data-binary @- "${codexIngestUrl(url)}" 2>/dev/null || true`;
/** Windows (cmd.exe /C): %VAR% expansion, same behaviour. */
export const codexCommandWindows = (url: string, timeout: number) =>
    `curl -sf --max-time ${timeout} -X POST -H "Content-Type: application/json" -H "Authorization: Bearer %${TOKEN_ENV_VAR}%" --data-binary @- "${codexIngestUrl(url)}" 2>NUL || exit /b 0`;

const codexHook = (url: string, timeout: number, isAsync: boolean) => ({
    type: "command" as const, command: codexCommand(url, timeout), commandWindows: codexCommandWindows(url, timeout), timeout: timeout + 1,
    ...(isAsync ? { async: true } : {}),
});

/** ~/.codex/hooks.json (per developer) or <repo>/.codex/hooks.json. Observation events run async so they never slow the agent. */
export function codexHooksConfig(url: string) {
    return {
        hooks: {
            PreToolUse: [{ matcher: "*", hooks: [codexHook(url, TIMEOUT.PreToolUse, false)] }],
            PostToolUse: [{ matcher: "*", hooks: [codexHook(url, TIMEOUT.observe, true)] }],
            SessionStart: [{ hooks: [codexHook(url, TIMEOUT.observe, true)] }],
            Stop: [{ hooks: [codexHook(url, TIMEOUT.observe, true)] }],
            SubagentStop: [{ hooks: [codexHook(url, TIMEOUT.observe, true)] }],
        },
    };
}

const tomlString = (v: string) => `'${v.replace(/'/g, "")}'`;

/** The managed version: [hooks] in requirements.toml (system file, macOS profile or ChatGPT cloud-managed requirements). */
export function codexRequirementsToml(url: string): string {
    const lines = [
        "# Fencia runtime monitoring for OpenAI Codex (managed hooks: no per-developer trust step).",
        "# The token comes from the FENCIA_RUNTIME_TOKEN environment variable on each machine.",
        "[hooks]",
        "",
    ];
    const events: Array<[string, number, boolean, string | null]> = [
        ["PreToolUse", TIMEOUT.PreToolUse, false, "*"], ["PostToolUse", TIMEOUT.observe, true, "*"], ["SessionStart", TIMEOUT.observe, true, null],
        ["Stop", TIMEOUT.observe, true, null], ["SubagentStop", TIMEOUT.observe, true, null],
    ];
    for (const [event, timeout, isAsync, matcher] of events) {
        lines.push(`[[hooks.${event}]]`);
        if (matcher) lines.push(`matcher = ${tomlString(matcher)}`);
        lines.push("", `[[hooks.${event}.hooks]]`, `type = "command"`, `command = ${tomlString(codexCommand(url, timeout))}`, `commandWindows = ${tomlString(codexCommandWindows(url, timeout))}`, `timeout = ${timeout + 1}`);
        if (isAsync) lines.push("async = true");
        lines.push("");
    }
    return lines.join("\n");
}

export const CODEX_MANAGED_PATHS = {
    cloudManaged: "ChatGPT Business / Enterprise: Codex managed configuration (requirements)",
    linux: "/etc/codex/requirements.toml",
    macos: "/etc/codex/requirements.toml · or the com.openai.codex configuration profile",
    windows: "%ProgramData%\\OpenAI\\Codex\\requirements.toml",
    user: "~/.codex/hooks.json",
} as const;

/** What each harness supports, said plainly in the UI (verified sources above). */
export const HARNESS_CAPABILITIES = {
    claude_code: { block: true, ask: true, advise: true, observe: true, managedDeploy: true, serverManaged: true, tools: "all" as const },
    codex: { block: true, ask: false, advise: true, observe: true, managedDeploy: true, serverManaged: true, tools: "shell_patch_mcp" as const },
};

export interface Bilingual {
    es: string;
    en: string;
}

export const SETUP_STEPS: Array<Bilingual> = [
    {
        es: "Crea un token de ingesta aquí. Se muestra una sola vez; Fencia solo guarda su huella SHA-256.",
        en: "Create an ingestion token here. It is shown once; Fencia only stores its SHA-256 hash.",
    },
    {
        es: `En cada equipo, guarda el token en la variable de entorno ${TOKEN_ENV_VAR} (por ejemplo en tu perfil de shell o en el gestor de secretos del equipo). Nunca lo pegues en settings.json ni en el repositorio.`,
        en: `On each machine, store the token in the ${TOKEN_ENV_VAR} environment variable (for example in your shell profile or the team's secret manager). Never paste it into settings.json or the repository.`,
    },
    {
        es: "Pega el bloque \"hooks\" en .claude/settings.json (proyecto) o en ~/.claude/settings.json (usuario). Si ya tienes un bloque \"hooks\", fusiona las entradas.",
        en: "Paste the \"hooks\" block into .claude/settings.json (project) or ~/.claude/settings.json (user). If you already have a \"hooks\" block, merge the entries.",
    },
    {
        es: "Reinicia Claude Code y usa /hooks para comprobar que los hooks aparecen. Los eventos llegan aquí en segundos.",
        en: "Restart Claude Code and use /hooks to check the hooks are listed. Events show up here within seconds.",
    },
    {
        es: "Empieza en modo observar: Fencia registra lo que la política habría decidido sin bloquear nada. Pasa a aplicar cuando las decisiones te parezcan correctas.",
        en: "Start in observe mode: Fencia records what the policy would have decided without blocking anything. Switch to enforce when the decisions look right.",
    },
];

export const FAIL_OPEN_NOTE: Bilingual = {
    es: "Fail-open: si Fencia no responde, tarda más que el límite del hook, devuelve un error o falta el token, Claude Code continúa y la herramienta se ejecuta. Fencia nunca bloquea al desarrollador por una caída. Las reglas duras se aplican en local con permissions.deny / ask, compiladas desde tu política: siguen funcionando sin conexión.",
    en: "Fail-open: if Fencia is unreachable, slower than the hook timeout, returns an error or the token is missing, Claude Code carries on and the tool runs. Fencia never blocks a developer because of an outage. Hard rules are enforced locally through permissions.deny / ask compiled from your policy: they keep working offline.",
};

export const DATA_NOTE: Bilingual = {
    es: "Claude Code y Codex envían el evento completo del hook a Fencia por HTTPS (puede incluir el comando o el contenido que la herramienta va a usar). Fencia lo reduce en memoria y guarda solo: categoría y nombre de la herramienta, patrón de ruta generalizado, programa (sin argumentos), etiquetas de riesgo genéricas (p. ej. «lectura de secretos», «conexión a destino desconocido»), modo de permisos, decisión y versión de la política. Nunca se guardan prompts, contenido de archivos, comandos completos, destinos, salidas ni secretos. Los eventos se conservan 30 días.",
    en: "Claude Code and Codex send the full hook event to Fencia over HTTPS (it can include the command or content the tool is about to use). Fencia reduces it in memory and stores only: tool category and name, a generalised path pattern, the program (no arguments), generic risk tags (e.g. \"secret read\", \"connection to unknown host\"), the permission mode, the decision and the policy version. Prompts, file contents, full commands, destinations, outputs and secrets are never stored. Events are kept 30 days.",
};

export const ALLOWLIST_NOTE: Bilingual = {
    es: `Si tu organización define allowedHttpHookUrls o httpHookAllowedEnvVars en la configuración gestionada, añade la URL de Fencia y ${TOKEN_ENV_VAR}; si no, los hooks HTTP no se ejecutarán.`,
    en: `If your organisation sets allowedHttpHookUrls or httpHookAllowedEnvVars in managed settings, add the Fencia URL and ${TOKEN_ENV_VAR}; otherwise the HTTP hooks will not run.`,
};

export const ENFORCE_NOTE: Bilingual = {
    es: "En modo aplicar, Fencia responde en PreToolUse: bloquear = denegar, preguntar = pedir confirmación al desarrollador, avisar = añadir contexto para Claude. Permitir no devuelve nada, para no saltarse los permisos propios del desarrollador.",
    en: "In enforce mode Fencia answers on PreToolUse: block = deny, ask = prompt the developer, advise = add context for Claude. Allow returns nothing, so it never bypasses the developer's own permissions.",
};

export interface RuntimeSetup {
    ingestUrl: string;
    tokenEnvVar: string;
    snippet: string;
    steps: { es: string[]; en: string[] };
    notes: { failOpen: Bilingual; data: Bilingual; allowlist: Bilingual; enforce: Bilingual };
    claude: { managedSettings: string; tokenPlaceholder: string; paths: typeof CLAUDE_MANAGED_PATHS; steps: { es: string[]; en: string[] } };
    codex: { ingestUrl: string; hooksJson: string; requirementsToml: string; paths: typeof CODEX_MANAGED_PATHS; steps: { es: string[]; en: string[] }; notes: { trust: Bilingual; noAsk: Bilingual; coverage: Bilingual } };
    capabilities: typeof HARNESS_CAPABILITIES;
}

export const CLAUDE_MANAGED_STEPS: Bilingual[] = [
    { es: "Crea un token de ingesta aquí (se muestra una sola vez).", en: "Create an ingestion token here (shown once)." },
    { es: "Descarga el archivo de configuración gestionada con el token ya incluido (o pega el token donde indica).", en: "Download the managed settings file with the token already filled in (or paste the token where it says)." },
    { es: "Claude for Teams/Enterprise: pégalo una vez en claude.ai › Configuración de la organización › Claude Code › Managed settings (rol Owner). Llega a todos al iniciar Claude Code o en menos de una hora; cada persona aprueba los hooks una vez.", en: "Claude for Teams/Enterprise: paste it once in claude.ai › Organization settings › Claude Code › Managed settings (Owner role). It reaches everyone at the next start or within an hour; each person approves the hooks once." },
    { es: "Con MDM (Jamf, Intune, GPO): despliega el mismo JSON como managed-settings.json en la ruta del sistema de cada equipo.", en: "With MDM (Jamf, Intune, GPO): deploy the same JSON as managed-settings.json at each machine's system path." },
    { es: "Comprueba con /status (fuente de configuración) y /hooks en un equipo. Sin acceso de administrador, usa el bloque por repositorio de abajo.", en: "Check with /status (settings source) and /hooks on one machine. Without admin access, use the per-repository block below." },
];

export const CODEX_STEPS: Bilingual[] = [
    { es: `Usa el mismo token: en cada equipo, define la variable de entorno ${TOKEN_ENV_VAR} (Codex pasa el entorno de la sesión a los hooks).`, en: `Use the same token: on each machine set the ${TOKEN_ENV_VAR} environment variable (Codex passes the session environment to hooks).` },
    { es: "Para toda la organización: añade el bloque [hooks] a requirements.toml (archivo del sistema, perfil de macOS o configuración gestionada de ChatGPT Business/Enterprise). Los hooks gestionados no requieren aprobación de cada persona.", en: "For the whole organisation: add the [hooks] block to requirements.toml (system file, macOS profile or ChatGPT Business/Enterprise managed configuration). Managed hooks need no per-person approval." },
    { es: "Alternativa por persona: guarda hooks.json en ~/.codex/hooks.json. Codex pedirá revisar y confiar en el hook antes de ejecutarlo.", en: "Per-person alternative: save hooks.json as ~/.codex/hooks.json. Codex asks the developer to review and trust the hook before running it." },
    { es: "Requiere curl en el equipo (incluido en macOS, Linux y Windows 10+). Reinicia Codex y comprueba que llegan eventos aquí.", en: "Requires curl on the machine (included in macOS, Linux and Windows 10+). Restart Codex and check events arrive here." },
];

export const CODEX_NOTES = {
    trust: { es: "Codex solo ejecuta hooks de usuario o de proyecto después de que la persona los revisa y confía en ellos; los gestionados (requirements.toml) se ejecutan sin ese paso.", en: "Codex runs user or project hooks only after the person reviews and trusts them; managed ones (requirements.toml) run without that step." },
    noAsk: { es: "Codex no admite «preguntar» desde un hook: Fencia solo puede bloquear o avisar. Una regla «preguntar» queda registrada pero Codex sigue con su propia política de aprobación (approval_policy).", en: "Codex does not support \"ask\" from a hook: Fencia can only block or advise. An \"ask\" rule is recorded but Codex follows its own approval policy (approval_policy)." },
    coverage: { es: "En Codex, los hooks cubren la terminal (Bash), los parches (apply_patch) y las herramientas MCP. Otras herramientas internas pueden no pasar por PreToolUse.", en: "In Codex, hooks cover the shell (Bash), patches (apply_patch) and MCP tools. Other built-in tools may not go through PreToolUse." },
} satisfies Record<string, Bilingual>;

export function buildSetup(origin: string): RuntimeSetup {
    const url = ingestUrl(origin);
    return {
        ingestUrl: url,
        tokenEnvVar: TOKEN_ENV_VAR,
        snippet: hooksSnippet(url),
        steps: { es: SETUP_STEPS.map((s) => s.es), en: SETUP_STEPS.map((s) => s.en) },
        notes: { failOpen: FAIL_OPEN_NOTE, data: DATA_NOTE, allowlist: ALLOWLIST_NOTE, enforce: ENFORCE_NOTE },
        claude: {
            managedSettings: JSON.stringify(claudeManagedSettings(url), null, 2), tokenPlaceholder: TOKEN_PLACEHOLDER, paths: CLAUDE_MANAGED_PATHS,
            steps: { es: CLAUDE_MANAGED_STEPS.map((x) => x.es), en: CLAUDE_MANAGED_STEPS.map((x) => x.en) },
        },
        codex: {
            ingestUrl: codexIngestUrl(url), hooksJson: JSON.stringify(codexHooksConfig(url), null, 2), requirementsToml: codexRequirementsToml(url), paths: CODEX_MANAGED_PATHS,
            steps: { es: CODEX_STEPS.map((x) => x.es), en: CODEX_STEPS.map((x) => x.en) }, notes: CODEX_NOTES,
        },
        capabilities: HARNESS_CAPABILITIES,
    };
}
