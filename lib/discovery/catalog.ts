/**
 * Fencia V3 Discovery — product identity catalogue.
 *
 * One entry per PRODUCT, not per vendor and not per regex: the OpenAI API (a
 * dependency in code) is not ChatGPT (a consumer app people sign in to), and
 * neither is Azure OpenAI; Claude Code (a coding agent) is not the Anthropic
 * API. Each entry lists the deterministic detectors that point to it.
 *
 * Signal quality principle, enforced by the confidence rules
 * (lib/discovery/confidence.ts) rather than by this list:
 *   mention ≠ use · dependency ≠ production deployment ·
 *   OAuth consent ≠ approved use · configuration ≠ execution.
 *
 * `legacyName` links an entry to the name the existing Shadow AI catalogue
 * (lib/core/shadow-ai-patterns.ts) already uses, so a product confirmed here
 * can be matched to an inventory row created by the older sweeps. Only set it
 * when the two really are the same product.
 *
 * Client-safe: pure data.
 */

export type ProductType =
    | "consumer_app"
    | "api"
    | "sdk"
    | "agent_framework"
    | "coding_agent"
    | "platform"
    | "mcp"
    | "vector_db"
    | "speech_api";

export type Ecosystem = "npm" | "pypi" | "go" | "cargo" | "gem" | "maven" | "nuget" | "composer";

export interface ProductEntry {
    key: string;
    name: string;
    vendor: string;
    productType: ProductType;
    legacyName?: string;
    /** A starting point a person confirms, never a classification. */
    suggestedRisk: "limited" | "minimal" | "undetermined";
    packages?: Partial<Record<Ecosystem, readonly string[]>>;
    envVars?: readonly string[];
    workflowActions?: readonly string[];
    /** Detected from agent configuration files (lib/agents/configs.ts decides which). */
    agent?: boolean;
}

