create table public.app_auth (
  id int primary key default 1 check (id = 1),
  code_hash text, code_salt text,
  setup_hash text, setup_expires timestamptz,
  fails int not null default 0, locks int not null default 0, locked_until timestamptz
);
create table public.app_sessions (token_hash text primary key, created_at timestamptz not null default now(), last_seen timestamptz not null default now());
create table public.app_shifts (id int primary key default 1 check (id = 1), ics_url text, shifts jsonb not null default '[]', updated_at timestamptz);
create table public.training_plan (day date primary key, km double precision not null default 0, run text not null default '', routine_id text not null default '', note text not null default '', updated_at timestamptz not null default now());
create table public.gym_routines (id text primary key, position int not null default 0, title text not null, exercises jsonb not null default '[]', updated_at timestamptz not null default now());
create table public.gym_workouts (id uuid primary key, routine_id text not null default '', title text not null, day date not null, started_at timestamptz not null, ended_at timestamptz, exercises jsonb not null default '[]', deleted boolean not null default false, updated_at timestamptz not null default now());
create index gym_workouts_day_idx on public.gym_workouts (day desc);
create table public.run_intensity (workout_id text primary key, easy_pct int);

alter table public.app_auth enable row level security;
alter table public.app_sessions enable row level security;
alter table public.app_shifts enable row level security;
alter table public.training_plan enable row level security;
alter table public.gym_routines enable row level security;
alter table public.gym_workouts enable row level security;
alter table public.run_intensity enable row level security;
revoke all on public.app_auth, public.app_sessions, public.app_shifts, public.training_plan, public.gym_routines, public.gym_workouts, public.run_intensity from anon, authenticated;
grant all on public.app_auth, public.app_sessions, public.app_shifts, public.training_plan, public.gym_routines, public.gym_workouts, public.run_intensity to service_role;
insert into public.app_auth (id) values (1);
insert into public.app_shifts (id) values (1);

-- Conta a tentativa antes de verificar o código: 5 falhas seguidas bloqueiam 15 min, depois 30, 60... até 24 h.
create function public.treino_tentativa() returns jsonb language plpgsql set search_path = '' as $$
declare a public.app_auth;
begin
  select * into a from public.app_auth where id = 1 for update;
  if a.locked_until > now() then return jsonb_build_object('locked_until', a.locked_until); end if;
  a.fails := a.fails + 1;
  if a.fails % 5 = 0 then
    a.locks := a.locks + 1;
    a.locked_until := now() + least(interval '24 hours', interval '15 minutes' * power(2, least(a.locks - 1, 10)));
  end if;
  update public.app_auth set fails = a.fails, locks = a.locks, locked_until = a.locked_until where id = 1;
  return jsonb_build_object('code_hash', a.code_hash, 'code_salt', a.code_salt,
    'setup_hash', case when a.setup_expires > now() then a.setup_hash end);
end $$;

-- Acesso aceite: limpa as falhas e abre sessão. Com código novo, troca-o e fecha as outras sessões.
create function public.treino_entrar(p_token text, p_hash text default null, p_salt text default null) returns void language plpgsql set search_path = '' as $$
begin
  if p_hash is not null then
    delete from public.app_sessions where true;
    update public.app_auth set code_hash = p_hash, code_salt = p_salt, setup_hash = null, setup_expires = null where id = 1;
  end if;
  update public.app_auth set fails = 0, locks = 0, locked_until = null where id = 1;
  delete from public.app_sessions where last_seen < now() - interval '180 days';
  insert into public.app_sessions (token_hash) values (p_token);
end $$;

create function public.treino_sessao(p_token text) returns boolean language plpgsql set search_path = '' as $$
begin
  update public.app_sessions set last_seen = now() where token_hash = p_token and last_seen > now() - interval '180 days';
  return found;
end $$;

create function public.treino_sair(p_token text) returns void language sql set search_path = '' as $$
  delete from public.app_sessions where token_hash = p_token;
$$;

create function public.treino_turnos(p_url text default null, p_shifts jsonb default null) returns jsonb language plpgsql set search_path = '' as $$
begin
  if p_url is not null then update public.app_shifts set ics_url = nullif(p_url, '') where id = 1; end if;
  if p_shifts is not null then update public.app_shifts set shifts = p_shifts, updated_at = now() where id = 1; end if;
  return (select to_jsonb(s) from public.app_shifts s where id = 1);
end $$;

