-- AlterTable: full details and a picture for the News & Media page
ALTER TABLE "News" ADD COLUMN "content" TEXT,
ADD COLUMN "imageUrl" VARCHAR(500);
