-- ============================================================
-- Oracle Environment Manager - Registry PDB Setup
-- Run this script connected to your registry PDB as the
-- schema owner (e.g. ENVMGR user).
-- ============================================================

-- ------------------------------------------------------------
-- 1. DATABASE_SERVERS (NEW)
--    Reusable database host/port/service templates.
-- ------------------------------------------------------------
CREATE TABLE database_servers (
    db_server_id  NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    server_name   VARCHAR2(100)  NOT NULL UNIQUE,
    description   VARCHAR2(500),
    db_host       VARCHAR2(255)  NOT NULL,
    db_port       NUMBER         DEFAULT 1521 NOT NULL,
    service_name  VARCHAR2(255)  NOT NULL,
    pdb_name      VARCHAR2(128),
    tags          VARCHAR2(500),
    is_active     NUMBER(1)      DEFAULT 1 NOT NULL,
    created_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
    updated_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);

COMMENT ON TABLE  database_servers               IS 'Reusable database server connection templates';
COMMENT ON COLUMN database_servers.server_name  IS 'Friendly name for this server (e.g. prod-east-01, staging-west)';
COMMENT ON COLUMN database_servers.service_name IS 'Oracle Net service name / connect string';

-- ------------------------------------------------------------
-- 2. ENVIRONMENTS
--    Stores connection info for every customer PDB.
-- ------------------------------------------------------------
CREATE TABLE environments (
    env_id        NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    db_server_id  NUMBER          REFERENCES database_servers(db_server_id),
    customer_name VARCHAR2(100)  NOT NULL,
    env_name      VARCHAR2(100)  NOT NULL,
    env_type      VARCHAR2(20)   DEFAULT 'production'
                  CONSTRAINT chk_env_type CHECK (env_type IN (
                      'production','staging','development','test','uat')),
    db_host       VARCHAR2(255)  NOT NULL,
    db_port       NUMBER         DEFAULT 1521 NOT NULL,
    service_name  VARCHAR2(255)  NOT NULL,   -- PDB service name
    pdb_name      VARCHAR2(128),             -- PDB name for lifecycle cmds
    db_username   VARCHAR2(128)  NOT NULL,
    db_password   VARCHAR2(500)  NOT NULL,   -- plain text now; encrypt later
    description   VARCHAR2(500),
    tags          VARCHAR2(500),             -- comma-separated free tags
    is_active     NUMBER(1)      DEFAULT 1   NOT NULL,
    created_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
    updated_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
    CONSTRAINT uq_env UNIQUE (customer_name, env_name)
);

COMMENT ON TABLE  environments               IS 'Connection registry for all customer Oracle PDB environments';
COMMENT ON COLUMN environments.db_server_id  IS 'Optional reference to a database_servers template (for convenience)';
COMMENT ON COLUMN environments.service_name  IS 'Oracle Net service name / connect string for the customer PDB';
COMMENT ON COLUMN environments.pdb_name      IS 'PDB name used for ALTER PLUGGABLE DATABASE commands (optional if CDB access not needed)';
COMMENT ON COLUMN environments.db_password   IS 'Stored plain-text for now; will be AES-encrypted in a future release';

-- ------------------------------------------------------------
-- 3. COMMANDS
--    Catalogue of pre-defined commands users can run via the
--    dashboard buttons.
-- ------------------------------------------------------------
CREATE TABLE commands (
    cmd_id      NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cmd_name    VARCHAR2(100)  NOT NULL,
    cmd_type    VARCHAR2(20)   NOT NULL
                CONSTRAINT chk_cmd_type CHECK (cmd_type IN ('lifecycle','sql','info')),
    -- lifecycle: action column is used; sql/info: cmd_sql is used
    cmd_action  VARCHAR2(50),   -- open | open_restricted | close | status | sessions | kill_sessions
    cmd_sql     CLOB,           -- SQL to execute for type = sql | info
    description VARCHAR2(500),
    icon        VARCHAR2(50)    DEFAULT 'terminal',  -- Lucide icon name
    btn_style   VARCHAR2(20)    DEFAULT 'secondary', -- primary | success | warning | danger | secondary | info
    is_active   NUMBER(1)       DEFAULT 1 NOT NULL,
    sort_order  NUMBER          DEFAULT 0,
    CONSTRAINT uq_cmd_name UNIQUE (cmd_name)
);

