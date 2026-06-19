import 'server-only';

import { Pinecone } from '@pinecone-database/pinecone';
import {
  getHorizonCategory,
  type HorizonCategory,
  type HorizonSectionSpec,
} from '@/lib/horizon-catalog';

interface HorizonPineconeFields {
  section_type?: string;
  schema_name?: string;
  category?: string;
  setting_keys?: string;
  block_types?: string;
  max_blocks?: number;
  schema_compact?: string;
  text?: string;
}

const HORIZON_NAMESPACE = 'horizon-catalog';
const DEFAULT_TOP_K = 30;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing env var: ${name}`);
  return value;
}

export async function searchHorizonSections(
  prompt: string,
  topK = DEFAULT_TOP_K,
): Promise<HorizonSectionSpec[]> {
  const pc = new Pinecone({ apiKey: requireEnv('PINECONE_API_KEY') });
  const indexName = requireEnv('PINECONE_INDEX_NAME');
  const index = pc.index(indexName).namespace(HORIZON_NAMESPACE);

  const response = await index.searchRecords({
    query: {
      topK,
      inputs: { text: prompt },
    },
    fields: [
      'section_type',
      'schema_name',
      'category',
      'setting_keys',
      'block_types',
      'max_blocks',
      'schema_compact',
    ],
  });

  const hits = response.result?.hits ?? [];
  return hits
    .map((hit) => {
      const f = (hit.fields ?? {}) as HorizonPineconeFields;
      const sectionType = f.section_type ?? (hit._id ?? '').replace('section_', '');
      return {
        id: hit._id ?? `section_${sectionType}`,
        sectionType,
        schemaName: f.schema_name ?? sectionType,
        category: (f.category as HorizonCategory) ?? getHorizonCategory(sectionType),
        settingKeys: f.setting_keys ? f.setting_keys.split(',').filter(Boolean) : [],
        blockTypes: f.block_types ? f.block_types.split(',').filter(Boolean) : [],
        maxBlocks: typeof f.max_blocks === 'number' ? f.max_blocks : -1,
        score: hit._score ?? 0,
        schemaCompact: f.schema_compact,
      } satisfies HorizonSectionSpec;
    })
    .filter((s) => s.sectionType);
}
