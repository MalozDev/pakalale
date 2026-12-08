"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatTimeAgo } from "@/lib/formatTime";
import type { FeedCommentData } from "@/hooks/useApi";

interface CommentThreadProps {
  comment: FeedCommentData;
  replies: FeedCommentData[];
  currentUserId?: string;
  postAuthorId?: string;
  currentUserRole?: string;
  profileHref: (userId?: string) => string | null;
  onReact: (commentId: string, reaction: "like" | "dislike") => void;
  onReply: (target: { id: string; name: string }) => void;
  onEdit?: (commentId: string, content: string) => Promise<void>;
  onDelete?: (commentId: string) => Promise<void>;
  pendingReaction: string | null;
  /** Comment opened from a notification — briefly highlighted and scrolled to. */
  highlightedId?: string | null;
}

interface CommentRowProps {
  comment: FeedCommentData;
  currentUserId?: string;
  postAuthorId?: string;
  currentUserRole?: string;
  profileHref: (userId?: string) => string | null;
  onReact: (commentId: string, reaction: "like" | "dislike") => void;
  onReply: (target: { id: string; name: string }) => void;
  onEdit?: (commentId: string, content: string) => Promise<void>;
  onDelete?: (commentId: string) => Promise<void>;
  pending: boolean;
  highlighted?: boolean;
}

function CommentRow({
  comment,
  currentUserId,
  postAuthorId,
  currentUserRole,
  profileHref,
  onReact,
  onReply,
  onEdit,
  onDelete,
  pending,
  highlighted,
}: CommentRowProps) {
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(comment.content);
  const [busy, setBusy] = useState(false);

  const href = profileHref(comment.authorId);
  const liked = Boolean(currentUserId && comment.likes.includes(currentUserId));
  const disliked = Boolean(currentUserId && comment.dislikes.includes(currentUserId));
  const likeCount = comment.likes.length;
  const dislikeCount = comment.dislikes.length;

  const isCommentAuthor = Boolean(currentUserId && comment.authorId === currentUserId);
  const canEdit = Boolean(onEdit && (isCommentAuthor || currentUserRole === "admin"));
  const canDelete = Boolean(
    onDelete && (isCommentAuthor || (currentUserId && postAuthorId === currentUserId) || currentUserRole === "admin")
  );

  const name = href ? (
    <Link href={href} className="text-xs font-semibold hover:underline">
      {comment.authorName}
    </Link>
  ) : (
    <span className="text-xs font-semibold">{comment.authorName}</span>
  );

  const handleSaveEdit = async () => {
    const trimmed = editDraft.trim();
    if (!trimmed || !onEdit) return;
    setBusy(true);
    try {
      await onEdit(comment.id, trimmed);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || !window.confirm("Delete this comment?")) return;
    setBusy(true);
    try {
      await onDelete(comment.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      id={`comment-${comment.id}`}
      className={cn(
        "flex items-start gap-2 rounded-xl transition-colors duration-500",
        highlighted && "bg-primary/10 ring-2 ring-primary/30",
      )}
    >
      {href ? (
        <Link href={href} className="shrink-0">
          <Avatar className="h-8 w-8">
            <AvatarImage src={comment.authorAvatar} alt={comment.authorName} />
            <AvatarFallback className="bg-primary text-[10px] text-primary-foreground">
              {comment.authorName?.charAt(0) || "U"}
            </AvatarFallback>
          </Avatar>
        </Link>
      ) : (
        <Avatar className="h-8 w-8 shrink-0">
          <AvatarImage src={comment.authorAvatar} alt={comment.authorName} />
          <AvatarFallback className="bg-primary text-[10px] text-primary-foreground">
            {comment.authorName?.charAt(0) || "U"}
          </AvatarFallback>
        </Avatar>
      )}

      <div className="min-w-0 flex-1">
        <div className="rounded-2xl bg-muted px-3 py-2">
          {name}
          {editing ? (
            <div className="mt-1.5 space-y-2">
              <textarea
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                rows={2}
                maxLength={1000}
                className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-primary/50"
              />
              <div className="flex justify-end gap-1.5">
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button type="button" size="sm" className="h-7 text-xs" onClick={handleSaveEdit} disabled={busy || !editDraft.trim()}>
                  Save
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed">{comment.content}</p>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-3 pl-1 text-[11px] text-muted-foreground">
          <span>{comment.createdAt ? formatTimeAgo(comment.createdAt) : ""}</span>
          <button
            type="button"
            aria-pressed={liked}
            disabled={pending || busy}
            onClick={() => onReact(comment.id, "like")}
            className={cn(
              "flex items-center gap-1 font-medium transition-colors disabled:opacity-60",
              liked ? "text-brand" : "hover:text-foreground",
            )}
          >
            <ThumbsUp className={cn("h-3.5 w-3.5", liked && "fill-current")} />
            Like{likeCount > 0 ? ` ${likeCount}` : ""}
          </button>
          <button
            type="button"
            aria-pressed={disliked}
            disabled={pending || busy}
            onClick={() => onReact(comment.id, "dislike")}
            className={cn(
              "flex items-center gap-1 font-medium transition-colors disabled:opacity-60",
              disliked ? "text-rose-500" : "hover:text-foreground",
            )}
          >
            <ThumbsDown className={cn("h-3.5 w-3.5", disliked && "fill-current")} />
            Dislike{dislikeCount > 0 ? ` ${dislikeCount}` : ""}
          </button>
          <button
            type="button"
            onClick={() => onReply({ id: comment.id, name: comment.authorName })}
            className="font-medium transition-colors hover:text-foreground"
          >
            Reply
          </button>
          {canEdit && !editing && (
            <button
              type="button"
              onClick={() => { setEditDraft(comment.content); setEditing(true); }}
              className="flex items-center gap-0.5 font-medium transition-colors hover:text-foreground"
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={handleDelete}
              className="flex items-center gap-0.5 font-medium transition-colors hover:text-destructive disabled:opacity-60"
            >
              <Trash2 className="h-3 w-3" /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CommentThread({
  comment,
  replies,
  currentUserId,
  postAuthorId,
  currentUserRole,
  profileHref,
  onReact,
  onReply,
  onEdit,
  onDelete,
  pendingReaction,
  highlightedId,
}: CommentThreadProps) {
  return (
    <div className="space-y-2">
      <CommentRow
        comment={comment}
        currentUserId={currentUserId}
        postAuthorId={postAuthorId}
        currentUserRole={currentUserRole}
        profileHref={profileHref}
        onReact={onReact}
        onReply={onReply}
        onEdit={onEdit}
        onDelete={onDelete}
        pending={pendingReaction === comment.id}
        highlighted={highlightedId === comment.id}
      />

      {replies.length > 0 && (
        <div className="ml-9 space-y-2 border-l-2 border-border pl-3">
          {replies.map((reply) => (
            <CommentRow
              key={reply.id}
              comment={reply}
              currentUserId={currentUserId}
              postAuthorId={postAuthorId}
              currentUserRole={currentUserRole}
              profileHref={profileHref}
              onReact={onReact}
              onReply={() => onReply({ id: comment.id, name: comment.authorName })}
              onEdit={onEdit}
              onDelete={onDelete}
              pending={pendingReaction === reply.id}
              highlighted={highlightedId === reply.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
