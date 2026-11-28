-- The daily purge job (/api/cron/purge) runs with the service role: it lists the trainings that have
-- been in the trash too long, removes their files and calls purge_trainings() (see 0019). This project
-- does not grant service_role table privileges by default (see 0026), and the list needs these two columns.
grant select (id, deleted_at) on trainings to service_role;
