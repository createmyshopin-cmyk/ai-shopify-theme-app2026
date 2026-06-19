import { Prisma } from "@prisma/client";
import { inngest } from "@/app/inngest/client";
import { buildFallbackThemeSettings } from "@/lib/ai-theme-settings";
import { buildFallbackPreviewLayout } from "@/lib/preview-theme-generator";
import { generateShopifyLayoutConfig } from "@/lib/openrouter";
import {
  searchComponentsByUserInput,
  type ComponentSearchResult,
} from "@/lib/pinecone-search";
import { prisma } from "@/lib/prisma";
import { sanitizeLayoutSectionSettings } from "@/lib/shopify-layout-settings-sanitize";
import {
  deployLayoutToLiveTheme,
  ShopifyThemeDeployError,
  sanitizeTemplateJson,
} from "@/lib/shopify-theme-deploy";
import {
  isTemplateTarget,
  validateShopifyLayoutConfig,
  parseLlmJsonPayload,
  extractLayoutConfigFromLlmPayload,
  type ShopifyTemplateConfig,
} from "@/lib/shopify-layout";

interface LayoutGenerateEventData {
  promptId: number;
  shopId: string;
  targetTemplate: string;
}

interface ComponentContextPayload {
  componentId: number;
  name: string;
  type: string;
  codeType: string;
  codeBody: string;
}

async function markTaskFailed(promptId: number): Promise<void> {
  await prisma.aiTasks.updateMany({
    where: { prompt_id: promptId },
    data: {
      task_status: "failed",
      completed_at: new Date(),
    },
  });
}

async function markTaskCompleted(promptId: number): Promise<void> {
  await prisma.aiTasks.updateMany({
    where: { prompt_id: promptId },
    data: {
      task_status: "completed",
      completed_at: new Date(),
    },
  });

  await prisma.userPrompts.update({
    where: { prompt_id: promptId },
    data: { processed_at: new Date() },
  });
}

async function upsertGeneratedLayout(
  promptId: number,
  targetTemplate: string,
  structuredConfig: ShopifyTemplateConfig,
  status: string
) {
  const existing = await prisma.generatedLayouts.findFirst({
    where: {
      prompt_id: promptId,
      target_template: targetTemplate,
    },
  });

  if (existing) {
    return prisma.generatedLayouts.update({
      where: { layout_id: existing.layout_id },
      data: {
        structured_config: structuredConfig as unknown as Prisma.InputJsonValue,
        status,
      },
    });
  }

  return prisma.generatedLayouts.create({
    data: {
      prompt_id: promptId,
      target_template: targetTemplate,
      structured_config: structuredConfig as unknown as Prisma.InputJsonValue,
      status,
    },
  });
}

async function updateGeneratedLayoutStatus(
  promptId: number,
  targetTemplate: string,
  status: string
): Promise<void> {
  await prisma.generatedLayouts.updateMany({
    where: {
      prompt_id: promptId,
      target_template: targetTemplate,
    },
    data: { status },
  });
}

function isShopifyTemplateConfig(
  value: unknown
): value is ShopifyTemplateConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const record = value as ShopifyTemplateConfig;
  return (
    !!record.sections &&
    typeof record.sections === "object" &&
    !Array.isArray(record.sections) &&
    Array.isArray(record.order) &&
    record.order.length > 0
  );
}

function resolveDeployableLayout(
  layoutConfig: unknown,
  prompt: string
): ShopifyTemplateConfig {
  const baseConfig = isShopifyTemplateConfig(layoutConfig)
    ? (sanitizeTemplateJson(layoutConfig) as ShopifyTemplateConfig)
    : (() => {
        console.warn(
          "[inngest] Layout config missing a valid sections object; using fallback layout",
          {
            hasConfig: layoutConfig != null,
            configType: layoutConfig === null ? "null" : typeof layoutConfig,
          }
        );
        return buildFallbackPreviewLayout(prompt);
      })();

  return sanitizeLayoutSectionSettings(baseConfig);
}

