CREATE TABLE attachments (
 org uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 lead uuid NOT NULL,
 name text NOT NULL,
 mime text NOT NULL,
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 750000),
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(org,id),
 FOREIGN KEY(org,lead) REFERENCES leads ON DELETE CASCADE
);
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY file_read ON attachments FOR SELECT TO maximus_app USING(org=tenant() AND EXISTS(SELECT 1 FROM leads l WHERE (l.org,l.id)=(attachments.org,attachments.lead)));
CREATE POLICY file_insert ON attachments FOR INSERT TO maximus_app WITH CHECK(org=tenant() AND EXISTS(SELECT 1 FROM leads l WHERE (l.org,l.id)=(attachments.org,attachments.lead)));
CREATE POLICY file_delete ON attachments FOR DELETE TO maximus_app USING(org=tenant() AND EXISTS(SELECT 1 FROM leads l WHERE (l.org,l.id)=(attachments.org,attachments.lead)));
GRANT SELECT,INSERT,DELETE ON attachments TO maximus_app;
CREATE INDEX attachments_lead ON attachments(org,lead);
CREATE INDEX opportunities_stage ON opportunities(org,stage,created);
CREATE INDEX leads_origin ON leads(org,channel,campaign,created);
