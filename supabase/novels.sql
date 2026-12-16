-- About My Life: 한 번 쓴 소설 모음 (젤리 · 남은 기억 · 언어가 같으면 다시 쓰지 않고 이걸 보여 줌)
create table if not exists public.novels (
  sig text primary key,
  title text,
  paras jsonb not null,
  created_at timestamptz default now()
);
alter table public.novels enable row level security;
-- 쓰기는 novel 함수만 (service role). 페이지에서 직접 읽을 일은 없음
