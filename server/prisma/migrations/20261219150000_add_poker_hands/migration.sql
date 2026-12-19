-- CreateTable
CREATE TABLE "poker_hands" (
    "id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "hand_number" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "status" VARCHAR(16) NOT NULL,
    "user_ids" TEXT[],
    "seats" JSONB NOT NULL,
    "small_blind" INTEGER NOT NULL,
    "big_blind" INTEGER NOT NULL,
    "board" JSONB NOT NULL,
    "actions" JSONB NOT NULL,
    "result" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "poker_hands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "poker_hands_room_id_started_at_idx" ON "poker_hands"("room_id", "started_at");

-- CreateIndex
CREATE INDEX "poker_hands_user_ids_idx" ON "poker_hands" USING GIN ("user_ids");

-- CreateIndex
CREATE INDEX "poker_hands_status_started_at_idx" ON "poker_hands"("status", "started_at");