-- ------------------------------------------------------------
-- 4. COMMAND_LOG
--    Audit trail of every command executed from the dashboard.
-- ------------------------------------------------------------
CREATE TABLE command_log (
    log_id       NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    env_id       NUMBER NOT NULL REFERENCES environments(env_id),
    cmd_id       NUMBER          REFERENCES commands(cmd_id),
    ad_hoc_sql   CLOB,           -- populated when user runs a custom query
    run_at       TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
    run_by       VARCHAR2(100)   DEFAULT 'admin',
    status       VARCHAR2(10)    NOT NULL
                 CONSTRAINT chk_log_status CHECK (status IN ('success','error','timeout')),
    output       CLOB,
    error_detail CLOB,
    duration_ms  NUMBER
);

CREATE INDEX idx_log_env  ON command_log(env_id);
CREATE INDEX idx_log_time ON command_log(run_at DESC);

-- ------------------------------------------------------------
-- 5. APP_USERS  (scaffold for future auth)
-- ------------------------------------------------------------
CREATE TABLE app_users (
    user_id       NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      VARCHAR2(100) UNIQUE NOT NULL,
    password_hash VARCHAR2(255) NOT NULL,   -- bcrypt hash
    display_name  VARCHAR2(200),
    email         VARCHAR2(255),
    role          VARCHAR2(20) DEFAULT 'viewer'
                  CONSTRAINT chk_role CHECK (role IN ('admin','operator','viewer')),
    is_active     NUMBER(1) DEFAULT 1 NOT NULL,
    created_at    TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
    last_login    TIMESTAMP
);

-- Default admin user (password: changeme  ->  store bcrypt hash in production)
INSERT INTO app_users (username, password_hash, display_name, role)
VALUES ('admin', '$2b$12$placeholder_change_me', 'Administrator', 'admin');

-- ============================================================
-- Seed: default command catalogue
-- ============================================================
INSERT INTO commands (cmd_name, cmd_type, cmd_action, description, icon, btn_style, sort_order)
VALUES ('Check Status',    'lifecycle', 'status',           'Show current open mode of the PDB',                          'activity',     'info',      10);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, description, icon, btn_style, sort_order)
VALUES ('Open PDB',        'lifecycle', 'open',             'Open the PDB (ALTER PLUGGABLE DATABASE ... OPEN)',            'play',         'success',   20);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, description, icon, btn_style, sort_order)
VALUES ('Open Restricted', 'lifecycle', 'open_restricted',  'Open the PDB in restricted mode',                            'lock',         'warning',   30);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, description, icon, btn_style, sort_order)
VALUES ('Close PDB',       'lifecycle', 'close',            'Close the PDB immediately',                                  'stop-circle',  'danger',    40);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, cmd_sql, description, icon, btn_style, sort_order)
VALUES ('Active Sessions', 'sql',       NULL,
'SELECT s.sid, s.serial#, s.username, s.status, s.machine, s.program,
        ROUND(s.last_call_et/60,1) AS idle_min
   FROM v$session s
  WHERE s.type = ''USER''
  ORDER BY s.last_call_et DESC
  FETCH FIRST 50 ROWS ONLY',
'List active user sessions in this PDB', 'users', 'secondary', 50);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, cmd_sql, description, icon, btn_style, sort_order)
VALUES ('Tablespace Usage', 'sql', NULL,
'SELECT df.tablespace_name,
        ROUND(df.total_mb,2)  AS total_mb,
        ROUND(df.total_mb - fs.free_mb, 2) AS used_mb,
        ROUND(fs.free_mb,2)   AS free_mb,
        ROUND((df.total_mb - fs.free_mb) / df.total_mb * 100, 1) AS pct_used
   FROM (SELECT tablespace_name, SUM(bytes)/1048576 total_mb FROM dba_data_files GROUP BY tablespace_name) df
   JOIN (SELECT tablespace_name, SUM(bytes)/1048576 free_mb  FROM dba_free_space  GROUP BY tablespace_name) fs
     ON df.tablespace_name = fs.tablespace_name
  ORDER BY pct_used DESC',
'Show tablespace utilisation',  'database', 'secondary', 60);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, cmd_sql, description, icon, btn_style, sort_order)
VALUES ('Invalid Objects', 'sql', NULL,
'SELECT owner, object_type, object_name, status, last_ddl_time
   FROM dba_objects
  WHERE status != ''VALID''
  ORDER BY owner, object_type, object_name',
'List all invalid schema objects', 'alert-triangle', 'warning', 70);

INSERT INTO commands (cmd_name, cmd_type, cmd_action, cmd_sql, description, icon, btn_style, sort_order)
VALUES ('PDB Info', 'info', NULL,
'SELECT name, open_mode, restricted, con_id FROM v$pdbs',
'Basic PDB metadata', 'info', 'info', 5);

COMMIT;
