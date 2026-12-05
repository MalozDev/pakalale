import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAdminLog extends Document {
  _id: mongoose.Types.ObjectId;
  adminId: mongoose.Types.ObjectId;
  adminName: string;
  adminEmail: string;
  adminRole: string;
  action: string;
  targetType: "shop" | "user" | "location" | "order" | "settings" | "system";
  targetId?: string;
  targetLabel?: string;
  details?: Record<string, unknown>;
  createdAt: Date;
}

const AdminLogSchema = new Schema<IAdminLog>(
  {
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    adminName: { type: String, required: true },
    adminEmail: { type: String, required: true },
    adminRole: { type: String, default: "super_admin" },
    action: { type: String, required: true },
    targetType: {
      type: String,
      enum: ["shop", "user", "location", "order", "settings", "system"],
      required: true,
    },
    targetId: { type: String },
    targetLabel: { type: String },
    details: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

AdminLogSchema.index({ createdAt: -1 });
AdminLogSchema.index({ targetType: 1, createdAt: -1 });
AdminLogSchema.index({ adminId: 1, createdAt: -1 });

const AdminLog: Model<IAdminLog> =
  mongoose.models.AdminLog || mongoose.model<IAdminLog>("AdminLog", AdminLogSchema);
export default AdminLog;
