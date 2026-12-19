-- 旧账号没有形象存档时沿用基础造型，付费穿戴仍以 user_items 为准。
ALTER TABLE "users" ADD COLUMN "avatar" JSONB;