export const PRODUCTS: readonly ProductEntry[] = [
    // ── Model APIs ───────────────────────────────────────────────────────────
    { key: "openai.api", name: "OpenAI API", vendor: "OpenAI", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["openai", "@ai-sdk/openai", "@langchain/openai"], pypi: ["openai", "langchain-openai"], go: ["github.com/openai/openai-go", "github.com/sashabaranov/go-openai"], cargo: ["async-openai"], gem: ["ruby-openai"], maven: ["com.openai:openai-java", "com.theokanning.openai-gpt3-java:service"], nuget: ["openai"], composer: ["openai-php/client"] },
        envVars: ["OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_ORG_ID", "OPENAI_ORGANIZATION"] },
    { key: "openai.agents_sdk", name: "OpenAI Agents SDK", vendor: "OpenAI", productType: "agent_framework", suggestedRisk: "limited",
        packages: { npm: ["@openai/agents", "@openai/agents-core"], pypi: ["openai-agents"] } },
    { key: "anthropic.api", name: "Anthropic API", vendor: "Anthropic", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@anthropic-ai/sdk", "@ai-sdk/anthropic", "@langchain/anthropic", "@anthropic-ai/bedrock-sdk", "@anthropic-ai/vertex-sdk"], pypi: ["anthropic", "langchain-anthropic"], go: ["github.com/anthropics/anthropic-sdk-go"], gem: ["anthropic"], maven: ["com.anthropic:anthropic-java"] },
        envVars: ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"] },
    { key: "anthropic.agent_sdk", name: "Claude Agent SDK", vendor: "Anthropic", productType: "agent_framework", suggestedRisk: "limited",
        packages: { npm: ["@anthropic-ai/claude-agent-sdk", "@anthropic-ai/claude-code"], pypi: ["claude-agent-sdk", "claude-code-sdk"] } },
    { key: "google.gemini_api", name: "Gemini API", vendor: "Google", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@google/generative-ai", "@google/genai", "@ai-sdk/google", "@langchain/google-genai"], pypi: ["google-generativeai", "google-genai", "langchain-google-genai"], go: ["github.com/google/generative-ai-go", "google.golang.org/genai"] },
        envVars: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"] },
    { key: "google.vertex_ai", name: "Vertex AI", vendor: "Google", productType: "platform", legacyName: "Vertex AI", suggestedRisk: "limited",
        packages: { npm: ["@google-cloud/vertexai", "@ai-sdk/google-vertex", "@langchain/google-vertexai"], pypi: ["google-cloud-aiplatform", "vertexai", "langchain-google-vertexai"], maven: ["com.google.cloud:google-cloud-vertexai"] } },
    { key: "azure.openai", name: "Azure OpenAI", vendor: "Microsoft", productType: "platform", legacyName: "Azure OpenAI", suggestedRisk: "limited",
        packages: { npm: ["@azure/openai", "@ai-sdk/azure", "@azure-rest/ai-inference"], pypi: ["azure-ai-inference"], nuget: ["azure.ai.openai", "azure.ai.inference"], maven: ["com.azure:azure-ai-openai"] },
        envVars: ["AZURE_OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_DEPLOYMENT", "AZURE_OPENAI_API_VERSION"] },
    { key: "azure.ai_foundry", name: "Azure AI Foundry", vendor: "Microsoft", productType: "platform", suggestedRisk: "limited",
        packages: { npm: ["@azure/ai-projects", "@azure/ai-agents"], pypi: ["azure-ai-projects", "azure-ai-agents"], nuget: ["azure.ai.projects", "azure.ai.agents.persistent"] },
        envVars: ["AZURE_AI_PROJECT_ENDPOINT", "PROJECT_ENDPOINT"] },
    { key: "aws.bedrock", name: "Amazon Bedrock", vendor: "Amazon", productType: "platform", legacyName: "Amazon Bedrock", suggestedRisk: "limited",
        packages: { npm: ["@aws-sdk/client-bedrock-runtime", "@aws-sdk/client-bedrock", "@aws-sdk/client-bedrock-agent-runtime", "@aws-sdk/client-bedrock-agent", "@ai-sdk/amazon-bedrock", "@langchain/aws"], pypi: ["langchain-aws", "amazon-bedrock-agentcore"], maven: ["software.amazon.awssdk:bedrockruntime", "software.amazon.awssdk:bedrock"], nuget: ["awssdk.bedrockruntime"] } },
    { key: "aws.sagemaker", name: "Amazon SageMaker", vendor: "Amazon", productType: "platform", suggestedRisk: "undetermined",
        packages: { npm: ["@aws-sdk/client-sagemaker-runtime"], pypi: ["sagemaker"] } },
    { key: "mistral.api", name: "Mistral API", vendor: "Mistral AI", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@mistralai/mistralai", "@ai-sdk/mistral"], pypi: ["mistralai"] }, envVars: ["MISTRAL_API_KEY"] },
    { key: "cohere.api", name: "Cohere API", vendor: "Cohere", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["cohere-ai", "@ai-sdk/cohere"], pypi: ["cohere"] }, envVars: ["COHERE_API_KEY", "CO_API_KEY"] },
    { key: "groq.api", name: "Groq API", vendor: "Groq", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["groq-sdk", "@ai-sdk/groq"], pypi: ["groq"] }, envVars: ["GROQ_API_KEY"] },
    { key: "deepseek.api", name: "DeepSeek API", vendor: "DeepSeek", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@ai-sdk/deepseek"] }, envVars: ["DEEPSEEK_API_KEY"] },
    { key: "xai.api", name: "xAI API (Grok)", vendor: "xAI", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@ai-sdk/xai"], pypi: ["xai-sdk"] }, envVars: ["XAI_API_KEY"] },
    { key: "perplexity.api", name: "Perplexity API", vendor: "Perplexity AI", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["@ai-sdk/perplexity"] }, envVars: ["PERPLEXITY_API_KEY", "PPLX_API_KEY"] },
    { key: "together.api", name: "Together AI API", vendor: "Together AI", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["together-ai", "@ai-sdk/togetherai"], pypi: ["together"] }, envVars: ["TOGETHER_API_KEY"] },
    { key: "replicate.api", name: "Replicate API", vendor: "Replicate", productType: "api", suggestedRisk: "limited",
        packages: { npm: ["replicate"], pypi: ["replicate"] }, envVars: ["REPLICATE_API_TOKEN"] },
    { key: "huggingface.hub", name: "Hugging Face models", vendor: "Hugging Face", productType: "platform", legacyName: "Hugging Face", suggestedRisk: "undetermined",
        packages: { npm: ["@huggingface/inference", "@huggingface/transformers", "@xenova/transformers"], pypi: ["transformers", "huggingface-hub", "sentence-transformers", "diffusers"] },
        envVars: ["HF_TOKEN", "HUGGINGFACEHUB_API_TOKEN", "HUGGING_FACE_HUB_TOKEN"] },
    { key: "ollama.local", name: "Ollama (local models)", vendor: "Ollama", productType: "platform", suggestedRisk: "undetermined",
        packages: { npm: ["ollama", "ollama-ai-provider"], pypi: ["ollama", "langchain-ollama"] }, envVars: ["OLLAMA_HOST"] },
    { key: "litellm.gateway", name: "LiteLLM (model gateway)", vendor: "BerriAI", productType: "platform", suggestedRisk: "undetermined",
        packages: { pypi: ["litellm"] }, envVars: ["LITELLM_MASTER_KEY"] },
    // ── SDKs and agent frameworks ────────────────────────────────────────────
    { key: "vercel.ai_sdk", name: "Vercel AI SDK", vendor: "Vercel", productType: "sdk", suggestedRisk: "undetermined",
        packages: { npm: ["ai", "@ai-sdk/react", "@ai-sdk/provider"] } },
    { key: "langchain.framework", name: "LangChain", vendor: "LangChain", productType: "agent_framework", legacyName: "LangChain", suggestedRisk: "undetermined",
        packages: { npm: ["langchain", "@langchain/core", "@langchain/community", "@langchain/langgraph"], pypi: ["langchain", "langchain-core", "langchain-community", "langgraph"] },
        envVars: ["LANGCHAIN_API_KEY", "LANGSMITH_API_KEY"] },
    { key: "llamaindex.framework", name: "LlamaIndex", vendor: "LlamaIndex", productType: "agent_framework", legacyName: "LlamaIndex", suggestedRisk: "undetermined",
        packages: { npm: ["llamaindex"], pypi: ["llama-index", "llama-index-core"] } },
    { key: "crewai.framework", name: "CrewAI", vendor: "CrewAI", productType: "agent_framework", suggestedRisk: "undetermined",
        packages: { pypi: ["crewai", "crewai-tools"] } },
    { key: "autogen.framework", name: "AutoGen / AG2", vendor: "Microsoft / AG2", productType: "agent_framework", suggestedRisk: "undetermined",
        packages: { pypi: ["pyautogen", "autogen-agentchat", "autogen-core", "ag2"] } },
    { key: "semantic_kernel.framework", name: "Semantic Kernel", vendor: "Microsoft", productType: "agent_framework", suggestedRisk: "undetermined",
        packages: { pypi: ["semantic-kernel"], nuget: ["microsoft.semantickernel"] } },
    { key: "haystack.framework", name: "Haystack", vendor: "deepset", productType: "agent_framework", suggestedRisk: "undetermined",
        packages: { pypi: ["haystack-ai", "farm-haystack"] } },
    { key: "dspy.framework", name: "DSPy", vendor: "Stanford NLP", productType: "agent_framework", suggestedRisk: "undetermined",
        packages: { pypi: ["dspy", "dspy-ai"] } },
    { key: "mcp.sdk", name: "Model Context Protocol SDK", vendor: "MCP", productType: "mcp", suggestedRisk: "undetermined",
        packages: { npm: ["@modelcontextprotocol/sdk"], pypi: ["mcp", "fastmcp"] } },
    // ── Speech and vector stores (data around AI) ────────────────────────────
    { key: "elevenlabs.api", name: "ElevenLabs API", vendor: "ElevenLabs", productType: "speech_api", legacyName: "ElevenLabs", suggestedRisk: "limited",
        packages: { npm: ["elevenlabs", "@elevenlabs/elevenlabs-js"], pypi: ["elevenlabs"] }, envVars: ["ELEVENLABS_API_KEY"] },
    { key: "deepgram.api", name: "Deepgram API", vendor: "Deepgram", productType: "speech_api", legacyName: "Deepgram", suggestedRisk: "limited",
        packages: { npm: ["@deepgram/sdk"], pypi: ["deepgram-sdk"] }, envVars: ["DEEPGRAM_API_KEY"] },
    { key: "assemblyai.api", name: "AssemblyAI API", vendor: "AssemblyAI", productType: "speech_api", legacyName: "AssemblyAI", suggestedRisk: "limited",
        packages: { npm: ["assemblyai"], pypi: ["assemblyai"] }, envVars: ["ASSEMBLYAI_API_KEY"] },
    { key: "pinecone.vector_db", name: "Pinecone", vendor: "Pinecone", productType: "vector_db", suggestedRisk: "undetermined",
        packages: { npm: ["@pinecone-database/pinecone"], pypi: ["pinecone", "pinecone-client"] }, envVars: ["PINECONE_API_KEY"] },
    { key: "qdrant.vector_db", name: "Qdrant", vendor: "Qdrant", productType: "vector_db", suggestedRisk: "undetermined",
        packages: { npm: ["@qdrant/js-client-rest"], pypi: ["qdrant-client"] } },
    { key: "weaviate.vector_db", name: "Weaviate", vendor: "Weaviate", productType: "vector_db", suggestedRisk: "undetermined",
        packages: { npm: ["weaviate-client", "weaviate-ts-client"], pypi: ["weaviate-client"] } },
    { key: "chroma.vector_db", name: "Chroma", vendor: "Chroma", productType: "vector_db", suggestedRisk: "undetermined",
        packages: { npm: ["chromadb"], pypi: ["chromadb"] } },
    // ── Coding agents (detected from their configuration, see lib/agents) ────
    { key: "anthropic.claude_code", name: "Claude Code", vendor: "Anthropic", productType: "coding_agent", suggestedRisk: "undetermined", agent: true,
        workflowActions: ["anthropics/claude-code-action", "anthropics/claude-code-base-action"] },
    // Claude Cowork: seen through the Anthropic Compliance API session list (lib/integrations/anthropic), not in repositories.
    { key: "anthropic.cowork", name: "Claude Cowork", vendor: "Anthropic", productType: "platform", suggestedRisk: "undetermined" },
    { key: "openai.codex", name: "OpenAI Codex", vendor: "OpenAI", productType: "coding_agent", suggestedRisk: "undetermined", agent: true,
        packages: { npm: ["@openai/codex"] }, workflowActions: ["openai/codex-action"] },
    { key: "cursor.agent", name: "Cursor", vendor: "Anysphere", productType: "coding_agent", legacyName: "Cursor", suggestedRisk: "undetermined", agent: true },
    { key: "github.copilot", name: "GitHub Copilot", vendor: "GitHub", productType: "coding_agent", legacyName: "GitHub Copilot", suggestedRisk: "undetermined", agent: true },
    { key: "google.gemini_cli", name: "Gemini CLI", vendor: "Google", productType: "coding_agent", suggestedRisk: "undetermined", agent: true,
        packages: { npm: ["@google/gemini-cli"] }, workflowActions: ["google-github-actions/run-gemini-cli"] },
    { key: "windsurf.agent", name: "Windsurf", vendor: "Windsurf", productType: "coding_agent", legacyName: "Windsurf", suggestedRisk: "undetermined", agent: true },
    { key: "cline.agent", name: "Cline", vendor: "Cline", productType: "coding_agent", suggestedRisk: "undetermined", agent: true },
    { key: "aider.agent", name: "Aider", vendor: "Aider", productType: "coding_agent", legacyName: "Aider", suggestedRisk: "undetermined", agent: true,
        packages: { pypi: ["aider-chat"] } },
    // Consumer / SaaS AI apps people sign in to: seen through authorised OAuth apps (a different kind of evidence than code).
    // The starting risk is undetermined on purpose: a person classifies.
    { key: "openai.chatgpt", name: "ChatGPT", vendor: "OpenAI", productType: "consumer_app", legacyName: "ChatGPT", suggestedRisk: "undetermined" },
    { key: "anthropic.claude_app", name: "Claude (app)", vendor: "Anthropic", productType: "consumer_app", legacyName: "Claude", suggestedRisk: "undetermined" },
    { key: "google.gemini_app", name: "Gemini (app)", vendor: "Google", productType: "consumer_app", legacyName: "Gemini", suggestedRisk: "undetermined" },
    { key: "perplexity.app", name: "Perplexity", vendor: "Perplexity AI", productType: "consumer_app", legacyName: "Perplexity", suggestedRisk: "undetermined" },
    { key: "microsoft.copilot_app", name: "Microsoft Copilot", vendor: "Microsoft", productType: "consumer_app", legacyName: "Microsoft Copilot", suggestedRisk: "undetermined" },
    { key: "microsoft.copilot_365", name: "Microsoft 365 Copilot", vendor: "Microsoft", productType: "consumer_app", legacyName: "Microsoft 365 Copilot", suggestedRisk: "undetermined" },
    { key: "notion.ai", name: "Notion AI", vendor: "Notion", productType: "consumer_app", legacyName: "Notion AI", suggestedRisk: "undetermined" },
    { key: "grammarly.app", name: "Grammarly", vendor: "Grammarly", productType: "consumer_app", legacyName: "Grammarly", suggestedRisk: "undetermined" },
    { key: "otter.app", name: "Otter", vendor: "Otter.ai", productType: "consumer_app", legacyName: "Otter", suggestedRisk: "undetermined" },
    { key: "fireflies.app", name: "Fireflies", vendor: "Fireflies.ai", productType: "consumer_app", legacyName: "Fireflies", suggestedRisk: "undetermined" },
    { key: "readai.app", name: "Read.ai", vendor: "Read.ai", productType: "consumer_app", legacyName: "Read.ai", suggestedRisk: "undetermined" },
    { key: "granola.app", name: "Granola", vendor: "Granola", productType: "consumer_app", legacyName: "Granola", suggestedRisk: "undetermined" },
    { key: "fathom.app", name: "Fathom", vendor: "Fathom", productType: "consumer_app", legacyName: "Fathom", suggestedRisk: "undetermined" },
    { key: "tldv.app", name: "tl;dv", vendor: "tl;dv", productType: "consumer_app", legacyName: "tl;dv", suggestedRisk: "undetermined" },
    { key: "tactiq.app", name: "Tactiq", vendor: "Tactiq", productType: "consumer_app", legacyName: "Tactiq", suggestedRisk: "undetermined" },
    { key: "gong.app", name: "Gong", vendor: "Gong", productType: "consumer_app", legacyName: "Gong", suggestedRisk: "undetermined" },
    { key: "jasper.app", name: "Jasper", vendor: "Jasper", productType: "consumer_app", legacyName: "Jasper", suggestedRisk: "undetermined" },
    { key: "copyai.app", name: "Copy.ai", vendor: "Copy.ai", productType: "consumer_app", legacyName: "Copy.ai", suggestedRisk: "undetermined" },
    { key: "gamma.app", name: "Gamma", vendor: "Gamma", productType: "consumer_app", legacyName: "Gamma", suggestedRisk: "undetermined" },
    { key: "deepl.app", name: "DeepL", vendor: "DeepL", productType: "consumer_app", legacyName: "DeepL", suggestedRisk: "undetermined" },
    { key: "zoom.ai_companion", name: "Zoom AI Companion", vendor: "Zoom", productType: "consumer_app", legacyName: "Zoom AI Companion", suggestedRisk: "undetermined" },
    { key: "glean.app", name: "Glean", vendor: "Glean", productType: "consumer_app", legacyName: "Glean", suggestedRisk: "undetermined" },
    { key: "mem.app", name: "Mem", vendor: "Mem", productType: "consumer_app", legacyName: "Mem", suggestedRisk: "undetermined" },
    { key: "descript.app", name: "Descript", vendor: "Descript", productType: "consumer_app", legacyName: "Descript", suggestedRisk: "undetermined" },
    { key: "superhuman.ai", name: "Superhuman AI", vendor: "Superhuman", productType: "consumer_app", legacyName: "Superhuman AI", suggestedRisk: "undetermined" },
    { key: "writesonic.app", name: "Writesonic", vendor: "Writesonic", productType: "consumer_app", legacyName: "Writesonic", suggestedRisk: "undetermined" },
    { key: "canva.magic_studio", name: "Canva Magic Studio", vendor: "Canva", productType: "consumer_app", legacyName: "Canva Magic Studio", suggestedRisk: "undetermined" },
    { key: "midjourney.app", name: "Midjourney", vendor: "Midjourney Inc.", productType: "consumer_app", legacyName: "Midjourney", suggestedRisk: "undetermined" },
    { key: "poe.app", name: "Poe", vendor: "Quora", productType: "consumer_app", legacyName: "Poe", suggestedRisk: "undetermined" },
    { key: "characterai.app", name: "Character.AI", vendor: "Character Technologies", productType: "consumer_app", legacyName: "Character.AI", suggestedRisk: "undetermined" },
    { key: "xai.grok_app", name: "Grok", vendor: "xAI", productType: "consumer_app", legacyName: "Grok", suggestedRisk: "undetermined" },
    { key: "deepseek.app", name: "DeepSeek (app)", vendor: "DeepSeek", productType: "consumer_app", legacyName: "DeepSeek", suggestedRisk: "undetermined" },
    { key: "mistral.le_chat", name: "Mistral (Le Chat)", vendor: "Mistral AI", productType: "consumer_app", legacyName: "Mistral", suggestedRisk: "undetermined" },
    { key: "coding_agent.unidentified", name: "Coding agent (unidentified)", vendor: "—", productType: "coding_agent", suggestedRisk: "undetermined", agent: true },
] as const;

