-- Optional photo per variant (the product keeps its own image).
ALTER TABLE "product_variants" ADD COLUMN "imageKey" TEXT;
