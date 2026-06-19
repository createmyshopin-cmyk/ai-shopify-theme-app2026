export const dynamic = 'force-dynamic';

import { serve } from "inngest/next";
import { inngest } from "@/app/inngest/client";
import { generateStore } from "@/app/inngest/functions/builder/generate-store";
import { generateShopifyLayout } from "./functions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [generateShopifyLayout, generateStore],
});
