-- AlterTable: admin-controlled order of news (higher sortOrder is shown first)
ALTER TABLE "News" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- Keep today's order: the newest item gets the highest number
UPDATE "News" AS n
SET "sortOrder" = r.rn
FROM (SELECT id, row_number() OVER (ORDER BY "publishedAt" ASC, "createdAt" ASC) AS rn FROM "News") AS r
WHERE n.id = r.id;

CREATE INDEX "News_sortOrder_idx" ON "News"("sortOrder");
