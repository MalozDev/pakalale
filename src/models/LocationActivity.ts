import mongoose, { Schema, Document, Model } from "mongoose";

export type LocationPresenceType =
  | "physical_permitted"
  | "selected_marketplace"
  | "browsing_context";

export type LocationActivityType =
  | "location_visit"
  | "product_view"
  | "shop_view"
  | "search"
  | "favorite_add"
  | "cart_add"
  | "checkout_start"
  | "order_completed";

export interface ILocationActivity extends Document {
  _id: mongoose.Types.ObjectId;
  locationSlug: string;
  locationId?: mongoose.Types.ObjectId;
  userId?: mongoose.Types.ObjectId;
  visitorKey: string;
  presenceType: LocationPresenceType;
  activityType: LocationActivityType;
  targetId?: string;
  category?: string;
  searchQuery?: string;
  amount?: number;
  timestamp: Date;
}

const LocationActivitySchema = new Schema<ILocationActivity>(
  {
    locationSlug: { type: String, required: true, lowercase: true, trim: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    visitorKey: { type: String, required: true },
    presenceType: {
      type: String,
      enum: ["physical_permitted", "selected_marketplace", "browsing_context"],
      default: "browsing_context",
    },
    activityType: {
      type: String,
      enum: [
        "location_visit",
        "product_view",
        "shop_view",
        "search",
        "favorite_add",
        "cart_add",
        "checkout_start",
        "order_completed",
      ],
      required: true,
    },
    targetId: { type: String },
    category: { type: String },
    searchQuery: { type: String },
    amount: { type: Number },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

LocationActivitySchema.index({ locationSlug: 1, timestamp: -1 });
LocationActivitySchema.index({ locationSlug: 1, presenceType: 1, timestamp: -1 });
LocationActivitySchema.index({ locationSlug: 1, activityType: 1, timestamp: -1 });
LocationActivitySchema.index({ locationSlug: 1, visitorKey: 1 });

const LocationActivity: Model<ILocationActivity> =
  mongoose.models.LocationActivity ||
  mongoose.model<ILocationActivity>("LocationActivity", LocationActivitySchema);
export default LocationActivity;
