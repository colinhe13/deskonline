-- Update default starting points to high-stakes scale (500,000)
ALTER TABLE "users" ALTER COLUMN "points" SET DEFAULT 500000;

-- CreateTable
CREATE TABLE "user_items" (
    "id" TEXT NOT NULL,
    "item_id" VARCHAR(64) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "purchase_price" INTEGER NOT NULL,
    "equipped" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(16) NOT NULL DEFAULT 'owned',
    "pledged_room_id" VARCHAR(32),
    "pledged_hand_id" VARCHAR(64),
    "original_owner_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_bailouts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "beijing_date" VARCHAR(10) NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_bailouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_items_owner_id_status_idx" ON "user_items"("owner_id", "status");

-- CreateIndex
CREATE INDEX "user_items_pledged_room_id_status_idx" ON "user_items"("pledged_room_id", "status");

-- CreateIndex
CREATE INDEX "daily_bailouts_user_id_beijing_date_idx" ON "daily_bailouts"("user_id", "beijing_date");

-- AddForeignKey
ALTER TABLE "user_items" ADD CONSTRAINT "user_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_bailouts" ADD CONSTRAINT "daily_bailouts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
