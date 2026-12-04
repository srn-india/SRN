-- AlterTable: per-item switch for the "New" / "Latest" badges
ALTER TABLE "News" ADD COLUMN "showBadge" BOOLEAN NOT NULL DEFAULT true;
