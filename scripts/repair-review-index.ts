import "dotenv/config";
import mongoose from "mongoose";

async function repairReviewIndexes() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required");
  }

  await mongoose.connect(uri);
  try {
    const database = mongoose.connection.db;
    if (!database) {
      throw new Error("MongoDB connection is not ready");
    }

    const reviews = database.collection("reviews");
    const indexes = await reviews.indexes();
    const orderIndexExists = indexes.some(
      (index) =>
        index.unique === true &&
        Object.keys(index.key).length === 1 &&
        index.key.orderId === 1
    );
    if (!orderIndexExists) {
      throw new Error("Expected unique orderId index is missing; refusing to remove any index");
    }

    const obsoleteDealIndex = indexes.find((index) => index.name === "dealId_1");
    if (obsoleteDealIndex) {
      const key = obsoleteDealIndex.key;
      if (
        obsoleteDealIndex.unique !== true ||
        Object.keys(key).length !== 1 ||
        key.dealId !== 1
      ) {
        throw new Error("dealId_1 does not match the obsolete unique index; refusing to drop it");
      }

      await reviews.dropIndex("dealId_1");
    }

    const remainingIndexes = await reviews.indexes();
    if (
      remainingIndexes.some((index) => index.name === "dealId_1") ||
      !remainingIndexes.some(
        (index) =>
          index.unique === true &&
          Object.keys(index.key).length === 1 &&
          index.key.orderId === 1
      )
    ) {
      throw new Error("Review index verification failed");
    }

    console.log("Review indexes verified; obsolete dealId_1 index is absent.");
  } finally {
    await mongoose.disconnect();
  }
}

repairReviewIndexes().catch((error: unknown) => {
  console.error("Review index repair failed:", error);
  process.exitCode = 1;
});
