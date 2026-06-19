import { Pinecone } from "@pinecone-database/pinecone";

export interface MatchedComponent {
  componentId: number;
  score: number;
  name?: string;
  type?: string;
}

export interface ComponentSearchResult {
  componentIds: number[];
  matches: MatchedComponent[];
}

interface ComponentVectorMetadata {
  component_id?: number | string;
  componentId?: number | string;
  name?: string;
  type?: string;
}

const DEFAULT_TOP_K = 8;
const DEFAULT_EMBEDDING_MODEL = "multilingual-e5-large";
const DEFAULT_TEXT_FIELD = "text";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parseComponentId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const direct = Number.parseInt(value, 10);
    if (!Number.isNaN(direct) && direct > 0) {
      return direct;
    }

    const fromVectorId = value.match(/(\d+)/)?.[1];
    if (fromVectorId) {
      const parsed = Number.parseInt(fromVectorId, 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }

  return null;
}

function extractComponentId(
  metadata: ComponentVectorMetadata | undefined,
  vectorId: string
): number | null {
  return (
    parseComponentId(metadata?.component_id) ??
    parseComponentId(metadata?.componentId) ??
    parseComponentId(vectorId)
  );
}

function getPineconeClient(): Pinecone {
  return new Pinecone({ apiKey: requireEnv("PINECONE_API_KEY") });
}

function getTopK(): number {
  const configured = Number.parseInt(process.env.PINECONE_TOP_K ?? "", 10);
  return Number.isNaN(configured) || configured <= 0 ? DEFAULT_TOP_K : configured;
}

function getEmbeddingModel(): string {
  return process.env.PINECONE_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;
}

function getTextField(): string {
  return process.env.PINECONE_TEXT_FIELD?.trim() || DEFAULT_TEXT_FIELD;
}

function toMatchedComponents(
  hits: Array<{
    componentId: number | null;
    score: number;
    name?: string;
    type?: string;
  }>
): MatchedComponent[] {
  return hits.flatMap((hit) => {
    if (!hit.componentId) {
      return [];
    }

    return [
      {
        componentId: hit.componentId,
        score: hit.score,
        ...(hit.name ? { name: hit.name } : {}),
        ...(hit.type ? { type: hit.type } : {}),
      },
    ];
  });
}

function getDenseEmbeddingValues(
  embedding: { vectorType?: string; values?: number[] } | undefined
): number[] {
  if (!embedding || embedding.vectorType !== "dense" || !embedding.values?.length) {
    throw new Error("Pinecone embedding generation returned an empty dense vector.");
  }

  return embedding.values;
}

async function searchWithIntegratedInference(
  userInput: string,
  namespace?: string | null
): Promise<MatchedComponent[]> {
  const pc = getPineconeClient();
  const indexName = requireEnv("PINECONE_INDEX_NAME");
  const index = namespace ? pc.index(indexName).namespace(namespace) : pc.index(indexName);
  const textField = getTextField();

  const response = await index.searchRecords({
    query: {
      topK: getTopK(),
      inputs: { [textField]: userInput },
    },
    fields: ["component_id", "componentId", "name", "type", textField],
    namespace: namespace ?? undefined,
  });

  const hits = response.result?.hits ?? [];

  return toMatchedComponents(
    hits.map((hit) => {
      const fields = (hit.fields ?? {}) as ComponentVectorMetadata;

      return {
        componentId: extractComponentId(fields, hit._id ?? ""),
        score: hit._score ?? 0,
        name: typeof fields.name === "string" ? fields.name : undefined,
        type: typeof fields.type === "string" ? fields.type : undefined,
      };
    })
  );
}

async function searchWithEmbedding(
  userInput: string,
  namespace?: string | null
): Promise<MatchedComponent[]> {
  const pc = getPineconeClient();
  const indexName = requireEnv("PINECONE_INDEX_NAME");
  const embeddingModel = getEmbeddingModel();

  const embedding = await pc.inference.embed({
    model: embeddingModel,
    inputs: [userInput],
    parameters: { inputType: "query" },
  });

  const vector = getDenseEmbeddingValues(embedding.data?.[0]);

  const index = namespace ? pc.index(indexName).namespace(namespace) : pc.index(indexName);
  const response = await index.query({
    vector,
    topK: getTopK(),
    includeMetadata: true,
  });

  return toMatchedComponents(
    (response.matches ?? []).map((match) => {
      const metadata = match.metadata as ComponentVectorMetadata | undefined;

      return {
        componentId: extractComponentId(metadata, match.id),
        score: match.score ?? 0,
        name: typeof metadata?.name === "string" ? metadata.name : undefined,
        type: typeof metadata?.type === "string" ? metadata.type : undefined,
      };
    })
  );
}

export async function searchComponentsByUserInput(
  userInput: string,
  namespace?: string | null
): Promise<ComponentSearchResult> {
  const query = userInput.trim();
  if (!query) {
    throw new Error("User input is required for vector search.");
  }

  let matches: MatchedComponent[] = [];

  try {
    matches = await searchWithIntegratedInference(query, namespace);
  } catch (integratedError) {
    console.warn(
      "Integrated Pinecone search failed; falling back to embed + query.",
      integratedError
    );
    matches = await searchWithEmbedding(query, namespace);
  }

  const uniqueIds = new Set<number>();
  const dedupedMatches: MatchedComponent[] = [];

  for (const match of matches) {
    if (uniqueIds.has(match.componentId)) {
      continue;
    }
    uniqueIds.add(match.componentId);
    dedupedMatches.push(match);
  }

  if (dedupedMatches.length === 0) {
    throw new Error("No matching Shopify components were found in Pinecone.");
  }

  return {
    componentIds: dedupedMatches.map((match) => match.componentId),
    matches: dedupedMatches,
  };
}
