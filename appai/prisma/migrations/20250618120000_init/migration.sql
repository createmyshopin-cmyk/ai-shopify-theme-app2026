-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Shops" (
    "shop_id" VARCHAR NOT NULL,
    "shop_url" VARCHAR NOT NULL,
    "token" VARCHAR NOT NULL,
    "installed_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shops_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "Configurations" (
    "shop_id" VARCHAR NOT NULL,
    "vector_db_endpoint" VARCHAR,
    "pinecone_namespace" VARCHAR,
    "active_theme_style_id" INTEGER,

    CONSTRAINT "Configurations_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "UserPrompts" (
    "prompt_id" SERIAL NOT NULL,
    "shop_id" VARCHAR NOT NULL,
    "user_input" TEXT NOT NULL,
    "chosen_style_id" INTEGER,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP,

    CONSTRAINT "UserPrompts_pkey" PRIMARY KEY ("prompt_id")
);

-- CreateTable
CREATE TABLE "AiTasks" (
    "task_id" SERIAL NOT NULL,
    "prompt_id" INTEGER NOT NULL,
    "task_status" VARCHAR NOT NULL,
    "queue_position" INTEGER,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMP,

    CONSTRAINT "AiTasks_pkey" PRIMARY KEY ("task_id")
);

-- CreateTable
CREATE TABLE "Components" (
    "component_id" SERIAL NOT NULL,
    "name" VARCHAR NOT NULL,
    "type" VARCHAR NOT NULL,
    "created_by" VARCHAR,
    "last_modified" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Components_pkey" PRIMARY KEY ("component_id")
);

-- CreateTable
CREATE TABLE "ComponentCode" (
    "component_id" INTEGER NOT NULL,
    "type" VARCHAR NOT NULL,
    "code_body" TEXT NOT NULL,

    CONSTRAINT "ComponentCode_pkey" PRIMARY KEY ("component_id")
);

-- CreateTable
CREATE TABLE "GeneratedLayouts" (
    "layout_id" SERIAL NOT NULL,
    "prompt_id" INTEGER NOT NULL,
    "chosen_style_id" INTEGER,
    "target_template" VARCHAR NOT NULL,
    "status" VARCHAR,
    "structured_config" JSONB NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GeneratedLayouts_pkey" PRIMARY KEY ("layout_id")
);

-- CreateTable
CREATE TABLE "LayoutComponentMap" (
    "id" SERIAL NOT NULL,
    "layout_id" INTEGER NOT NULL,
    "component_id" INTEGER NOT NULL,
    "instance_name" VARCHAR,
    "polaris_overrides" JSONB,

    CONSTRAINT "LayoutComponentMap_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Configurations" ADD CONSTRAINT "Configurations_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "Shops"("shop_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPrompts" ADD CONSTRAINT "UserPrompts_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "Shops"("shop_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiTasks" ADD CONSTRAINT "AiTasks_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "UserPrompts"("prompt_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComponentCode" ADD CONSTRAINT "ComponentCode_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "Components"("component_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedLayouts" ADD CONSTRAINT "GeneratedLayouts_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "UserPrompts"("prompt_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LayoutComponentMap" ADD CONSTRAINT "LayoutComponentMap_layout_id_fkey" FOREIGN KEY ("layout_id") REFERENCES "GeneratedLayouts"("layout_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LayoutComponentMap" ADD CONSTRAINT "LayoutComponentMap_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "Components"("component_id") ON DELETE RESTRICT ON UPDATE CASCADE;
