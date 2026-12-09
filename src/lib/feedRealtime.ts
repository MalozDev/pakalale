import { broadcast } from "@/lib/realtime/server";
import { FEED_TOPIC } from "@/lib/realtime/topics";

export async function emitFeedUpdated(payload: {
  type: "post_created" | "post_updated" | "post_deleted" | "reaction_changed" | "comment_changed";
  postId?: string;
  commentId?: string;
}) {
  await broadcast(FEED_TOPIC, "feed_updated", payload);
}