export const generateShopifyLayout = inngest.createFunction(
  {
    id: "generate-shopify-layout",
    name: "Generate Shopify Layout",
    triggers: { event: "app/layout.generate" },
  },
  async ({ event, step }) => {
    const { promptId, shopId, targetTemplate } =
      event.data as LayoutGenerateEventData;

    if (!isTemplateTarget(targetTemplate)) {
      throw new Error(
        `Unsupported target template '${targetTemplate}'. Expected index.json or product.json.`
      );
    }

    await step.run("update-task-processing", async () => {
      await prisma.aiTasks.updateMany({
        where: { prompt_id: promptId },
        data: { task_status: "processing" },
      });
    });

    const prompt = await step.run("load-prompt", async () => {
      const record = await prisma.userPrompts.findUnique({
        where: { prompt_id: promptId },
        include: { shop: { include: { configurations: true } } },
      });

      if (!record) {
        throw new Error(`Prompt ${promptId} was not found.`);
      }

      if (record.shop_id !== shopId) {
        throw new Error(
          `Prompt ${promptId} does not belong to shop '${shopId}'.`
        );
      }

      return {
        userInput: record.user_input,
        pineconeNamespace: record.shop.configurations?.pinecone_namespace ?? null,
      };
    });

    let vectorMatches: ComponentSearchResult;

    try {
      vectorMatches = await step.run("vector-search", async () =>
        searchComponentsByUserInput(
          prompt.userInput,
          prompt.pineconeNamespace
        )
      );
    } catch (error) {
      await step.run("mark-failed-vector-search", async () => {
        await markTaskFailed(promptId);
      });
      throw error;
    }

    let componentContexts: ComponentContextPayload[];

    try {
      componentContexts = await step.run("fetch-component-code", async () => {
        const rows = await prisma.componentCode.findMany({
          where: {
            component_id: { in: vectorMatches.componentIds },
          },
          include: {
            component: true,
          },
        });

        if (rows.length === 0) {
          throw new Error(
            "Matched Pinecone components were not found in ComponentCode."
          );
        }

        const byId = new Map(
          rows.map((row) => [
            row.component_id,
            {
              componentId: row.component_id,
              name: row.component.name,
              type: `custom_${row.component.type}`,
              codeType: row.type,
              codeBody: row.code_body,
            },
          ])
        );

        return vectorMatches.componentIds
          .map((componentId) => byId.get(componentId))
          .filter((context): context is ComponentContextPayload => !!context);
      });
    } catch (error) {
      await step.run("mark-failed-context-injection", async () => {
        await markTaskFailed(promptId);
      });
      throw error;
    }

    let llmResponse: string;

    try {
      llmResponse = await step.run("openrouter-llm-call", async () =>
        generateShopifyLayoutConfig({
          merchantDescription: prompt.userInput,
          targetTemplate,
          components: componentContexts,
        })
      );
    } catch (error) {
      await step.run("mark-failed-llm-call", async () => {
        await markTaskFailed(promptId);
      });
      throw error;
    }

    const validationResult = await step.run(
      "validate-and-upsert-layout",
      async () => {
        let structuredConfig: ShopifyTemplateConfig;
        let usedFallback = false;
        let fallbackReason: string | undefined;

        const applyFallbackConfig = (reason: string) => {
          usedFallback = true;
          fallbackReason = reason;
          structuredConfig = buildFallbackPreviewLayout(prompt.userInput);
          const fallbackThemeSettings = buildFallbackThemeSettings(prompt.userInput);
          console.warn("[inngest] Using fallback layout and theme settings", {
            promptId,
            fallbackReason: reason,
            themeSettings: fallbackThemeSettings,
          });
        };

        try {
          const parsedPayload = parseLlmJsonPayload(llmResponse);
          const layoutCandidate = sanitizeTemplateJson(
            extractLayoutConfigFromLlmPayload(parsedPayload)
          );
          const parsed = validateShopifyLayoutConfig(
            layoutCandidate,
            targetTemplate
          );

          if (!parsed.valid) {
            applyFallbackConfig(parsed.error);
          } else {
            structuredConfig = resolveDeployableLayout(
              parsed.config,
              prompt.userInput
            );
          }
        } catch (error) {
          const reason =
            error instanceof Error
              ? error.message
              : "Failed to parse LLM layout JSON.";
          console.error(
            "[inngest] LLM JSON parse/validation error:",
            error
          );
          applyFallbackConfig(reason);
        }

        await upsertGeneratedLayout(
          promptId,
          targetTemplate,
          structuredConfig!,
          usedFallback ? "validated_fallback" : "validated"
        );

        return {
          success: true as const,
          sectionCount: structuredConfig!.order.length,
          structuredConfig: structuredConfig!,
          usedFallback,
          fallbackReason,
        };
      }
    );

    const deploymentResult = await step.run(
      "shopify-theme-deployment",
      async () => {
        const finalLayout = resolveDeployableLayout(
          validationResult?.structuredConfig,
          prompt.userInput
        );

        try {
          const shop = await prisma.shops.findUnique({
            where: { shop_id: shopId },
            select: { token: true },
          });

          if (!shop?.token) {
            throw new Error(`No offline access token found for shop '${shopId}'.`);
          }

          const deployment = await deployLayoutToLiveTheme({
            shopId,
            encryptedToken: shop.token,
            targetTemplate,
            structuredConfig: finalLayout,
            components: componentContexts,
          });

          await updateGeneratedLayoutStatus(
            promptId,
            targetTemplate,
            "completed"
          );
          await markTaskCompleted(promptId);

          return {
            success: true as const,
            themeId: deployment.themeId,
            assetKey: deployment.assetKey,
            sectionCount: finalLayout.order.length,
          };
        } catch (error) {
          console.error("Shopify theme deployment failed", {
            promptId,
            shopId,
            targetTemplate,
            error:
              error instanceof ShopifyThemeDeployError
                ? {
                    message: error.message,
                    statusCode: error.statusCode,
                    endpoint: error.endpoint,
                    responseBody: error.responseBody,
                  }
                : error,
          });

          await updateGeneratedLayoutStatus(promptId, targetTemplate, "failed");
          await markTaskFailed(promptId);

          return {
            success: false as const,
            error:
              error instanceof Error
                ? error.message
                : "Shopify theme deployment failed.",
            sectionCount: finalLayout.order.length,
          };
        }
      }
    );

    if (!deploymentResult?.success) {
      return {
        success: false,
        promptId,
        sectionCount:
          deploymentResult?.sectionCount ??
          validationResult?.sectionCount ??
          0,
        usedFallback: validationResult?.usedFallback ?? true,
        fallbackReason: validationResult?.fallbackReason,
        deploymentError:
          deploymentResult?.error ?? "Shopify theme deployment failed.",
      };
    }

    return {
      success: true,
      promptId,
      sectionCount:
        deploymentResult.sectionCount ?? validationResult?.sectionCount ?? 0,
      usedFallback: validationResult?.usedFallback ?? false,
      fallbackReason: validationResult?.fallbackReason,
      themeId: deploymentResult.themeId,
      assetKey: deploymentResult.assetKey,
    };
  }
);
