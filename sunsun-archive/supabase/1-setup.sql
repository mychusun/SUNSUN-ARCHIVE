-- 훈선 아카이브: 데이터베이스 설정
-- Supabase > SQL Editor 에 전체를 붙여넣고 Run 을 한 번 누르세요.
-- 여러 번 실행해도 이미 있는 떡밥은 지워지지 않습니다.

-- 1. 관리자 명단 -------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

-- 2. 카테고리와 태그 ---------------------------------------------
create table if not exists public.options (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('category', 'tag')),
  name text not null check (length(trim(name)) > 0),
  color text not null default 'default',
  position integer not null default 0,
  unique (kind, name)
);

-- 3. 떡밥 ---------------------------------------------------------
-- board        : main(캘린더+카테고리) / photo(사진첩) / vod / pick(추천 콘텐츠)
-- day_order    : 같은 날짜 안에서의 순서
-- manual_order : 카테고리, 사진첩, VOD, 추천 콘텐츠에서 직접 정한 순서
create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  board text not null default 'main' check (board in ('main', 'photo', 'vod', 'pick')),
  title text not null default '',
  icon text not null default '',
  date date,
  end_date date,
  url text not null default '',
  keywords text not null default '', -- 쓰지 않음 (entry_keywords 에 따로 보관)
  category_id uuid references public.options (id) on delete set null,
  tag_ids uuid[] not null default '{}',
  thumb text not null default '',
  blocks jsonb not null default '[]'::jsonb,
  day_order integer not null default 0,
  manual_order integer not null default 0,
  notion_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists entries_board_date on public.entries (board, date, day_order);

-- 4. 사이트 설정 --------------------------------------------------
create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb
);
insert into public.settings (id, data) values (1, '{}'::jsonb) on conflict do nothing;

-- 5. 순서 저장 ----------------------------------------------------
-- 넘겨받은 순서대로 1, 2, 3... 번호를 한 번에 매깁니다.
create or replace function public.reorder_entries(p_ids uuid[], p_field text, p_date date default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 순서를 바꿀 수 있습니다' using errcode = '42501';
  end if;
  if p_field = 'day' then
    update public.entries e
       set day_order = o.n,
           end_date = case when e.end_date is not null and p_date is not null and e.date is not null
                           then e.end_date + (p_date - e.date) else e.end_date end,
           date = coalesce(p_date, e.date)
      from unnest(p_ids) with ordinality as o (id, n)
     where e.id = o.id;
  elsif p_field = 'manual' then
    update public.entries e set manual_order = o.n
      from unnest(p_ids) with ordinality as o (id, n)
     where e.id = o.id;
  else
    raise exception '알 수 없는 정렬 종류: %', p_field;
  end if;
end;
$$;

-- 6. 권한: 누구나 보기, 관리자만 쓰기 ------------------------------
alter table public.admins enable row level security;
alter table public.options enable row level security;
alter table public.entries enable row level security;
alter table public.settings enable row level security;

revoke all on public.admins from anon, authenticated;
revoke all on public.options, public.entries, public.settings from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.options, public.entries, public.settings to anon, authenticated;
grant insert, update, delete on public.options, public.entries, public.settings to authenticated;
revoke all on function public.reorder_entries(uuid[], text, date) from public, anon;
grant execute on function public.reorder_entries(uuid[], text, date) to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['options', 'entries', 'settings'] loop
    execute format('drop policy if exists "누구나 보기" on public.%I', t);
    execute format('drop policy if exists "관리자 추가" on public.%I', t);
    execute format('drop policy if exists "관리자 수정" on public.%I', t);
    execute format('drop policy if exists "관리자 삭제" on public.%I', t);
    execute format('create policy "누구나 보기" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "관리자 추가" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('create policy "관리자 수정" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('create policy "관리자 삭제" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;

-- 7. 사진, 동영상 저장소 -------------------------------------------
insert into storage.buckets (id, name, public) values ('media', 'media', true)
on conflict (id) do update set public = true;

drop policy if exists "media 관리자 보기" on storage.objects;
drop policy if exists "media 관리자 추가" on storage.objects;
drop policy if exists "media 관리자 수정" on storage.objects;
drop policy if exists "media 관리자 삭제" on storage.objects;
create policy "media 관리자 보기" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (select public.is_admin()));
create policy "media 관리자 추가" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (select public.is_admin()));
create policy "media 관리자 수정" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (select public.is_admin()))
  with check (bucket_id = 'media' and (select public.is_admin()));
