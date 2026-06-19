-- CreateTable
CREATE TABLE "StoreBuilderSessions" (
    "session_id" UUID NOT NULL,
    "shop_id" VARCHAR NOT NULL,
    "current_step" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR NOT NULL DEFAULT 'draft',
    "draft" JSONB NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL,

    CONSTRAINT "StoreBuilderSessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateIndex
CREATE INDEX "StoreBuilderSessions_shop_id_status_idx" ON "StoreBuilderSessions"("shop_id", "status");

-- AddForeignKey
ALTER TABLE "StoreBuilderSessions" ADD CONSTRAINT "StoreBuilderSessions_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "Shops"("shop_id") ON DELETE CASCADE ON UPDATE CASCADE;
