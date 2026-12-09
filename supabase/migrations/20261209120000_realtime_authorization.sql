-- ============================================================================
-- Supabase Realtime Authorization for Pakalale
--
-- The app authenticates users itself (the pakalale-session cookie), so it mints
-- a short-lived Supabase JWT from /api/realtime/token with the user's id in
-- `sub`. These policies use `auth.uid()` to decide which private channels that
-- user may read from and publish to.
--
-- Apply with `supabase db push` or paste into the SQL editor, then confirm that
-- "Allow public access" is disabled in Realtime Settings — private channels are
-- only enforced when that setting is off.
-- ============================================================================

-- Which topics may the current user touch?
--   presence:online   any signed-in user (the app-wide online list)
--   typing:global     any signed-in user (chat-list typing previews)
--   user:<userId>     that user only
--   chat:<chatId>     participants of that conversation only
create or replace function public.realtime_topic_allowed(topic text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    case
      when topic is null then false
      when topic in ('presence:online', 'typing:global') then auth.uid() is not null
      when topic like 'user:%' then split_part(topic, ':', 2) = (select auth.uid())::text
      when topic like 'chat:%' then exists (
        select 1
        from public.chat_participants participant
        where participant.chat_id::text = split_part(topic, ':', 2)
          and participant.user_id = (select auth.uid())
      )
      else false
    end;
$$;

revoke all on function public.realtime_topic_allowed(text) from public;
revoke all on function public.realtime_topic_allowed(text) from anon;
grant execute on function public.realtime_topic_allowed(text) to authenticated;

-- Receive: joining a channel requires a read permission on its topic.
drop policy if exists "pakalale read own realtime topics" on realtime.messages;
create policy "pakalale read own realtime topics"
on realtime.messages
for select
to authenticated
using (public.realtime_topic_allowed((select realtime.topic())));

-- Publish: typing indicators and presence state are sent from the browser.
drop policy if exists "pakalale publish to own realtime topics" on realtime.messages;
create policy "pakalale publish to own realtime topics"
on realtime.messages
for insert
to authenticated
with check (public.realtime_topic_allowed((select realtime.topic())));
