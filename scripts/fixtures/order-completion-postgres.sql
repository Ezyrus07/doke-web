-- Disposable PostgreSQL fixture for the synthetic finance commands.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth;
create schema private;
create schema storage;
create schema vault;

create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function storage.foldername(text) returns text[] language sql immutable
as $$ select string_to_array($1, '/') $$;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);

create table public.users (id uuid primary key, role text not null, status text not null);
create table public.services (id uuid primary key, external_id text unique);
create table public.orders (
  id uuid primary key, external_id text unique, client_id uuid not null references public.users,
  professional_id uuid not null references public.users, service_id uuid references public.services,
  schedule_reservation_id uuid, scheduled_at timestamptz,
  status text not null, metadata jsonb not null default '{}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders,
  external_id text unique, client_id uuid not null, professional_id uuid not null,
  created_at timestamptz default now(), updated_at timestamptz, last_message_at timestamptz,
  metadata jsonb not null default '{}'
);
create table public.order_status_history (
  order_id uuid not null references public.orders, old_status text, new_status text not null,
  actor_id uuid, note text, created_at timestamptz not null
);
create table public.messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations,
  sender_id uuid not null, body text, status text, message_type text, metadata jsonb, created_at timestamptz
);
create table public.order_charges (id uuid primary key, order_id uuid not null references public.orders, status text);
create table public.payments (
  id uuid primary key default gen_random_uuid(), external_id text unique, order_id uuid not null references public.orders,
  client_id uuid not null references public.users, professional_id uuid not null references public.users,
  status text not null, escrow_status text not null, charged_amount_cents bigint not null,
  released_at timestamptz, updated_at timestamptz, created_at timestamptz default now()
);
create table public.transactions (
  id uuid primary key default gen_random_uuid(), external_id text unique, order_id uuid not null references public.orders,
  wallet_user_id uuid not null references public.users,
  payment_id uuid not null unique references public.payments, status text not null, release_status text,
  net_amount_cents bigint not null, available_at timestamptz, updated_at timestamptz
);
create table public.wallet_receivables (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null unique references public.transactions,
  status text not null, release_at timestamptz, updated_at timestamptz
);
create table public.wallets (
  user_id uuid primary key references public.users, pending_cents bigint not null, balance_cents bigint not null,
  updated_at timestamptz
);
create table public.payment_disputes (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders, client_id uuid not null,
  professional_id uuid not null, opened_by uuid not null, reason text not null, description text,
  payment_id uuid references public.payments, transaction_id uuid references public.transactions,
  conversation_id uuid references public.conversations, status text not null default 'open',
  metadata jsonb not null default '{}', created_at timestamptz default now(), updated_at timestamptz,
  professional_response text, response_at timestamptz, resolution text, resolved_by uuid, resolved_at timestamptz
);
create table public.dispute_events (
  dispute_id uuid not null references public.payment_disputes, actor_id uuid not null, event_type text, note text
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), external_id text unique, user_id uuid not null,
  actor_id uuid, type text, category text, event_key text, title text, body text, target_url text,
  action_label text, order_id uuid references public.orders, conversation_id uuid references public.conversations,
  service_id uuid, data jsonb, created_at timestamptz, updated_at timestamptz, unique (user_id, event_key)
);
create table storage.buckets (
  id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (bucket_id text not null, name text not null);
alter table storage.objects enable row level security;
grant select on public.orders to authenticated;
grant usage on schema auth to authenticated;

-- This fixture exercises participants only.
create function public.is_support_or_admin() returns boolean language sql stable as $$ select false $$;
