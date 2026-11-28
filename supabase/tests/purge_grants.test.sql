begin;
select plan(6);

-- Runs q as service_role, which the daily purge job (/api/cron/purge) uses, and returns its value or the error.
create function as_service(q text) returns text language plpgsql as $$
declare v text;
begin
  begin
    perform set_config('role', 'service_role', true);
    execute q into v;
  exception when others then
    v := sqlerrm;
  end;
  execute 'reset role';
  return v;
end $$;

insert into auth.users (id, email) values (u(1), 'u1@example.test');
insert into profiles (id, display_name, role, status) values (u(1), 'S1', 'shooter', 'active')
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role, status = excluded.status;

-- One past the 30 days (with a child row, so the cascade runs too), one still inside them, one not in the trash.
insert into trainings (id, shooter_id, created_by, discipline, trained_on, deleted_at) values
  (u(401), u(1), u(1), 'air_rifle', '2026-09-01', now() - interval '31 days'),
  (u(402), u(1), u(1), 'air_rifle', '2026-09-02', now() - interval '29 days'),
  (u(403), u(1), u(1), 'air_rifle', '2026-09-03', null);
insert into matches (id, training_id, align_state) values (u(501), u(401), 'confirmed');

-- The job: find what is due (same columns and filter as the route), then purge it with the same cutoff.
select is(as_service($$select string_agg(id::text, ',') from trainings
                       where deleted_at is not null and deleted_at < now() - interval '30 days'$$),
  u(401)::text, 'the purge job can find the trainings that are due');
select is(as_service(format($$select purge_trainings(array[%L]::uuid[], now() - interval '30 days')::text$$, u(401))),
  '{' || u(401) || '}', 'the purge job can purge them');
select is((select count(*)::int from trainings where id = u(401)), 0, 'the training is gone');
select is((select count(*)::int from matches where training_id = u(401)), 0, 'its match went with it');

-- Nothing beyond that: the job reads no content and removes rows only through purge_trainings.
select is(as_service($$select shooter_id::text from trainings limit 1$$),
  'permission denied for table trainings', 'the job cannot read whose a training is');
select is(as_service($$delete from trainings returning id::text$$),
  'permission denied for table trainings', 'the job cannot delete directly');

select * from finish();
rollback;