/** The catalogue product the older Shadow AI catalogue's tool name stands for (ChatGPT, Claude…). */
export function productForLegacyName(name: string): string | null {
    const n = name.trim().toLowerCase();
    return PRODUCTS.find((p) => p.legacyName?.toLowerCase() === n || p.name.toLowerCase() === n)?.key ?? null;
}

export function productByKey(key: string): ProductEntry | undefined {
    return PRODUCTS.find((p) => p.key === key);
}

/** Normalize a package name per ecosystem (PEP 503 for PyPI; lowercase elsewhere). */
export function normalizePackage(ecosystem: Ecosystem, name: string): string {
    const n = name.trim().toLowerCase();
    if (ecosystem === "pypi") return n.replace(/[-_.]+/g, "-");
    return n;
}

type PackageIndex = Map<string, string>; // `${ecosystem}:${normalized}` → product key
let packageIndex: PackageIndex | null = null;
let envIndex: Map<string, string> | null = null;
let actionIndex: Map<string, string> | null = null;

function buildIndexes() {
    packageIndex = new Map();
    envIndex = new Map();
    actionIndex = new Map();
    for (const p of PRODUCTS) {
        for (const [eco, names] of Object.entries(p.packages ?? {}) as Array<[Ecosystem, readonly string[]]>) {
            for (const name of names) packageIndex.set(`${eco}:${normalizePackage(eco, name)}`, p.key);
        }
        for (const v of p.envVars ?? []) envIndex.set(v.toUpperCase(), p.key);
        for (const a of p.workflowActions ?? []) actionIndex.set(a.toLowerCase(), p.key);
    }
}

