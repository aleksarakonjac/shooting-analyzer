-- The e-mailed approval link (/odobrenje) runs with the service role: it reads the request and then
-- approves or rejects it. This project does not grant service_role table privileges by default
-- (see 0026), and the earlier grants left out the columns the link needs.
grant select (requested_role), update (role, status) on profiles to service_role;
