import mongoose, { Schema, Document, Model } from "mongoose";

export interface IPlatformConfig extends Document {
  _id: mongoose.Types.ObjectId;
  key: string;
  commissionRate: number;
  serviceFeeFlat: number;
  defaultLaunchLocationSlug: string;
  updatedBy?: mongoose.Types.ObjectId;
  updatedAt: Date;
}

const PlatformConfigSchema = new Schema<IPlatformConfig>(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    commissionRate: { type: Number, default: 0.05, min: 0, max: 0.5 },
    serviceFeeFlat: { type: Number, default: 0, min: 0 },
    defaultLaunchLocationSlug: { type: String, default: "cbu" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

const PlatformConfig: Model<IPlatformConfig> =
  mongoose.models.PlatformConfig ||
  mongoose.model<IPlatformConfig>("PlatformConfig", PlatformConfigSchema);
export default PlatformConfig;
