import "dotenv/config";

import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const DEFAULT_DEV_SHOP_ID = "themeprov2.myshopify.com";
const PLACEHOLDER_ACCESS_TOKEN = "shpat_dev_placeholder_replace_after_oauth";

function encrypt(text: string): string {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length !== 32) {
    throw new Error("ENCRYPTION_KEY must be exactly 32 characters long.");
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    Buffer.from(encryptionKey),
    iv
  );

  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag().toString("hex");
  return `${iv.toString("hex")}:${encrypted}:${authTag}`;
}

function createPrismaClient(): PrismaClient {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("Missing required environment variable: DATABASE_URL");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    log: ["error", "warn"],
  });
}

function normalizeShopId(shop: string): string {
  return shop
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

function buildEncryptedToken(): string {
  const rawToken =
    process.env.SHOPIFY_DEV_ACCESS_TOKEN?.trim() || PLACEHOLDER_ACCESS_TOKEN;

  // Matches OAuth callback storage: encrypt(plain_access_token).
  return encrypt(rawToken);
}

async function main(): Promise<void> {
  const shopId = normalizeShopId(
    process.env.DEV_SHOP_ID?.trim() || DEFAULT_DEV_SHOP_ID
  );

  console.log(`Seeding dev shop record for "${shopId}"...`);

  const prisma = createPrismaClient();

  try {
    const encryptedToken = buildEncryptedToken();

    const shop = await prisma.shops.upsert({
      where: { shop_id: shopId },
      create: {
        shop_id: shopId,
        shop_url: shopId,
        token: encryptedToken,
      },
      update: {
        shop_url: shopId,
        token: encryptedToken,
      },
    });

    await prisma.configurations.upsert({
      where: { shop_id: shopId },
      create: { shop_id: shopId },
      update: {},
    });

    console.log("✓ Shops row upserted");
    console.log(`  shop_id: ${shop.shop_id}`);
    console.log(`  shop_url: ${shop.shop_url}`);
    console.log(`  installed_at: ${shop.installed_at.toISOString()}`);
    console.log("✓ Configurations row ensured");

    if (!process.env.SHOPIFY_DEV_ACCESS_TOKEN) {
      console.log(
        "\nNote: Using placeholder access token. Set SHOPIFY_DEV_ACCESS_TOKEN in .env for real Admin API calls."
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("\nDev shop seed failed:", error);
  process.exit(1);
});
