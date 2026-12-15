-- About My Life: 함께 쓰는 번역 모음 (한국어 답 → 영어)
create table if not exists public.translations (
  ko text primary key,
  en text not null,
  created_at timestamptz default now()
);
alter table public.translations enable row level security;
-- 누구나 읽기만 가능 (쓰기는 translate 함수만, service role로)
drop policy if exists "read translations" on public.translations;
create policy "read translations" on public.translations for select using (true);
