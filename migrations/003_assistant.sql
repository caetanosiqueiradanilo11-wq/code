CREATE TABLE assistant_actions (
 org uuid NOT NULL REFERENCES companies,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 uid uuid NOT NULL,
 payload jsonb NOT NULL,
 expires timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
 PRIMARY KEY(org,id),
 FOREIGN KEY(org,uid) REFERENCES memberships(org,uid)
);
ALTER TABLE assistant_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY action_read ON assistant_actions FOR SELECT TO maximus_app USING(org=tenant() AND uid=actor());
CREATE POLICY action_insert ON assistant_actions FOR INSERT TO maximus_app WITH CHECK(org=tenant() AND uid=actor());
CREATE POLICY action_delete ON assistant_actions FOR DELETE TO maximus_app USING(org=tenant() AND uid=actor());
GRANT SELECT,INSERT,DELETE ON assistant_actions TO maximus_app;
