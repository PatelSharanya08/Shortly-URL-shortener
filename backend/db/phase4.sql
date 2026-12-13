BEGIN;
CREATE TABLE campaign_change_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL,campaign_id uuid NOT NULL,changed_at timestamptz NOT NULL DEFAULT now(),
 changes jsonb NOT NULL, FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id)
);
CREATE INDEX campaign_change_scope ON campaign_change_history(workspace_id,changed_at);
CREATE FUNCTION record_campaign_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE delta jsonb;
BEGIN
 SELECT jsonb_object_agg(k,jsonb_build_object('before',to_jsonb(OLD)->k,'after',to_jsonb(NEW)->k)) INTO delta
 FROM unnest(ARRAY['status','budget','currency','objective','channel','start_date','end_date']) k
 WHERE to_jsonb(OLD)->k IS DISTINCT FROM to_jsonb(NEW)->k;
 IF delta IS NOT NULL THEN
   INSERT INTO campaign_change_history(workspace_id,campaign_id,changes) VALUES(NEW.workspace_id,NEW.id,delta);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_campaign_configuration AFTER UPDATE ON campaigns FOR EACH ROW EXECUTE FUNCTION record_campaign_change();

CREATE TABLE investigations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces,
 campaign_id uuid,created_by uuid NOT NULL REFERENCES users,question text NOT NULL,
 date_from date NOT NULL,date_to date NOT NULL CHECK(date_to>=date_from),
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','partial','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 steps jsonb NOT NULL DEFAULT '[]',result jsonb,error text,duration_ms integer,
 UNIQUE(workspace_id,id),FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id)
);
CREATE INDEX investigation_history ON investigations(workspace_id,created_at DESC);
CREATE TABLE investigation_recommendations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,investigation_id uuid NOT NULL,
 content jsonb NOT NULL,decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','approved','rejected','dismissed')),
 decided_by uuid REFERENCES users,decided_at timestamptz,
 FOREIGN KEY(workspace_id,investigation_id) REFERENCES investigations(workspace_id,id)
);
CREATE INDEX recommendation_investigation ON investigation_recommendations(workspace_id,investigation_id);
COMMIT;
