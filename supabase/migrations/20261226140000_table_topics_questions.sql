-- PTC website: the club's saved Table Topics questions, for members (part of
-- moving T360's history to the website). Not the public practice page
-- (/table-topics), which has its own topics in code.
--
--   public.table_topics_questions: a question, the India date it was saved or
--     asked, and who added it. Admins read and write (RLS admin_all, audited).
--     No other role has a policy.
-- Doors for a signed-in login linked to a person:
--   member_table_topics_questions(): every question, newest date first, with
--     can_remove (the caller added it, or is an admin). Never who added it.
--   member_add_table_topics_question(question): today's date. 'already_saved'
--     (PT409) when the same question is there, capital letters ignored.
--   member_remove_table_topics_question(id): own, or any for an admin.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

create table if not exists public.table_topics_questions (
  id          uuid primary key default gen_random_uuid(),
  question    text not null
              constraint table_topics_questions_question_check
              check (char_length(question) <= 300 and btrim(question) <> ''
                     and question !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  asked_on    date not null default (now() at time zone 'Asia/Kolkata')::date,
  added_by    uuid references public.people (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists table_topics_questions_question_key on public.table_topics_questions (lower(question));
create index if not exists table_topics_questions_added_by_idx on public.table_topics_questions (added_by);
revoke all on table public.table_topics_questions from public, anon, authenticated;
alter table public.table_topics_questions enable row level security;
grant select, insert, update, delete on table public.table_topics_questions to authenticated;
drop policy if exists admin_all on public.table_topics_questions;
create policy admin_all on public.table_topics_questions for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.table_topics_questions
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.table_topics_questions;
create trigger audit_row_change after insert or update or delete on public.table_topics_questions
  for each row execute function private.audit_row_change();
comment on table public.table_topics_questions is
  'Saved Table Topics questions. Admins; linked members through the member_*_table_topics_question(s) doors. Never public.';

create or replace function public.member_table_topics_questions()
returns table (id uuid, question text, asked_on date, can_remove boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select q.id, q.question, q.asked_on, coalesce(q.added_by = me.id, false) or public.is_admin()
    from public.people me
    cross join public.table_topics_questions q
   where me.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null
   order by q.asked_on desc, q.created_at, q.id;
$$;
revoke all on function public.member_table_topics_questions() from public, anon, authenticated;
grant execute on function public.member_table_topics_questions() to authenticated;

create or replace function public.member_add_table_topics_question(p_question text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person   uuid;
  v_question text := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_question, ''), '[ \t\r\n]+', ' ', 'g'));
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = auth.uid();
  if v_person is null then
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
  if v_question = '' or pg_catalog.char_length(v_question) > 300 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'question';
  end if;
  insert into public.table_topics_questions (question, added_by) values (v_question, v_person)
  on conflict ((pg_catalog.lower(question))) do nothing;
  if not found then
    raise exception 'already_saved' using errcode = 'PT409';
  end if;
end;
$$;
revoke all on function public.member_add_table_topics_question(text) from public, anon, authenticated;
grant execute on function public.member_add_table_topics_question(text) to authenticated;

create or replace function public.member_remove_table_topics_question(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = auth.uid();
  if v_person is null then
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
  -- Already gone, or not the caller's: nothing happens.
  delete from public.table_topics_questions q
   where q.id = p_id and (q.added_by = v_person or public.is_admin());
end;
$$;
revoke all on function public.member_remove_table_topics_question(uuid) from public, anon, authenticated;
grant execute on function public.member_remove_table_topics_question(uuid) to authenticated;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.table_topics_questions'::regclass) then
    raise exception 'table_topics_assert: RLS is off';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_policy p where p.polrelid = 'public.table_topics_questions'::regclass) <> 1 then
    raise exception 'table_topics_assert: expected the admin policy only';
  end if;
  if pg_catalog.has_table_privilege('anon', 'public.table_topics_questions', 'select,insert,update,delete,truncate')
     or pg_catalog.has_function_privilege('anon', 'public.member_table_topics_questions()', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.member_add_table_topics_question(text)', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.member_remove_table_topics_question(uuid)', 'execute') then
    raise exception 'table_topics_assert: anon has rights it must not have';
  end if;
end;
$$;