create policy "media 관리자 삭제" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (select public.is_admin()));

-- 8. 노션에 있던 카테고리와 태그 (색은 관리자 모드에서 바꿀 수 있음) -----------------
insert into public.options (kind, name, color, position) values
  ('category', '공식 미디어/콘텐츠', '#fee6e7', 1),
  ('category', '라이브', '#fbe9dc', 2),
  ('category', '예능/웹콘텐츠', '#efeedb', 3),
  ('category', '음악방송/시상식/공연', '#e1f2e4', 4),
  ('category', '행사', '#daf3f2', 5),
  ('category', '화보/인터뷰', '#def0fd', 6),
  ('category', 'SNS/위버스', '#eaebfe', 7),
  ('category', '기타', '#f7e7f5', 8),
  ('tag', '스케줄', '#fee6e7', 1),
  ('tag', '무대', '#fde8e0', 2),
  ('tag', '콘텐츠', '#f9eadb', 3),
  ('tag', '비하인드', '#f3edda', 4),
  ('tag', '라이브', '#ebf0dc', 5),
  ('tag', '틱톡', '#e3f2e2', 6),
  ('tag', '팬사인회', '#ddf3ea', 7),
  ('tag', '럽버스/럽스타그램/럽터뷰/럽멘트', '#daf3f2', 8),
  ('tag', '공식사진', '#dbf1f9', 9),
  ('tag', '셀카', '#dfeffe', 10),
  ('tag', '훈찍떤/떤찍훈', '#e6ecff', 11),
  ('tag', '남찍사', '#eee9fd', 12),
  ('tag', '화보', '#f6e7f7', 13),
  ('tag', '폰카', '#fbe6ef', 14)
on conflict (kind, name) do nothing;

-- 9. 서치 키워드 --------------------------------------------------
-- 서치 키워드: 관리자만 읽을 수 있는 표에 따로 보관합니다.
-- 방문자는 검색 결과(떡밥 번호)만 받고, 키워드 내용은 받을 수 없습니다.
create table if not exists public.entry_keywords (
  entry_id uuid primary key references public.entries (id) on delete cascade,
  keywords text not null default ''
);
alter table public.entry_keywords enable row level security;
revoke all on public.entry_keywords from anon, authenticated;
grant select, insert, update, delete on public.entry_keywords to authenticated;
drop policy if exists "관리자 전용" on public.entry_keywords;
create policy "관리자 전용" on public.entry_keywords for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function public.search_keywords(q text)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select k.entry_id from public.entry_keywords k
   where length(q) between 1 and 100
     and regexp_replace(q, '\s', '', 'g') <> ''
     and position(lower(regexp_replace(normalize(q, NFC), '\s', '', 'g'))
               in lower(regexp_replace(normalize(k.keywords, NFC), '\s', '', 'g'))) > 0;
$$;

create or replace function public.save_entry(p_entry jsonb, p_keywords text)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.entries as e
    (id, board, title, icon, date, end_date, url, category_id, tag_ids, thumb, blocks, day_order, manual_order, notion_id)
  select r.id, r.board, r.title, r.icon, r.date, r.end_date, r.url, r.category_id, r.tag_ids, r.thumb, r.blocks,
         r.day_order, r.manual_order, r.notion_id
    from jsonb_populate_record(null::public.entries, p_entry) r
  on conflict (id) do update set
    board = excluded.board, title = excluded.title, icon = excluded.icon, date = excluded.date,
    end_date = excluded.end_date, url = excluded.url, category_id = excluded.category_id,
    tag_ids = excluded.tag_ids, thumb = excluded.thumb, blocks = excluded.blocks,
    day_order = excluded.day_order, manual_order = excluded.manual_order,
    notion_id = excluded.notion_id, updated_at = now();
  insert into public.entry_keywords (entry_id, keywords)
  values ((p_entry ->> 'id')::uuid, trim(coalesce(p_keywords, '')))
  on conflict (entry_id) do update set keywords = excluded.keywords;
end;
$$;

revoke all on function public.save_entry(jsonb, text) from public, anon;
grant execute on function public.save_entry(jsonb, text) to authenticated;
grant execute on function public.search_keywords(text) to anon, authenticated;

notify pgrst, 'reload schema';