create function public.treino_dados() returns jsonb language plpgsql set search_path = '' as $$
begin
  -- Parte da corrida abaixo de 145 bpm: calculada uma vez por corrida.
  insert into public.run_intensity (workout_id, easy_pct)
  select r.id, (select round((100 * sum(least(dt, 60)) filter (where v < 145) / nullif(sum(least(dt, 60)), 0))::numeric)::int from (
      select (x->>'value')::float v, extract(epoch from lead((x->>'timestamp')::timestamptz) over (order by (x->>'timestamp')::timestamptz) - (x->>'timestamp')::timestamptz)::float dt
      from public.health_events e cross join lateral jsonb_array_elements(e.payload->'workouts') w cross join lateral jsonb_array_elements(coalesce(w->'heart_rate'->'samples', '[]')) x
      where e.id = r.event_id and w->>'id' = r.id) q)
  from public.health_workouts r where r.type = 'running' and r.started_at > now() - interval '120 days' and not exists (select 1 from public.run_intensity i where i.workout_id = r.id)
  on conflict do nothing;
  return jsonb_build_object(
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'peso', weight_kg, 'gordura', body_fat_pct, 'magra', lean_mass_kg, 'passos', steps, 'kcal', active_kcal, 'rhr', resting_hr, 'hrv', hrv_ms, 'vo2', vo2_max,
        'sono', case when sleep_maybe_truncated then null else sleep_h end, 'forca', strength_workouts, 'corridas', runs, 'km', coalesce(run_km, 0)) order by day) from public.health_daily where day > current_date - 400), '[]'),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'day', w.day, 'km', round((w.distance_m / 1000)::numeric, 2), 's', round(w.duration_s::numeric), 'fc', round(w.avg_hr::numeric), 'max', w.max_hr, 'leve', i.easy_pct) order by w.started_at desc) from public.health_workouts w left join public.run_intensity i on i.workout_id = w.id where w.type = 'running' and w.day > current_date - 400), '[]'),
    'plan', coalesce((select jsonb_agg(to_jsonb(p) order by day) from public.training_plan p where day > current_date - 120), '[]'),
    'routines', coalesce((select jsonb_agg(to_jsonb(r) order by position) from public.gym_routines r), '[]'),
    'workouts', coalesce((select jsonb_agg(to_jsonb(g) order by started_at desc) from public.gym_workouts g where not deleted and day > current_date - 400), '[]'),
    'sync', (select jsonb_build_object('at', received_at, 'status', status) from public.sync_runs where coalesce(details->>'test', 'false') <> 'true' and details ? 'bytes' order by id desc limit 1));
end $$;

-- Grava alterações dos aparelhos; se dois mudarem o mesmo registo, fica a mais recente.
create function public.treino_gravar(p jsonb) returns void language plpgsql set search_path = '' as $$
begin
  insert into public.gym_workouts as t (id, routine_id, title, day, started_at, ended_at, exercises, deleted, updated_at)
  select (x->>'id')::uuid, coalesce(x->>'routine_id', ''), left(x->>'title', 120), (x->>'day')::date, (x->>'started_at')::timestamptz, (x->>'ended_at')::timestamptz, coalesce(x->'exercises', '[]'), coalesce((x->>'deleted')::boolean, false), least((x->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(coalesce(p->'workouts', '[]')) x
  on conflict (id) do update set title = excluded.title, day = excluded.day, started_at = excluded.started_at, ended_at = excluded.ended_at, exercises = excluded.exercises, deleted = excluded.deleted, updated_at = excluded.updated_at where excluded.updated_at >= t.updated_at;
  insert into public.training_plan as t (day, km, run, routine_id, note, updated_at)
  select (x->>'day')::date, coalesce((x->>'km')::float, 0), left(coalesce(x->>'run', ''), 200), coalesce(x->>'routine_id', ''), left(coalesce(x->>'note', ''), 200), least((x->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(coalesce(p->'plan', '[]')) x
  on conflict (day) do update set km = excluded.km, run = excluded.run, routine_id = excluded.routine_id, note = excluded.note, updated_at = excluded.updated_at where excluded.updated_at >= t.updated_at;
  insert into public.gym_routines as t (id, position, title, exercises, updated_at)
  select x->>'id', coalesce((x->>'position')::int, 0), left(x->>'title', 120), coalesce(x->'exercises', '[]'), least((x->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(coalesce(p->'routines', '[]')) x
  on conflict (id) do update set position = excluded.position, title = excluded.title, exercises = excluded.exercises, updated_at = excluded.updated_at where excluded.updated_at >= t.updated_at;
end $$;

revoke all on function public.treino_tentativa(), public.treino_entrar(text, text, text), public.treino_sessao(text), public.treino_sair(text), public.treino_turnos(text, jsonb), public.treino_dados(), public.treino_gravar(jsonb) from public, anon, authenticated;
grant execute on function public.treino_tentativa(), public.treino_entrar(text, text, text), public.treino_sessao(text), public.treino_sair(text), public.treino_turnos(text, jsonb), public.treino_dados(), public.treino_gravar(jsonb) to service_role;
