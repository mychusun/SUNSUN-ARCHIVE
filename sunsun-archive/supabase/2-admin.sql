-- 관리자 등록
-- 먼저 Supabase > Authentication > Users > Add user 로 내 계정을 만든 다음,
-- 아래 이메일을 그 계정의 이메일로 바꾸고 Run 을 누르세요.

insert into public.admins (user_id)
select id from auth.users where lower(email) = lower('여기에-내-이메일@example.com')
on conflict do nothing;

-- 결과에 내 이메일이 보이면 성공입니다. 비어 있으면 이메일을 다시 확인하세요.
select u.email as "등록된 관리자" from public.admins a join auth.users u on u.id = a.user_id;
