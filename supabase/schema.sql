-- Run this in Supabase SQL Editor.
create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Untitled news card',
  template_id text,
  canvas_json jsonb not null,
  width integer not null default 1080,
  height integer not null default 1350,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.designs enable row level security;
create policy "Users can view their own designs" on public.designs for select using (auth.uid() = user_id);
create policy "Users can create their own designs" on public.designs for insert with check (auth.uid() = user_id);
create policy "Users can update their own designs" on public.designs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete their own designs" on public.designs for delete using (auth.uid() = user_id);
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
drop trigger if exists set_designs_updated_at on public.designs;
create trigger set_designs_updated_at before update on public.designs for each row execute procedure public.set_updated_at();

-- Optional storage bucket for user-uploaded media.
insert into storage.buckets (id, name, public) values ('news-card-assets','news-card-assets',false)
on conflict (id) do nothing;
create policy "Users can upload their own media" on storage.objects for insert
with check (bucket_id='news-card-assets' and auth.uid()::text = (storage.foldername(name))[1]);
create policy "Users can read their own media" on storage.objects for select
using (bucket_id='news-card-assets' and auth.uid()::text = (storage.foldername(name))[1]);
create policy "Users can delete their own media" on storage.objects for delete
using (bucket_id='news-card-assets' and auth.uid()::text = (storage.foldername(name))[1]);