import { readFileSync } from "fs";
import { Pinecone } from "@pinecone-database/pinecone";

for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) {
    const key = m[1].trim();
    let value = m[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const apiKey = process.env.PINECONE_API_KEY;
const indexName = process.env.PINECONE_INDEX_NAME;

if (!apiKey || !indexName) {
  console.error("Missing PINECONE_API_KEY or PINECONE_INDEX_NAME");
  process.exit(1);
}

const pc = new Pinecone({ apiKey });
const indexes = await pc.listIndexes();
const names = indexes.indexes?.map((i) => i.name) ?? [];

console.log("Connected: yes");
console.log("Indexes:", names.length ? names.join(", ") : "(none)");

if (!names.includes(indexName)) {
  console.log(`Index "${indexName}" NOT FOUND`);
  process.exit(2);
}

const desc = await pc.describeIndex(indexName);
console.log(`\nIndex "${indexName}":`);
console.log("  status:", desc.status?.state);
console.log("  host:", desc.host);
console.log("  dimension:", desc.dimension);
console.log("  metric:", desc.metric);
console.log("  embed:", JSON.stringify(desc.embed ?? desc.spec?.embed ?? null));

const index = pc.index(indexName);
const stats = await index.describeIndexStats();
console.log("  totalRecordCount:", stats.totalRecordCount ?? 0);
console.log("  namespaces:", JSON.stringify(stats.namespaces ?? {}, null, 2));
