-- CreateTable
CREATE TABLE "player_poker_profiles" (
    "user_id" TEXT NOT NULL,
    "hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "vpip_hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pfr_hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "three_bet_hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "three_bet_opps" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "postflop_aggr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "postflop_calls" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fold_to_raise_opps" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fold_to_raise_folds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fold_to_cbet_opps" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fold_to_cbet_folds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "saw_flop_hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "showdown_hands" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_hands_played" INTEGER NOT NULL DEFAULT 0,
    "long_term_note" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_poker_profiles_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "player_poker_profiles" ADD CONSTRAINT "player_poker_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