export function productForPackage(ecosystem: Ecosystem, name: string): string | null {
    if (!packageIndex) buildIndexes();
    return packageIndex!.get(`${ecosystem}:${normalizePackage(ecosystem, name)}`) ?? null;
}

/**
 * Variable-name prefixes that belong to one provider ("OPENAI_MODEL",
 * "ANTHROPIC_DEFAULT_MODEL"). Longest first: AZURE_OPENAI_ must win over OPENAI_.
 */
const ENV_PREFIXES: ReadonlyArray<readonly [string, string]> = [
    ["AZURE_OPENAI_", "azure.openai"],
    ["CLAUDE_CODE_", "anthropic.claude_code"],
    ["GOOGLE_GENERATIVE_AI_", "google.gemini_api"],
    ["HUGGINGFACEHUB_", "huggingface.hub"],
    ["HUGGING_FACE_", "huggingface.hub"],
    ["ELEVENLABS_", "elevenlabs.api"],
    ["ASSEMBLYAI_", "assemblyai.api"],
    ["PERPLEXITY_", "perplexity.api"],
    ["ANTHROPIC_", "anthropic.api"],
    ["LANGCHAIN_", "langchain.framework"],
    ["LANGSMITH_", "langchain.framework"],
    ["REPLICATE_", "replicate.api"],
    ["DEEPGRAM_", "deepgram.api"],
    ["DEEPSEEK_", "deepseek.api"],
    ["PINECONE_", "pinecone.vector_db"],
    ["TOGETHER_", "together.api"],
    ["MISTRAL_", "mistral.api"],
    ["LITELLM_", "litellm.gateway"],
    ["BEDROCK_", "aws.bedrock"],
    ["OPENAI_", "openai.api"],
    ["COHERE_", "cohere.api"],
    ["GEMINI_", "google.gemini_api"],
    ["OLLAMA_", "ollama.local"],
    ["GROQ_", "groq.api"],
    ["XAI_", "xai.api"],
];

export function productForEnvVar(name: string): string | null {
    if (!envIndex) buildIndexes();
    const upper = name.trim().toUpperCase();
    const exact = envIndex!.get(upper);
    if (exact) return exact;
    for (const [prefix, key] of ENV_PREFIXES) if (upper.startsWith(prefix)) return key;
    return null;
}

/** "anthropics/claude-code-action@v1" → product key. */
export function productForAction(uses: string): string | null {
    if (!actionIndex) buildIndexes();
    const ref = uses.trim().toLowerCase().split("@")[0].split("/").slice(0, 2).join("/");
    return actionIndex!.get(ref) ?? null;
}
