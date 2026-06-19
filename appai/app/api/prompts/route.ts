export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { inngest } from "@/lib/inngest";
import { prisma } from "@/lib/prisma";
import { readJsonBody } from "@/lib/read-json-body";

export async function POST(request: NextRequest) {
  try {
    const body = await readJsonBody<{
      shopId?: string;
      userInput?: string;
      targetTemplate?: string;
      chosenStyleId?: number;
    }>(request);

    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { shopId, userInput, targetTemplate, chosenStyleId } = body;

    if (!shopId || !userInput || !targetTemplate) {
      return NextResponse.json(
        { error: "shopId, userInput, and targetTemplate are required" },
        { status: 400 }
      );
    }

    const prompt = await prisma.userPrompts.create({
      data: {
        shop_id: shopId,
        user_input: userInput,
        chosen_style_id: chosenStyleId ?? null,
      },
    });

    await prisma.aiTasks.create({
      data: {
        prompt_id: prompt.prompt_id,
        task_status: "pending",
      },
    });

    await inngest.send({
      name: "app/layout.generate",
      data: {
        promptId: prompt.prompt_id,
        shopId,
        targetTemplate,
      },
    });

    return NextResponse.json({ promptId: prompt.prompt_id }, { status: 202 });
  } catch (error) {
    console.error("Failed to submit prompt:", error);
    return NextResponse.json(
      { error: "Failed to submit prompt" },
      { status: 500 }
    );
  }
}
